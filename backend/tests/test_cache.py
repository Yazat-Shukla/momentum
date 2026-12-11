import tempfile
import unittest
from pathlib import Path

import cache


class SnapshotCacheTests(unittest.TestCase):
    def setUp(self):
        self.original_path = cache.DB_PATH
        self.temp_dir = tempfile.TemporaryDirectory()
        cache.DB_PATH = Path(self.temp_dir.name) / "cache.db"
        cache.init()

    def tearDown(self):
        cache.DB_PATH = self.original_path
        self.temp_dir.cleanup()

    def test_put_get_and_delete_snapshot(self):
        payload = {"username": "sample", "totalSolved": 4}
        cache.put("Sample", payload)
        self.assertEqual(cache.get("sample"), payload)
        self.assertTrue(cache.delete("SAMPLE"))
        self.assertIsNone(cache.get("sample"))
        self.assertFalse(cache.delete("sample"))


if __name__ == "__main__":
    unittest.main()
