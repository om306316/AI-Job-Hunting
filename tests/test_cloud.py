import gzip
import json
import tempfile
import unittest
from pathlib import Path

from job_tracker.cloud import export_state, restore_state
from job_tracker.models import Job, Coverage
from job_tracker.store import Store, StateError


class CloudStateTests(unittest.TestCase):
    def test_roundtrip_preserves_history_and_baseline_without_private_email_receipts(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            store = Store(root / "original")
            try:
                job = Job("Example","one","Software Engineer II","https://example.com/one","India",
                          "3 years API software development",tier="confirmed",verified=True)
                run = store.start_run()
                digest = store.save_run(run,[Coverage("Example","complete","official",1,1,jobs=[job])])
                store.claim(digest)
                store.resolve(digest,"accepted","private-recipient@example.test")
                with store.db:
                    store.db.execute("UPDATE outbox SET payload=?,error=?",(
                        json.dumps({"to":"private-recipient@example.test"}),"private-recipient@example.test"))
                original = tuple(store.db.execute(
                    "SELECT first_discovered,notified_at,notification_status FROM jobs").fetchone())
                archive = root / "state.gz"
                export_state(store.directory, archive)
                self.assertNotIn(b"private-recipient@example.test", gzip.decompress(archive.read_bytes()))
                self.assertIn("private-recipient",store.db.execute("SELECT receipt FROM outbox").fetchone()[0])
                restore_state(archive,root/"restored")
                restored = Store(root/"restored")
                try:
                    self.assertEqual(original,tuple(restored.db.execute(
                        "SELECT first_discovered,notified_at,notification_status FROM jobs").fetchone()))
                    self.assertEqual(restored.db.execute("SELECT COUNT(*) FROM outbox_jobs").fetchone()[0],1)
                    self.assertEqual(restored.db.execute("SELECT status FROM outbox").fetchone()[0],"accepted")
                    with self.assertRaises(StateError):
                        restore_state(archive,root/"restored")
                finally:
                    restored.close()
            finally:
                store.close()
