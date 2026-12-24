import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookMetadata, sourceMessage } from '../public/source-presentation.js';

test('remote catalog labels cannot leak provider names, including old server responses', () => {
  for (const catalog of ['Z-Library arşiv kataloğu (2022)', 'Project Gutenberg', 'Other organization']) {
    assert.deepEqual(bookMetadata({source: 'swarm', catalog}).at(-1), ['Katalog', 'Kaynak B']);
    assert.deepEqual(bookMetadata({source: 'zlib', catalog}).at(-1), ['Katalog', 'Kaynak A']);
  }
  assert.equal(bookMetadata({source: 'swarm'}).at(-1)[1], null);
});
test('source errors and links use public labels', () => {
  assert.equal(sourceMessage('Zlib bağlantısı kapandı.'), 'Kaynak A bağlantısı kapandı.');
  assert.equal(sourceMessage('Swarmholler / Project Gutenberg / Anna’s Archive'), 'Kaynak B / Kaynak B / Kaynak B');
  assert.equal(sourceMessage('Failed: https://example.org/private/path', 'swarm'), 'Failed: Kaynak B');
});
test('bibliographic metadata and actionable errors are preserved', () => {
  assert.deepEqual(bookMetadata({publisher: 'Örnek Yayınevi', year: 2020}).slice(1, 4),
    [['Yıl', 2020], ['Boyut', undefined], ['Yayınevi', 'Örnek Yayınevi']]);
  assert.equal(sourceMessage('İki indirme sürüyor. Tamamlanmalarını bekle.'), 'İki indirme sürüyor. Tamamlanmalarını bekle.');
});
