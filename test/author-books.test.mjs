import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookAuthors, otherAuthorBooks } from '../public/author-books.js';

test('aynı yazarı doğrular; seçilen kitabı, başka baskılarını ve tekrarları çıkarır', () => {
  const selected = { id: '1', title: 'İlk kitap', authors: ['Örnek Yazar'] };
  const books = [selected,
    { id: '2', title: 'İLK KİTAP', authors: ['Örnek Yazar'] },
    { id: '3', title: 'Diğer kitap', authors: ['örnek yazar'] },
    { id: '4', title: 'Diğer kitap', authors: ['Örnek Yazar'] },
    { id: '5', title: 'Örnek Yazar hakkında', authors: ['Başka Yazar'] },
    { id: '6', title: 'Ortak eser', authors: ['Başka Yazar', 'Örnek Yazar'] },
    { id: '7', title: 'Bilinmeyen' },
  ];
  assert.deepEqual(otherAuthorBooks(books, selected, 'Örnek Yazar').map(book => book.id), ['3', '6']);
  assert.deepEqual(bookAuthors({ authors: '  Örnek Yazar ' }), ['Örnek Yazar']);
  assert.deepEqual(bookAuthors({ authors: [null, {}, ' '] }), []);
});
