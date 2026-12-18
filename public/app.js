const $ = selector => document.querySelector(selector);
let serverURL = location.origin;
let pairingKey = '';
try {
  serverURL = localStorage.getItem('ebook-server') || location.origin;
  pairingKey = localStorage.getItem('ebook-key') || '';
} catch {}
function normalizedServer(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))
    throw new Error('HTTPS bilgisayar bağlantısı gerekli.');
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Yalnız bilgisayar servisinin ana adresini gir.');
  return url.origin;
}
const apiURL = route => new URL('/api/' + route, serverURL).toString();
let connected = false, currentPage = 1, lastSearch, lastTotal = 1;
let selectedBook, generation = 0;
const pendingPhone = new Set();
const text = value => Array.isArray(value) ? value.join(', ') : String(value ?? '');
function el(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = text(value);
  return node;
}
async function api(route, data) {
  const response = await fetch(apiURL(route), { credentials: 'same-origin',
    headers: { ...(pairingKey ? { Authorization: 'Bearer ' + pairingKey } : {}), ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(data === undefined ? {} : { method: 'POST', body: JSON.stringify(data) }) });
  let result;
  try { result = await response.json(); }
  catch { throw new Error('Bilgisayara ulaşılamıyor. Servis ve dış bağlantının açık olduğunu kontrol et.'); }
  if (!response.ok) {
    if (response.status === 401) { connected = false; updateConnection(); }
    throw new Error(result.error || 'İşlem tamamlanamadı.');
  }
  return result;
}
function updateConnection() {
  $('#connection').textContent = connected ? 'Kitaplığın bağlı' : 'Bağlan';
  $('#connection').classList.toggle('connected', connected);
}
function pair() {
  $('#server-url').value = serverURL === location.origin && location.hostname.endsWith('github.io') ? '' : serverURL;
  if (!$('#pairing').open) $('#pairing').showModal();
}
async function check() {
  try { await api('status'); connected = true; }
  catch { connected = false; }
  updateConnection();
}
$('#connection').onclick = pair;
$('#pair-close').onclick = () => $('#pairing').close();
async function authenticate(token, target = serverURL) {
  const oldURL = serverURL, oldKey = pairingKey;
  serverURL = normalizedServer(target); pairingKey = token;
  try { await api('session', { token }); }
  catch (error) { serverURL = oldURL; pairingKey = oldKey; throw error; }
  try { localStorage.setItem('ebook-server', serverURL); localStorage.setItem('ebook-key', pairingKey); } catch {}
  connected = true; updateConnection();
  $('#pair-token').value = ''; $('#pair-error').textContent = ''; $('#pairing').close();
  await refreshDownloads();
}
$('#pair-form').onsubmit = async event => {
  event.preventDefault();
  try { await authenticate($('#pair-token').value.trim(), $('#server-url').value.trim()); }
  catch (error) { $('#pair-error').textContent = error.message; }
};
function switchTab(tab) {
  $('#search-panel').hidden = tab !== 'search'; $('#downloads-panel').hidden = tab !== 'downloads';
  $('#tab-search').classList.toggle('active', tab === 'search'); $('#tab-downloads').classList.toggle('active', tab === 'downloads');
  if (tab === 'downloads') refreshDownloads().catch(error => { $('#downloads').textContent = error.message; });
}
$('#tab-search').onclick = () => switchTab('search');
$('#tab-downloads').onclick = () => switchTab('downloads');
function card(book) {
  const button = el('button', 'book-card'); button.type = 'button';
  button.append(el('span', 'book-spine', text(book.name || book.title).charAt(0) || '✦'));
  const content = el('div', 'card-text');
  content.append(el('h3', 'card-title', book.name || book.title || 'Başlık bilinmiyor'), el('div', 'card-author', text(book.authors) || 'Yazar bilinmiyor'));
  const meta = el('div', 'card-meta');
  for (const [index, value] of [book.extension?.toUpperCase(), book.year, book.language, book.size].entries()) {
    if (value) meta.append(el('span', index === 0 ? 'format-badge' : '', value));
  }
  content.append(meta); button.append(content); button.onclick = () => showBook(book); return button;
}
async function search(page = 1) {
  if (!connected) return pair();
  $('#search-button').disabled = true; $('#search-status').textContent = 'Kitaplar aranıyor…';
  try {
    const input = page === 1 ? { query: $('#query').value.trim(), language: $('#language').value,
      format: $('#format').value, from_year: $('#from-year').value, to_year: $('#to-year').value } : lastSearch;
    const result = await api('search', { ...input, page });
    lastSearch = input; currentPage = page; lastTotal = result.total_pages || 1;
    $('#results').replaceChildren();
    const books = result.books || [];
    for (const book of books) $('#results').append(card(book));
    $('#results-title').textContent = books.length ? 'Aradığın kitaplar' : 'Sonuç bulunamadı';
    $('#result-count').textContent = books.length ? `${books.length} sonuç` : '';
    if (!books.length) $('#results').append(el('p', 'intro', 'Kitap adını kısaltmayı veya dil ve biçim filtrelerini kaldırmayı dene.'));
    $('#pagination').hidden = !books.length || lastTotal <= 1;
    $('#page-label').textContent = `Sayfa ${currentPage}`;
    $('#previous').disabled = currentPage <= 1; $('#next').disabled = currentPage >= lastTotal;
    $('#search-status').textContent = '';
  } catch (error) { $('#search-status').textContent = error.message; }
  finally { $('#search-button').disabled = false; }
}
$('#search-form').onsubmit = event => { event.preventDefault(); search(); };
$('#previous').onclick = () => search(currentPage - 1);
$('#next').onclick = () => search(currentPage + 1);
$('#book-close').onclick = () => { generation++; $('#book-dialog').close(); };
$('#book-dialog').addEventListener('cancel', () => generation++);
function renderBook(book) {
  const detail = $('#book-detail'); detail.replaceChildren();
  detail.append(el('p', 'eyebrow', book.extension?.toUpperCase() || 'KİTAP'),
    el('h2', '', book.name || book.title || 'Kitap'), el('p', '', text(book.authors) || 'Yazar bilinmiyor'));
  const metadata = el('dl', 'detail-meta');
  for (const [label, value] of [['Dil', book.language], ['Yıl', book.year], ['Boyut', book.size], ['Yayınevi', book.publisher], ['ISBN', book.isbn], ['Puan', book.rating]]) {
    if (value) { const row = el('div'); row.append(el('dt', '', label), el('dd', '', value)); metadata.append(row); }
  }
  detail.append(metadata);
  if (book.description) {
    // Descriptions are untrusted data: never insert remote HTML into the page.
    const parsed = new DOMParser().parseFromString(text(book.description), 'text/html');
    detail.append(el('p', 'description', parsed.body.textContent));
  }
  const button = el('button', 'primary download-button', 'Telefona ve bilgisayara indir');
  button.type = 'button'; button.onclick = () => download(book, button);
  detail.append(button, el('p', 'download-note', 'Önce masaüstü / ebook klasörüne kaydedilir. Sonra telefon indirmesi başlar; Safari’nin indirme onayını kabul et.'));
  const status = el('div', 'message'); status.id = 'download-status'; status.setAttribute('role', 'status'); detail.append(status);
}
async function showBook(book) {
  selectedBook = book; const current = ++generation;
  renderBook(book); $('#book-dialog').showModal();
  try {
    const detail = await api('book', { id: book.id });
    if (current === generation && $('#book-dialog').open) { selectedBook = { ...book, ...detail }; renderBook(selectedBook); }
  } catch (error) { if (current === generation) $('#download-status').textContent = 'Ayrıntılar alınamadı: ' + error.message; }
}
async function phoneDownload(job) {
  const result = await api('file-ticket', { id: job.id });
  const anchor = el('a'); anchor.href = apiURL('files/' + job.id) + '?ticket=' + encodeURIComponent(result.ticket); anchor.download = job.filename || 'book.epub';
  document.body.append(anchor); anchor.click(); anchor.remove();
}
async function download(book, button) {
  button.disabled = true;
  const status = $('#download-status'); status.textContent = 'Bilgisayara indiriliyor. Bu ekranı açık tutabilirsin…';
  try {
    const job = await api('jobs', { id: book.id, title: book.name || book.title });
    if (job.status === 'complete') {
      status.textContent = 'Bilgisayardaki kopya hazır. Telefon indirmesi başlatıldı.';
      await phoneDownload(job); appendSave(status, job);
    } else if (job.status === 'downloading') {
      pendingPhone.add(job.id);
      try { sessionStorage.setItem('pending-phone', JSON.stringify([...pendingPhone])); } catch {}
      button.textContent = 'İndirme sürüyor…';
    } else { status.textContent = job.error || 'İşlem tamamlanamadı. Bilgisayardaki klasörü kontrol et.'; button.disabled = false; }
    await refreshDownloads();
  } catch (error) { status.textContent = error.message; button.disabled = false; }
}
function appendSave(parent, job) {
  const link = saveButton(job);
  parent.append(el('p', '', 'İndirme başlamazsa aşağıdaki düğmeye dokun. İndirme bittikten sonra dosya Safari’nin İndirilenler klasöründe olur.'), link);
}
function saveButton(job) {
  const button = el('button', 'save-link', 'Dosyalar’a indir'); button.type = 'button';
  button.onclick = async () => {
    button.disabled = true;
    try { await phoneDownload(job); }
    catch (error) { button.textContent = error.message; }
    finally { button.disabled = false; }
  };
  return button;
}
async function refreshDownloads() {
  if (!connected) return;
  const jobs = await api('jobs'); $('#downloads').replaceChildren();
  if (!jobs.length) $('#downloads').append(el('p', 'intro', 'Henüz kitap indirmedin. Kitap bul bölümünden başlayabilirsin.'));
  for (const job of jobs) {
    const row = el('article', 'download-item'); row.append(el('h3', '', job.title));
    row.append(el('p', '', job.status === 'complete' ? 'Bilgisayara kaydedildi · ebook' : job.status === 'downloading' ? 'Bilgisayara indiriliyor…' : job.error || 'İndirme tamamlanamadı.'));
    if (job.status === 'complete') {
      row.append(saveButton(job));
    }
    $('#downloads').append(row);
    if (pendingPhone.has(job.id) && job.status !== 'downloading') {
      pendingPhone.delete(job.id);
      if (job.status === 'complete') {
        await phoneDownload(job);
        if (selectedBook?.id === job.bookId && $('#book-dialog').open) {
          const status = $('#download-status'); status.textContent = 'Bilgisayara kaydedildi. Telefon indirmesi başlatıldı.'; appendSave(status, job);
          $('.download-button').textContent = 'Bilgisayardaki kopya hazır';
        }
      } else if (selectedBook?.id === job.bookId && $('#book-dialog').open) {
        $('#download-status').textContent = job.error || 'İndirme tamamlanamadı.';
      }
      try { sessionStorage.setItem('pending-phone', JSON.stringify([...pendingPhone])); } catch {}
    }
  }
}
try { for (const id of JSON.parse(sessionStorage.getItem('pending-phone') || '[]')) pendingPhone.add(id); } catch {}
const fragment = new URLSearchParams(location.hash.slice(1));
if (fragment.has('key')) {
  const token = fragment.get('key'); history.replaceState(null, '', location.pathname);
  try { await authenticate(token, fragment.get('server') || serverURL); } catch (error) { pair(); $('#pair-error').textContent = error.message; }
} else { await check(); if (connected) await refreshDownloads().catch(() => {}); }
setInterval(() => { if (connected && !document.hidden) refreshDownloads().catch(() => {}); }, 3000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) check().then(() => refreshDownloads()).catch(() => {}); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
