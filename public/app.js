import { hasReaderBridge, sendToReader, authorizeDownload } from './reader-bridge.js?v=20261223c';
import { bookAuthors, otherAuthorBooks } from './author-books.js';

const $ = selector => document.querySelector(selector);
if (hasReaderBridge()) {
  $('.install-note').hidden = true;
  window.ebookReaderAppearance?.({ embedded: true });
}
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
let connected = false, lastSearch, searchGeneration = 0;
let starting = true, nativeConnection;
let connectionScope = 'catalog', requiresDownloadAuthorization = true;
const ownJobs = new Set();
try { for (const id of JSON.parse(localStorage.getItem('reader-jobs') || '[]')) if (/^[a-f0-9]{32}$/.test(id)) ownJobs.add(id); } catch {}
function rememberJob(job) {
  ownJobs.add(job.id);
  while (ownJobs.size > 50) ownJobs.delete(ownJobs.values().next().value);
  try { localStorage.setItem('reader-jobs', JSON.stringify([...ownJobs])); } catch {}
}
const sourceLabels = { zlib: 'Kaynak A', swarm: 'Kaynak B' };
let selectedBook, generation = 0;
const pendingPhone = new Set();
const text = value => Array.isArray(value) ? value.join(', ') : String(value ?? '');
function el(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = text(value);
  return node;
}
async function api(route, data, permit) {
  const controller = new AbortController();
  const timer = route === 'status' ? setTimeout(() => controller.abort(), 8000) : null;
  let response;
  try { response = await fetch(apiURL(route), { credentials: 'same-origin', signal: controller.signal,
    headers: { ...(pairingKey ? { Authorization: 'Bearer ' + pairingKey } : {}), ...(permit ? { 'X-Download-Permit': permit } : {}), ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(data === undefined ? {} : { method: 'POST', body: JSON.stringify(data) }) }); }
  finally { if (timer !== null) clearTimeout(timer); }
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
  $('#connection').textContent = connected ? (connectionScope === 'catalog' ? 'Arama bağlı' : 'Kitaplığın bağlı') : 'Bağlan';
  $('#connection').classList.toggle('connected', connected);
  if (connected && pairingKey && hasReaderBridge()) {
    window.LeaderReader.postMessage(JSON.stringify({ type: 'connection', server: serverURL, token: pairingKey }));
  }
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
  await initialReaderSearch();
}
let initialSearchDone = false;
async function initialReaderSearch() {
  if (initialSearchDone || !connected) return;
  const params = new URLSearchParams(location.search), query = params.get('query');
  if (!query || query.length > 300) return;
  initialSearchDone = true;
  $('#query').value = query;
  const id = params.get('book');
  if (id && (/^\d+:[a-zA-Z0-9_-]{1,128}$/.test(id) || /^swarm:[1-9]\d{0,12}$/.test(id))) {
    await showBook({ id, name: query, source: id.startsWith('swarm:') ? 'swarm' : 'zlib' });
  } else await search();
}
window.ebookReaderConnect = async config => {
  if (!hasReaderBridge() || !config) return;
  connectionScope = config.scope || 'full';
  window.ebookReaderAppearance?.({godMode: connectionScope !== 'catalog'});
  requiresDownloadAuthorization = config.downloadAuthorization === true || connectionScope === 'catalog';
  if (connected && serverURL === config.server && pairingKey === config.token) return;
  if (starting) { nativeConnection = config; return; }
  try { await authenticate(config.token, config.server); }
  catch (error) { $('#search-status').textContent = error.message; }
};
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
function sourceSection(source) {
  const section = el('section', 'source-section'); section.id = 'source-' + source;
  const heading = el('div', 'source-heading'); heading.append(el('h3', '', sourceLabels[source]));
  const count = el('span', 'source-count'); count.id = 'source-count-' + source; heading.append(count);
  const status = el('p', 'source-status', 'Aranıyor…'); status.id = 'source-status-' + source;
  status.setAttribute('role', 'status');
  const list = el('div'); list.id = 'source-list-' + source;
  const pages = el('div', 'pagination'); pages.id = 'source-pages-' + source; pages.hidden = true;
  section.append(heading, status, list, pages);
  return section;
}
async function searchSource(source, page, requestGeneration) {
  const status = $('#source-status-' + source), list = $('#source-list-' + source), pages = $('#source-pages-' + source);
  status.textContent = 'Aranıyor…'; pages.hidden = true;
  try {
    const result = await api(source === 'swarm' ? 'search/swarm' : 'search', { ...lastSearch, page });
    if (requestGeneration !== searchGeneration) return;
    const books = result.books || []; list.replaceChildren();
    for (const book of books) list.append(card({ ...book, source }));
    $('#source-count-' + source).textContent = books.length ? `${books.length} sonuç` : '';
    status.textContent = books.length ? (source === 'swarm' ? 'Yerel katalog · indirilebilirlik dosya eşleştirmesine ve bağlantılara bağlıdır.' : '') : 'Bu kaynakta eşleşme bulunamadı.';
    const hasMore = source === 'swarm' ? result.has_more : page < (result.total_pages || 1);
    pages.replaceChildren();
    if (page > 1 || hasMore) {
      const previous = el('button', 'secondary', 'Önceki'); previous.type = 'button'; previous.disabled = page <= 1;
      previous.onclick = () => searchSource(source, page - 1, requestGeneration);
      const next = el('button', 'secondary', 'Sonraki'); next.type = 'button'; next.disabled = !hasMore;
      next.onclick = () => searchSource(source, page + 1, requestGeneration);
      pages.append(previous, el('span', '', `Sayfa ${page}`), next); pages.hidden = false;
    }
    return books.map(book => ({ ...book, source }));
  } catch (error) {
    if (requestGeneration !== searchGeneration) return;
    list.replaceChildren(); status.textContent = error.message;
    $('#source-count-' + source).textContent = 'Ulaşılamıyor';
  }
}
async function search() {
  if (!connected) return pair();
  const requestGeneration = ++searchGeneration;
  $('#search-button').disabled = true; $('#search-status').textContent = '';
  try {
    lastSearch = { query: $('#query').value.trim(), language: $('#language').value,
      format: $('#format').value, from_year: $('#from-year').value, to_year: $('#to-year').value };
    $('#results').replaceChildren();
    $('#results-title').textContent = 'Kaynaklara göre sonuçlar';
    $('#result-count').textContent = '2 kaynak';
    for (const source of ['zlib', 'swarm']) $('#results').append(sourceSection(source));
    const results = await Promise.allSettled(['zlib', 'swarm'].map(source => searchSource(source, 1, requestGeneration)));
    if (requestGeneration === searchGeneration) {
      const first = results.flatMap(result => result.status === 'fulfilled' ? result.value || [] : [])
        .find(book => bookAuthors(book).length);
      if (first) appendAuthorBooks($('#results'), first, () => requestGeneration === searchGeneration);
    }
  } catch (error) { $('#search-status').textContent = error.message; }
  finally { $('#search-button').disabled = false; }
}
$('#search-form').onsubmit = event => { event.preventDefault(); search(); };
$('#book-close').onclick = () => { generation++; $('#book-dialog').close(); };
$('#book-dialog').addEventListener('cancel', () => generation++);
function renderBook(book) {
  const detail = $('#book-detail'); detail.replaceChildren();
  detail.append(el('p', 'eyebrow', sourceLabels[book.source === 'swarm' ? 'swarm' : 'zlib'] + (book.extension ? ' · ' + book.extension.toUpperCase() : '')),
    el('h2', '', book.name || book.title || 'Kitap'), el('p', '', text(book.authors) || 'Yazar bilinmiyor'));
  const metadata = el('dl', 'detail-meta');
  for (const [label, value] of [['Dil', book.language], ['Yıl', book.year], ['Boyut', book.size], ['Yayınevi', book.publisher], ['ISBN', book.isbn], ['Puan', book.rating], ['Katalog', book.catalog]]) {
    if (value) { const row = el('div'); row.append(el('dt', '', label), el('dd', '', value)); metadata.append(row); }
  }
  detail.append(metadata);
  if (book.description) {
    // Descriptions are untrusted data: never insert remote HTML into the page.
    const parsed = new DOMParser().parseFromString(text(book.description), 'text/html');
    detail.append(el('p', 'description', parsed.body.textContent));
  }
  const isSwarm = book.source === 'swarm';
  const supported = !isSwarm || book.download_supported === true;
  const button = el('button', 'primary download-button', 'Kütüphaneye ve bilgisayara indir');
  button.type = 'button';
  button.disabled = !supported || !hasReaderBridge();
  button.onclick = () => download(book, button);
  const note = !supported ? (book.unavailable_reason || 'Bu kayıt için dosya eşleştirmesi bulunamadı.')
    : !hasReaderBridge() ? 'Kitabı kütüphanene ve bilgisayara kaydetmek için bu sayfayı Leader Reader uygulamasından aç.'
    : isSwarm ? 'Uygulama kütüphanene ve bilgisayardaki ebook klasörüne kaydedilir. Dosyayı paylaşan bağlantı yoksa indirme tamamlanamayabilir.'
    : 'Uygulama kütüphanene ve bilgisayardaki ebook klasörüne kaydedilir.';
  detail.append(button, el('p', 'download-note', note));
  if (isSwarm && !supported) {
    const retry = el('button', 'secondary', 'Bu başlığı Kaynak A’da ara');
    retry.type = 'button';
    retry.onclick = () => { generation++; $('#book-dialog').close(); $('#query').value = book.name || book.title || ''; search(); };
    detail.append(retry);
  }
  const status = el('div', 'message'); status.id = 'download-status'; status.setAttribute('role', 'status'); detail.append(status);
}
async function showBook(book) {
  selectedBook = book; const current = ++generation;
  renderBook(book); $('#book-dialog').showModal();
  try {
    const detail = await api('book', { id: book.id });
    if (current === generation && $('#book-dialog').open) { selectedBook = { ...book, ...detail }; renderBook(selectedBook); }
  } catch (error) { if (current === generation) $('#download-status').textContent = 'Ayrıntılar alınamadı: ' + error.message; }
  if (current === generation && $('#book-dialog').open)
    appendAuthorBooks($('#book-detail'), selectedBook, () => current === generation && $('#book-dialog').open);
}
function appendAuthorBooks(parent, book, isCurrent) {
  const author = bookAuthors(book)[0];
  if (!author) return;
  const section = el('section', 'author-books');
  section.append(el('h2', '', 'Aynı yazarın diğer kitapları'), el('p', '', author));
  parent.append(section);
  for (const source of ['zlib', 'swarm']) {
    const group = el('section', 'source-section');
    group.append(el('h3', '', sourceLabels[source]));
    const status = el('p', 'source-status', 'Aranıyor…'); status.setAttribute('role', 'status');
    const list = el('div'), pages = el('div', 'pagination');
    group.append(status, list, pages); section.append(group);
    let loading = false;
    async function load(page) {
      if (loading) return;
      loading = true; status.textContent = 'Aranıyor…';
      for (const button of pages.querySelectorAll('button')) button.disabled = true;
      try {
        const result = await api(source === 'swarm' ? 'search/swarm' : 'search', {
          language: lastSearch?.language || '', format: lastSearch?.format || '', query: author, page,
        });
        if (!isCurrent() || !section.isConnected) return;
        const books = otherAuthorBooks(result.books || [], book, author);
        list.replaceChildren(...books.map(item => card({ ...item, source })));
        status.textContent = books.length ? '' : 'Bu sayfada aynı yazara ait başka kitap bulunamadı.';
        const more = source === 'swarm' ? result.has_more : page < (result.total_pages || 1);
        pages.replaceChildren();
        if (page > 1 || more) {
          const previous = el('button', 'secondary', 'Önceki'); previous.type = 'button'; previous.disabled = page === 1;
          previous.onclick = () => load(page - 1);
          const next = el('button', 'secondary', 'Sonraki'); next.type = 'button'; next.disabled = !more;
          next.onclick = () => load(page + 1);
          pages.append(previous, el('span', '', `Sayfa ${page}`), next);
        }
      } catch (error) {
        if (isCurrent() && section.isConnected) {
          status.textContent = error.message;
          const retry = el('button', 'secondary', 'Tekrar dene'); retry.type = 'button'; retry.onclick = () => load(page);
          pages.replaceChildren(retry);
        }
      } finally { loading = false; }
    }
    void load(1);
  }
}
async function phoneDownload(job) {
  if (!hasReaderBridge()) throw new Error('İndirme için Leader Reader uygulamasından aç.');
  const permit = requiresDownloadAuthorization ? await authorizeDownload(job.bookId) : undefined;
  const result = await api('file-ticket', { id: job.id }, permit);
  const url = apiURL('files/' + job.id) + '?ticket=' + encodeURIComponent(result.ticket);
  await sendToReader({ jobId: job.id, filename: job.filename, title: job.title, url });
}

async function download(book, button) {
  if (!hasReaderBridge()) return;
  button.disabled = true;
  const status = $('#download-status'); status.textContent = 'İndirme hazırlanıyor…';
  try {
    const permit = requiresDownloadAuthorization ? await authorizeDownload(book.id) : undefined;
    status.textContent = 'Bilgisayara indiriliyor. Bu ekranı açık tutabilirsin…';
    const job = await api('jobs', { id: book.id, title: book.name || book.title }, permit);
    rememberJob(job);
    if (job.status === 'complete') {
      status.textContent = 'Kütüphaneye ekleniyor…';
      await phoneDownload(job);
      if (hasReaderBridge()) status.textContent = 'Bilgisayara ve uygulama kütüphanene kaydedildi.';
      appendSave(status, job);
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
  parent.append(el('p', '', 'Kitap kütüphanende görünmüyorsa tekrar ekleyebilirsin.'), link);
}
function saveButton(job) {
  const button = el('button', 'save-link', 'Kütüphaneye ekle'); button.type = 'button';
  button.disabled = !hasReaderBridge();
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
  const jobs = await api(connectionScope === 'catalog' ? 'jobs?ids=' + [...ownJobs].join(',') : 'jobs'); $('#downloads').replaceChildren();
  if (!jobs.length) $('#downloads').append(el('p', 'intro', 'Henüz kitap indirmedin. Kitap bul bölümünden başlayabilirsin.'));
  for (const job of jobs) {
    const row = el('article', 'download-item'); row.append(el('h3', '', job.title));
    row.append(el('p', '', job.status === 'complete' ? 'Bilgisayardaki ebook klasörüne kaydedildi' : job.status === 'downloading' ? 'Bilgisayara indiriliyor…' : job.error || 'İndirme tamamlanamadı.'));
    if (job.status === 'complete') {
      row.append(saveButton(job));
    }
    $('#downloads').append(row);
    if (pendingPhone.has(job.id) && job.status !== 'downloading') {
      pendingPhone.delete(job.id);
      try { sessionStorage.setItem('pending-phone', JSON.stringify([...pendingPhone])); } catch {}
      if (job.status === 'complete') {
        try { await phoneDownload(job); }
        catch (error) {
          if (selectedBook?.id === job.bookId && $('#book-dialog').open) {
            const status = $('#download-status'); status.textContent = error.message; appendSave(status, job);
          }
          row.append(el('p', '', error.message));
          continue;
        }
        if (selectedBook?.id === job.bookId && $('#book-dialog').open) {
          const status = $('#download-status'); status.textContent = 'Bilgisayara ve uygulama kütüphanene kaydedildi.'; appendSave(status, job);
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
} else { await check(); if (connected) { await refreshDownloads().catch(() => {}); await initialReaderSearch(); } }
starting = false;
if (nativeConnection) await window.ebookReaderConnect(nativeConnection);
if (hasReaderBridge()) window.LeaderReader.postMessage(JSON.stringify({ type: 'ready' }));
setInterval(() => { if (connected && !document.hidden) refreshDownloads().catch(() => {}); }, 3000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) check().then(() => refreshDownloads()).catch(() => {}); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
