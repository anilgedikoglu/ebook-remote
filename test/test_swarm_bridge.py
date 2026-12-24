import importlib.util
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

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
        self.assertEqual(len(second["books"]), 5)
        self.assertFalse(second["has_more"])

    def test_language_format_year_and_unknown_metadata(self):
        result = bridge.search(self.directory, {"query": "Common", "extensions": ["pdf"], "languages": ["turkish"], "from_year": 2018, "to_year": 2020})
        self.assertEqual([b["name"] for b in result["books"]], ["Common Türkçe"])
        excluded = bridge.search(self.directory, {"query": "Common", "from_year": 2021})
        self.assertEqual(excluded["books"], [])
        detail = bridge.detail(self.directory, {"id": "swarm:15"})
        self.assertEqual(detail["catalog"], "Kaynak B")
        self.assertEqual(bridge.detail(self.directory, {"id": "swarm:1"})["catalog"], "Kaynak B")
        self.assertEqual(detail["extension"], "epub")
        self.assertTrue(detail["download_supported"])

    def test_detail_ids_cannot_inject_sql_or_escape_catalog(self):
        for value in ["1", "swarm:1 OR 1=1", "swarm:../x", "swarm:-1", "swarm:1\n"]:
            self.assertIn("error", bridge.detail(self.directory, {"id": value}))
        self.assertIn("error", bridge.detail(self.directory, {"id": "swarm:99999"}))
        self.assertEqual(bridge.detail(self.directory, {"id": "swarm:1"})["name"], "Common Book 0")

    def test_download_gutenberg_preserves_names_and_existing_files(self):
        output = self.directory / 'output'
        output.mkdir()
        def file(source, stage):
            self.assertEqual(source, -100)
            path = stage / 'book.epub'
            path.write_bytes(b'PK' + b'example EPUB fixture')
            return path
        with patch.object(bridge, 'gutenberg_file', side_effect=file):
            result = bridge.download(self.directory, {'id': 'swarm:15', 'directory': str(output)})
            target = Path(result['path'])
            self.assertEqual(target.parent, output)
            self.assertTrue(target.name.endswith('.epub'))
            self.assertEqual(bridge.download(self.directory, {'id': 'swarm:15', 'directory': str(output)})['path'], str(target))
            target.write_bytes(b'other edition')
            second = bridge.download(self.directory, {'id': 'swarm:15', 'directory': str(output)})
            self.assertNotEqual(second['path'], str(target))
            self.assertEqual(target.read_bytes(), b'other edition')

    def test_unmapped_record_cannot_start_transfer(self):
        output = self.directory / 'output'
        output.mkdir()
        with patch.object(bridge, 'gutenberg_file') as fetch:
            with self.assertRaises(ValueError):
                bridge.download(self.directory, {'id':'swarm:1', 'directory':str(output)})
            fetch.assert_not_called()

    def test_mapping_is_local_and_requires_exact_catalog_record(self):
        db = sqlite3.connect(self.directory / 'swarmholler.db')
        db.execute('UPDATE books SET md5=? WHERE id=1', [bytes.fromhex('a' * 32)])
        db.commit(); db.close()
        db = sqlite3.connect(self.directory / 'releases.db')
        db.executescript('CREATE TABLE releases(id INTEGER PRIMARY KEY,name TEXT,btih TEXT); CREATE TABLE links(source_id INTEGER PRIMARY KEY,release INTEGER);')
        db.execute('INSERT INTO releases VALUES(1,?,?)', ['pilimi-zlib-1-10.torrent','b' * 40])
        db.execute('INSERT INTO links VALUES(1,1)');db.commit();db.close()
        self.assertTrue(bridge.detail(self.directory, {'id':'swarm:1'})['download_supported'])
        self.assertFalse(bridge.detail(self.directory, {'id':'swarm:2'})['download_supported'])

    def test_invalid_payload_cannot_be_published(self):
        p=self.directory/'invalid.pdf';p.write_bytes(b'<html>not a PDF</html>')
        with self.assertRaises(ValueError): bridge.validate_file(p, 'pdf')
        name=bridge.output_name({'title':'../CON:bad/name', 'author':'x', 'extension':'epub'})
        self.assertNotIn('/',name);self.assertNotIn(chr(92),name)


if __name__ == "__main__":
    unittest.main()
