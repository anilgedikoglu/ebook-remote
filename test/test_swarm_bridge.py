import importlib.util
from pathlib import Path
import sqlite3
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location("bridge", Path(__file__).parents[1] / "swarm_bridge.py")
bridge = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bridge)


class SwarmBridgeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.directory = Path(self.temp.name)
        self.directory.joinpath("catalog_query.py").write_text(
            'def match_expression(q, title, author):\n    return "\\\"" + q.replace("\\\"", "\\\"\\\"") + "\\\"" if q.strip() else ""\n', encoding="utf-8")
        db = sqlite3.connect(self.directory / "swarmholler.db")
        db.executescript("""
            CREATE TABLE books(id INTEGER PRIMARY KEY,title TEXT,author TEXT,year TEXT,lang TEXT,format TEXT,md5 BLOB,source_id INTEGER);
            CREATE VIRTUAL TABLE words USING fts5(title,author,content='books',content_rowid='id');
        """)
        rows = [(f"Common Book {i}", "Writer", "2020", "English", "epub", None, i + 1) for i in range(13)]
        rows += [("Common Türkçe", "Yazar", "2019", "tr", "pdf", None, 99),
                 ("Common Gutenberg", "Writer", "", "en", "", None, -100)]
        db.executemany("INSERT INTO books(title,author,year,lang,format,md5,source_id) VALUES(?,?,?,?,?,?,?)", rows)
        db.execute("INSERT INTO words(words) VALUES('rebuild')")
        db.commit()
        db.close()

    def tearDown(self):
        self.temp.cleanup()

    def test_provider_ids_and_independent_pagination(self):
        result = bridge.search(self.directory, {"query": "Common", "extensions": ["epub", "pdf"]})
        self.assertEqual(len(result["books"]), 10)
        self.assertTrue(result["has_more"])
        self.assertEqual(result["books"][0]["id"], "swarm:1")
        second = bridge.search(self.directory, {"query": "Common", "extensions": ["epub", "pdf"], "page": 2})
        self.assertEqual(len(second["books"]), 4)
        self.assertFalse(second["has_more"])

    def test_language_format_year_and_unknown_metadata(self):
        result = bridge.search(self.directory, {"query": "Common", "extensions": ["pdf"], "languages": ["turkish"], "from_year": 2018, "to_year": 2020})
        self.assertEqual([b["name"] for b in result["books"]], ["Common Türkçe"])
        excluded = bridge.search(self.directory, {"query": "Common", "from_year": 2021})
        self.assertEqual(excluded["books"], [])
        detail = bridge.detail(self.directory, {"id": "swarm:15"})
        self.assertEqual(detail["catalog"], "Project Gutenberg")
        self.assertEqual(detail["extension"], "")
        self.assertFalse(detail["download_supported"])

    def test_detail_ids_cannot_inject_sql_or_escape_catalog(self):
        for value in ["1", "swarm:1 OR 1=1", "swarm:../x", "swarm:-1", "swarm:1\n"]:
            self.assertIn("error", bridge.detail(self.directory, {"id": value}))
        self.assertIn("error", bridge.detail(self.directory, {"id": "swarm:99999"}))
        self.assertEqual(bridge.detail(self.directory, {"id": "swarm:1"})["name"], "Common Book 0")


if __name__ == "__main__":
    unittest.main()
