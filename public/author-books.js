const normalize = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();

export function bookAuthors(book) {
  const values = Array.isArray(book.authors) ? book.authors : [book.authors];
  return values.filter(value => typeof value === 'string' && value.trim()).map(value => value.trim());
}

export function otherAuthorBooks(books, selected, author) {
  const seen = new Set([normalize(selected.name || selected.title)]);
  return books.filter(book => {
    const title = normalize(book.name || book.title);
    if (!title || book.id === selected.id || seen.has(title)) return false;
    // A name mentioned in a title is not proof of authorship.
    if (!bookAuthors(book).some(value => normalize(value) === normalize(author))) return false;
    seen.add(title);
    return true;
  });
}
