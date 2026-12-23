"""Read the local starter catalog and retrieve an explicitly selected book."""
import base64
import importlib.util
import json
from pathlib import Path
import re
import hashlib
import os
import shutil
import subprocess
import tempfile
import urllib.request
import urllib.parse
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
    mapping = Path(directory).resolve() / 'releases.db'
    if mapping.is_file():
        connection.execute('ATTACH DATABASE ? AS retrieval_map', (mapping.as_uri() + '?mode=ro&immutable=1',))
    connection.set_progress_handler(lambda: monotonic() > deadline, 10000)
    return connection


def select_clause(connection):
    mapped = any(row[1] == 'retrieval_map' for row in connection.execute('PRAGMA database_list'))
    if mapped:
        return ("b.*, r.name AS release_name, r.btih AS release_hash", " LEFT JOIN retrieval_map.links l ON l.source_id=b.source_id LEFT JOIN retrieval_map.releases r ON r.id=l.release ")
    return ("b.*, NULL AS release_name, NULL AS release_hash", " ")


def book(row):
    gutenberg = row['source_id'] is not None and row['source_id'] < 0
    extension = 'epub' if gutenberg else (row['format'] or '').lower().strip()
    digest = row['md5']
    mapped = (isinstance(digest, bytes) and len(digest) == 16 and
              row['release_name'] and re.fullmatch(r'[0-9a-f]{40}', row['release_hash'] or ''))
    supported = extension in ('epub', 'pdf') and (gutenberg or bool(mapped))
    return {
        'id': f"swarm:{row['id']}", 'source': 'swarm', 'name': row['title'],
        'authors': [row['author']] if row['author'] else [], 'year': row['year'],
        'language': row['lang'], 'extension': extension,
        'catalog': 'Project Gutenberg' if gutenberg else 'Z-Library arşiv kataloğu (2022)',
        'download_supported': supported,
        'download_kind': 'https' if gutenberg else 'torrent',
        'unavailable_reason': None if supported else 'Bu kayıt için doğrulanmış dosya eşleştirmesi bulunamadı.',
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
        where.append("(CASE WHEN b.source_id < 0 THEN 'epub' ELSE lower(trim(b.format)) END) IN (" + ",".join("?" for _ in values) + ")")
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
    parameters.extend([count + 1, (page - 1) * count])
    connection = connect(directory)
    try:
        fields, joins = select_clause(connection)
        query = 'SELECT ' + fields + ' FROM books b' + joins + ' WHERE ' + ' AND '.join(where) + ' ORDER BY b.id LIMIT ? OFFSET ?'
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
        fields, joins = select_clause(connection)
        row = connection.execute('SELECT ' + fields + ' FROM books b' + joins + ' WHERE b.id = ?', [int(identifier.split(':')[1])]).fetchone()
    finally:
        connection.close()
    return book(row) if row else {"error": "Katalog kaydı bulunamadı."}


MAX_BOOK = 100 * 1024 * 1024


def validate_file(path, extension):
    if path.is_symlink() or not path.is_file() or not 0 < path.stat().st_size <= MAX_BOOK:
        raise ValueError('Dosya boyutu veya dosya yolu geçersiz.')
    with path.open('rb') as stream:
        signature = stream.read(5)
    if (extension == 'pdf' and signature != b'%PDF-') or (extension == 'epub' and not signature.startswith(b'PK')):
        raise ValueError('İndirilen dosya EPUB/PDF olarak doğrulanamadı.')


def output_name(record):
    name = str(record['title'] or 'Kitap')
    if record['author']:
        name += ' (' + str(record['author']) + ')'
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', ' ', name)
    name = re.sub(r'\s+', ' ', name).strip(' .') or 'Kitap'
    while len(name.encode('utf8')) > 160:
        name = name[:-1].rstrip(' .')
    if re.match(r'^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)', name, re.I):
        name = 'Kitap ' + name
    return name + '.' + record['extension']


def publish_file(source, output, name):
    # Never replace another edition or an existing file with the same title.
    with source.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    stem, extension = name.rsplit('.', 1)
    for i in range(1, 10000):
        target = output / (name if i == 1 else f'{stem} ({i}).{extension}')
        try:
            os.link(source, target)
            return target
        except FileExistsError:
            if target.is_symlink() or not target.is_file():
                continue
            if target.stat().st_size == source.stat().st_size:
                with target.open('rb') as stream:
                    if hashlib.file_digest(stream, 'sha256').hexdigest() == digest:
                        return target
    raise ValueError('Aynı adlı dosyalar için boş dosya adı bulunamadı.')


def gutenberg_file(source_id, stage):
    url = f'https://www.gutenberg.org/ebooks/{-int(source_id)}.epub3.images'
    target = stage / 'book.epub'
    request = urllib.request.Request(url, headers={'User-Agent': 'LeaderReader/1.0'})
    deadline = monotonic() + 120
    with urllib.request.urlopen(request, timeout=30) as response, target.open('xb') as stream:
        final = urllib.parse.urlsplit(response.url)
        if final.scheme != 'https' or final.hostname not in ('www.gutenberg.org', 'gutenberg.org'):
            raise ValueError('Beklenmeyen kitap sunucusu.')
        if int(response.headers.get('Content-Length', '0') or '0') > MAX_BOOK:
            raise ValueError('Kitap uygulama için çok büyük (100 MiB sınırı).')
        total = 0
        while block := response.read(65536):
            total += len(block)
            if total > MAX_BOOK or monotonic() > deadline:
                raise ValueError('Kitap boyut veya süre sınırını aştı.')
            stream.write(block)
    return target


def download(directory, args):
    identifier = str(args.get('id', ''))
    if not re.fullmatch(r'swarm:[1-9][0-9]{0,12}', identifier):
        raise ValueError('Kaynak B kitap kimliği geçersiz.')
    output = Path(args.get('directory', '')).resolve()
    if not args.get('directory') or not output.is_dir():
        raise ValueError('İndirme klasörü hazır değil.')
    connection = connect(directory)
    try:
        fields, joins = select_clause(connection)
        row = connection.execute('SELECT ' + fields + ' FROM books b' + joins + ' WHERE b.id = ?', [int(identifier.split(':')[1])]).fetchone()
        if row is None:
            raise ValueError('Katalog kaydı bulunamadı.')
        record = dict(row)
        info = book(row)
    finally:
        connection.close()
    if not info['download_supported']:
        raise ValueError(info['unavailable_reason'])
    record['extension'] = info['extension']
    if shutil.disk_usage(output).free < MAX_BOOK + 512 * 1024**2:
        raise ValueError('İndirme için en az 612 MiB boş alan gerekli.')
    with tempfile.TemporaryDirectory(dir=output, prefix='.source-b-') as temp:
        stage = Path(temp)
        if record['source_id'] < 0:
            payload = gutenberg_file(record['source_id'], stage)
        else:
            import importlib
            root = str(Path(directory).resolve())
            if root not in sys.path:
                sys.path.insert(0, root)
            retrieval = importlib.import_module('retrieval')
            releases = importlib.import_module('releases')
            hit = {'source_id': record['source_id'], 'md5': record['md5'].hex(),
                   'name': record['release_name'], 'btih': record['release_hash'], 'format': record['extension']}
            try:
                manifest = releases.cached_manifest(hit)
            except (OSError, ValueError, subprocess.SubprocessError):
                manifest = releases.cached_manifest(hit, peers=True)
            _, length = retrieval.select(manifest, hit)
            if length > MAX_BOOK:
                raise ValueError('Kitap uygulama için çok büyük (100 MiB sınırı).')
            # Upstream transfer writes operational output to stdout; keep bridge JSON clean.
            class TransferProcess:
                def __getattr__(self, name):
                    return getattr(subprocess, name)
                def run(self, *positional, **options):
                    options.setdefault('stdout', sys.stderr)
                    return subprocess.run(*positional, **options)
            original = retrieval.subprocess
            try:
                retrieval.subprocess = TransferProcess()
                payload = retrieval.download(manifest, hit, stage, timeout=600)
            finally:
                retrieval.subprocess = original
        validate_file(payload, record['extension'])
        target = publish_file(payload, output, output_name(record))
    return {'path': str(target), 'filename': target.name, 'source': 'swarm'}


if __name__ == "__main__":
    directory, operation, encoded = sys.argv[1:4]
    args = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
    try:
        result = search(directory, args) if operation == 'search' else download(directory, args) if operation == 'download' else detail(directory, args)
    except sqlite3.OperationalError as error:
        result = {"error": "Swarmholler sorgusu tamamlanamadı. Daha belirgin bir arama dene."}
    except subprocess.TimeoutExpired:
        result = {'error': 'Kaynak B indirmesi zaman aşımına uğradı. Daha sonra tekrar deneyebilirsin.'}
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        result = {'error': str(error)[:500]}
    print(json.dumps(result, ensure_ascii=False))
