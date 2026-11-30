import argparse
import json
import os
import sqlite3
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

from .companies import COMPANIES
from .sources import collect
from .store import StateError, Store, run_lock


def atomic_write(path, content):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    try:
        with temporary.open("w", encoding="utf-8", newline="\n") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(str(temporary), str(path))
    finally:
        if temporary.exists():
            temporary.unlink()


def connector_payload(payload, recipient=None):
    result = {"subject": payload["subject"], "body": payload["body"]["content"],
              "contentType": "HTML"}
    if recipient:
        result["to"] = [recipient]
    return result


def export_pending(store):
    atomic_write(store.directory / "needs-review.json", json.dumps(
        {"tier": "needs_review", "email_eligible": False, "jobs": store.needs_review()},
        indent=2, ensure_ascii=False))
    row = store.pending()
    paths = [store.directory / "pending-digest.json", store.directory / "pending-digest.html"]
    if not row:
        for path in paths:
            path.unlink(missing_ok=True)
        return None
    payload = json.loads(row["payload"])
    payload["delivery_status"] = row["status"]
    payload["mail_connector_arguments"] = connector_payload(payload, os.getenv("JOB_TRACKER_RECIPIENT"))
    atomic_write(paths[0], json.dumps(payload, indent=2, ensure_ascii=False))
    atomic_write(paths[1], payload["body"]["content"])
    return payload


def execute_run(store, args):
    identifier = store.start_run()
    coverages = []
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(collect, company, args.timeout, args.max_pages): company
                   for company in COMPANIES}
        for future in as_completed(futures):
            coverage = future.result()
            coverages.append(coverage)
            print("{}: {} ({} listings, {} confirmed, {} needs review){}".format(
                coverage.company, coverage.status, coverage.seen, coverage.eligible, coverage.needs_review,
                ": " + "; ".join(coverage.errors[:2]) if coverage.errors else ""), file=sys.stderr)
    coverages.sort(key=lambda c: c.company)
    digest_id = store.save_run(identifier, coverages)
    status = store.status()
    atomic_write(store.directory / "latest-coverage.json", json.dumps(status, indent=2, ensure_ascii=False))
    export_pending(store)
    return {"run_id": identifier, "companies_checked": len(coverages),
            "complete": sum(c.status == "complete" for c in coverages),
            "incomplete": sum(c.status == "incomplete" for c in coverages),
            "failed": sum(c.status == "failed" for c in coverages),
            "eligible": sum(c.eligible for c in coverages),
            "needs_review": sum(c.needs_review for c in coverages), "pending_digest": digest_id}


def main(argv=None):
    parser = argparse.ArgumentParser(description="Official-source India software job tracker.")
    parser.add_argument("--state-dir", default=".tracker", help="Persistent local state directory")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("run", "claim", "daily"):
        command = commands.add_parser(name)
        command.add_argument("--workers", type=int, default=6)
        command.add_argument("--timeout", type=int, default=20)
        command.add_argument("--max-pages", type=int, default=100,
                             help="Generic portal safety bound; reaching it is incomplete coverage")
        if name == "daily":
            command.add_argument("--dry-run", action="store_true", help="Refresh all sources but never send")
    commands.add_parser("status")
    commands.add_parser("export", help="Export pending digest, never send it")
    resolve = commands.add_parser("resolve", help="Record actual connector outcome, never send")
    resolve.add_argument("digest_id")
    resolve.add_argument("--outcome", choices=("accepted", "not-accepted", "uncertain"), required=True)
    resolve.add_argument("--receipt", help="Actual provider receipt/reference; required for accepted")
    args = parser.parse_args(argv)
    if args.command in ("run", "claim", "daily") and not (
            1 <= args.workers <= 12 and args.timeout > 0 and args.max_pages > 0):
        parser.error("workers must be 1-12; timeout and max-pages must be positive")
    store = None
    try:
        with run_lock(args.state_dir):
            store = Store(args.state_dir)
            store.recover()
            if args.command == "daily":
                from .delivery import configuration, deliver, reconcile
                config = configuration(store.directory)
                result = execute_run(store, args)
                if not args.dry_run:
                    reconcile(store)
                result.update(deliver(store, config, dry_run=args.dry_run))
                export_pending(store)
                atomic_write(store.directory / "latest-coverage.json",
                             json.dumps(store.status(), indent=2, ensure_ascii=False))
                print(json.dumps(result, indent=2))
                return 2 if result["failed"] or result["incomplete"] else 0
            if args.command == "run":
                result = execute_run(store, args)
                print(json.dumps(result, indent=2))
                return 2 if result["failed"] or result["incomplete"] else 0
            if args.command == "status":
                print(json.dumps(store.status(), indent=2, ensure_ascii=False))
            elif args.command == "export":
                print(json.dumps(export_pending(store), indent=2, ensure_ascii=False))
            elif args.command == "claim":
                recipient = os.getenv("JOB_TRACKER_RECIPIENT")
                if not recipient or "\n" in recipient or "\r" in recipient:
                    raise StateError("Set JOB_TRACKER_RECIPIENT locally before claiming; no recipient was configured")
                # Refresh all companies immediately before handoff; a stale export is
                # never permission to send, and uncertain/accepted jobs stay reserved.
                execute_run(store, args)
                pending = store.pending()
                if not pending:
                    print("null")
                else:
                    payload = store.claim(pending["id"])
                    payload["mail_connector_arguments"] = connector_payload(payload, recipient)
                    payload["delivery_status"] = "sending"
                    export_pending(store)
                    print(json.dumps(payload, indent=2, ensure_ascii=False))
            elif args.command == "resolve":
                store.resolve(args.digest_id, args.outcome, args.receipt)
                export_pending(store)
                print(json.dumps({"digest_id": args.digest_id, "outcome": args.outcome}))
    except (StateError, sqlite3.Error, OSError) as exc:
        print("Tracker error: " + str(exc), file=sys.stderr)
        return 1
    finally:
        if store is not None:
            store.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
