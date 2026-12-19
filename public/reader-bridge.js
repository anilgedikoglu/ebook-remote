const waiting = new Map();

export function hasReaderBridge() {
  return typeof window.LeaderReader?.postMessage === 'function';
}

export function sendToReader(book, { timeout = 480_000 } = {}) {
  if (!hasReaderBridge()) return Promise.reject(new Error('Uygulama bağlantısı bulunamadı.'));
  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID();
    const timer = setTimeout(() => {
      waiting.delete(requestId);
      reject(new Error('Kütüphaneye ekleme doğrulanamadı. Kitaplığını kontrol edip yeniden dene.'));
    }, timeout);
    waiting.set(requestId, { resolve, reject, timer });
    try {
      window.LeaderReader.postMessage(JSON.stringify({ ...book, type: 'import-book', requestId }));
    } catch {
      clearTimeout(timer); waiting.delete(requestId);
      reject(new Error('Kütüphaneye aktarma başlatılamadı.'));
    }
  });
}

window.ebookReaderImportResult = result => {
  if (!result || typeof result.requestId !== 'string') return;
  const task = waiting.get(result.requestId);
  if (!task) return;
  clearTimeout(task.timer); waiting.delete(result.requestId);
  if (result.ok === true) task.resolve();
  else task.reject(new Error(typeof result.error === 'string' ? result.error : 'Kütüphaneye eklenemedi.'));
};
