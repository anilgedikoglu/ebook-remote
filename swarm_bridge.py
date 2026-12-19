"""Read a locally built Swarmholler starter catalog; never fetch or transfer files."""
import base64
import importlib.util
import json
from pathlib import Path
import re
import sqlite3
import sys
from time import monotonic

LANGUAGES = {
    "turkish": ["turkish", "tur", "tr", "türkçe", "turkce"],
    "english": ["english", "eng", "en"],
    "german": ["german", "deu", "ger", "de", "deutsch"],
    "french": ["french", "fra", "fre", "fr"],
    "spanish": ["spanish", "spa", "es"],
}


def connect(directory):
    database = Path(directory).resolve() / "swarmholler.db"
    connection = sqlite3.connect(database.as_uri() + "?mode=ro&immutable=1", uri=True)
    connection.row_factory = sqlite3.Row
    deadline = monotonic() + 18
    connection.set_progress_handler(lambda: monotonic() > deadline, 10000)
    return connection


def book(row):
    return {
        "id": f"swarm:{row['id']}", "source": "swarm", "name": row["title"],
        "authors": [row["author"]] if row["author"] else [], "year": row["year"],
        "language": row["lang"], "extension": row["format"],
        "catalog": "Project Gutenberg" if row["source_id"] is not None and row["source_id"] < 0 else "Z-Library arşiv kataloğu (2022)",
        "download_supported": False,
    }


def search(directory, args):
    # Use the project's own tokenizer, preserving its literal field-aware FTS behavior.
    spec = importlib.util.spec_from_file_location("swarm_catalog_query", Path(directory) / "catalog_query.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    expression = module.match_expression(str(args.get("query", ""))[:300], "", "")
    page = max(1, min(1000, int(args.get("page", 1))))
    count = 10
    if not expression:
        return {"books": [], "page": page, "total_pages": page, "has_more": False, "source": "swarm"}
    where = ["b.id IN (SELECT rowid FROM words WHERE words MATCH ?)"]
    parameters = [expression]
    if args.get("extensions"):
        values = [str(value).lower() for value in args["extensions"]]
        where.append("lower(trim(b.format)) IN (" + ",".join("?" for _ in values) + ")")
        parameters.extend(values)
    if args.get("languages"):
        values = [alias for language in args["languages"] for alias in LANGUAGES.get(language, [language])]
        where.append("lower(trim(b.lang)) IN (" + ",".join("?" for _ in values) + ")")
        parameters.extend(values)
    if args.get("from_year"):
        where.append("CAST(b.year AS INTEGER) >= ?")
        parameters.append(int(args["from_year"]))
    if args.get("to_year"):
        where.append("CAST(b.year AS INTEGER) <= ?")
        parameters.append(int(args["to_year"]))
    query = "SELECT b.* FROM books b WHERE " + " AND ".join(where) + " ORDER BY b.id LIMIT ? OFFSET ?"
    parameters.extend([count + 1, (page - 1) * count])
    connection = connect(directory)
    try:
        rows = connection.execute(query, parameters).fetchall()
    finally:
        connection.close()
    more = len(rows) > count
    return {"books": [book(row) for row in rows[:count]], "page": page,
            "total_pages": page + int(more), "has_more": more, "source": "swarm"}


def detail(directory, args):
    identifier = str(args.get("id", ""))
    if not re.fullmatch(r"swarm:[1-9][0-9]{0,12}", identifier):
        return {"error": "Swarmholler kitap kimliği geçersiz."}
    connection = connect(directory)
    try:
        row = connection.execute("SELECT * FROM books WHERE id = ?", [int(identifier.split(":")[1])]).fetchone()
    finally:
        connection.close()
    return book(row) if row else {"error": "Katalog kaydı bulunamadı."}


if __name__ == "__main__":
    directory, operation, encoded = sys.argv[1:4]
    args = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
    try:
        result = search(directory, args) if operation == "search" else detail(directory, args)
    except sqlite3.OperationalError as error:
        result = {"error": "Swarmholler sorgusu tamamlanamadı. Daha belirgin bir arama dene."}
    print(json.dumps(result, ensure_ascii=False))
