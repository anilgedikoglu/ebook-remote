// Public source labels are independent from internal provider identifiers.
export const sourceLabels = { zlib: 'Kaynak A', swarm: 'Kaynak B' };
export function sourceLabel(source) {
  return sourceLabels[source === 'swarm' ? 'swarm' : 'zlib'];
}
export function sourceMessage(value, source) {
  const fallback = source ? sourceLabel(source) : 'Kitap kaynağı';
  return String(value ?? '')
    .replace(/https?:\/\/[^\s<>"']+/gi, fallback)
    .replace(/\b(?:z[\s-]?library|z[\s-]?lib)\b/gi, 'Kaynak A')
    .replace(/\b(?:swarmholler|project\s+gutenberg|gutenberg|anna[’']?s?\s+archive)\b/gi, 'Kaynak B');
}
export function bookMetadata(book) {
  return [['Dil', book.language], ['Yıl', book.year], ['Boyut', book.size],
    ['Yayınevi', book.publisher], ['ISBN', book.isbn], ['Puan', book.rating],
    ['Katalog', book.catalog ? sourceLabel(book.source) : null]];
}
