"""Portable, private cloud state without local email configuration or receipts."""
import argparse
import gzip
import shutil
import sqlite3
import tempfile
from pathlib import Path

from .store import StateError, run_lock


def export_state(directory, output):
    directory, output = Path(directory), Path(output)
    source = directory / "tracker.sqlite3"
    if not source.is_file():
        raise StateError("Refusing to export missing tracker state")
    output.parent.mkdir(parents=True, exist_ok=True)
    with run_lock(directory):
        with tempfile.TemporaryDirectory(dir=output.parent) as temp:
            clean = Path(temp) / "tracker.sqlite3"
            original, copied = sqlite3.connect(str(source)), sqlite3.connect(str(clean))
            try:
                original.backup(copied)
                copied.execute("UPDATE outbox SET payload='{}',receipt=NULL,error=NULL")
                copied.commit()
                copied.execute("PRAGMA journal_mode=DELETE")
                copied.execute("VACUUM")
                if copied.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                    raise StateError("Cloud state integrity check failed")
            finally:
                original.close()
                copied.close()
            compressed = Path(temp) / "state.gz"
            with clean.open("rb") as reader, compressed.open("wb") as target:
                with gzip.GzipFile(filename="", mode="wb", fileobj=target, mtime=0) as writer:
                    shutil.copyfileobj(reader, writer)
            compressed.replace(output)


def restore_state(source, directory):
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / "tracker.sqlite3"
    if target.exists():
        raise StateError("Refusing to replace existing tracker state")
    with run_lock(directory):
        with tempfile.TemporaryDirectory(dir=directory) as temp:
            restored = Path(temp) / "tracker.sqlite3"
            size = 0
            with gzip.open(source, "rb") as reader, restored.open("wb") as writer:
                while True:
                    chunk = reader.read(1024 * 1024)
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > 256 * 1024 * 1024:
                        raise StateError("Cloud state exceeds 256 MiB safety limit")
                    writer.write(chunk)
            database = sqlite3.connect(str(restored))
            try:
                if database.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                    raise StateError("Cloud state integrity check failed")
                if database.execute("SELECT COUNT(*) FROM jobs").fetchone()[0] == 0:
                    raise StateError("Cloud state is missing jobs")
            finally:
                database.close()
            restored.replace(target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    export = commands.add_parser("export")
    export.add_argument("--state-dir", required=True)
    export.add_argument("--output", required=True)
    restore = commands.add_parser("restore")
    restore.add_argument("--state-dir", required=True)
    restore.add_argument("--input", required=True)
    args = parser.parse_args()
    if args.command == "export":
        export_state(args.state_dir, args.output)
    else:
        restore_state(args.input, args.state_dir)


if __name__ == "__main__":
    main()
