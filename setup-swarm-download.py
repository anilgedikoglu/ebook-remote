import hashlib,json,os,re,subprocess,urllib.request,zipfile,io
from pathlib import Path
import argparse
parser=argparse.ArgumentParser();parser.add_argument('--data-root',default='D:/EbookRemote');options=parser.parse_args()
base=Path(options.data_root).resolve();root=base/'swarmholler';state=Path(os.environ['LOCALAPPDATA'])/'EbookRemote';binary=base/'bin/aria2c.exe'
def get(url,limit):
 req=urllib.request.Request(url,headers={'User-Agent':'LeaderReader-Setup/1.0'})
 with urllib.request.urlopen(req,timeout=120) as r:
  b=r.read(limit+1)
  if len(b)>limit: raise ValueError('Oversize setup download')
  return b
if not binary.exists():
 release=json.loads(get('https://api.github.com/repos/aria2/aria2/releases/latest',2000000))
 assets=[x for x in release['assets'] if re.fullmatch(r'aria2-[0-9.]+-win-64bit-build[0-9]+\.zip',x['name'])]
 if len(assets)!=1: raise ValueError('No unique official Windows aria2 asset')
 archive=get(assets[0]['browser_download_url'],30000000)
 if (assets[0].get('digest') or '').startswith('sha256:') and hashlib.sha256(archive).hexdigest()!=assets[0]['digest'].split(':')[1]: raise ValueError('aria2 asset digest mismatch')
 with zipfile.ZipFile(io.BytesIO(archive)) as z:
  matches=[x for x in z.infolist() if Path(x.filename).name=='aria2c.exe' and x.file_size<30000000]
  if len(matches)!=1: raise ValueError('No unique aria2 executable')
  binary.parent.mkdir(parents=True,exist_ok=True);binary.write_bytes(z.read(matches[0]))
 print('Official aria2 Windows runtime installed',flush=True)
state.joinpath('swarm-aria2.txt').write_text(str(binary),encoding='utf8')
folder=root/'aa-index';folder.mkdir(exist_ok=True);dest=folder/'torrents.json'
expected='19fd1013dbf37f0031f0a0ddde7e0f87ec1dc7a06939e0e2dbfcd794cb3d19dc'
if not dest.exists():
 data=get('https://web.archive.org/web/20261210013814id_/https://annas-archive.gl/dyn/torrents.json',32000000)
 if hashlib.sha256(data).hexdigest()!=expected: raise ValueError('Inventory digest mismatch')
 dest.write_bytes(data)
if hashlib.sha256(dest.read_bytes()).hexdigest()!=expected: raise ValueError('Inventory digest mismatch')
print('Pinned torrent inventory verified',flush=True)
if not (root/'releases.db').exists():
 subprocess.run([str(base/'python/Scripts/python.exe'),'-u','map_torrents.py',str(dest)],cwd=root,check=True)
print('Source B retrieval mapping ready',flush=True)


# aria2 on Windows emits CRLF; normalize its listing before the upstream
# full infohash comparison and file selection. Verification stays enabled.
p=root/'manifests.py'
s=p.read_text(encoding='utf8')
slash = chr(92)
replacement = '    output = output.replace(b"' + slash + 'r' + slash + 'n", b"' + slash + 'n")' + chr(10)
s = chr(10).join(line for line in s.split(chr(10)) if not line.startswith('    output = output.replace('))
needle = '    hashes = re.findall('
if needle not in s: raise ValueError('Unexpected upstream manifest parser')
s = s.replace(needle, replacement + needle, 1)
p.write_text(s, encoding='utf8')
print('Windows manifest listing compatibility ready',flush=True)
