import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

const script = readFileSync(new URL('../public/appearance.js', import.meta.url), 'utf8');
function page(search = '', systemDark = false, native = false) {
  const classes = new Set();
  const root = { dataset: {}, classList: { toggle(name, on) { on ? classes.add(name) : classes.delete(name); } } };
  let color, changed;
  const system = { matches: systemDark, addEventListener(event, fn) { assert.equal(event, 'change'); changed = fn; } };
  const window = native ? { LeaderReader: { postMessage() {} } } : {};
  vm.runInNewContext(script, { window, document: { documentElement: root, querySelector: () => ({ setAttribute: (_, value) => { color = value; } }) }, location: { search }, URLSearchParams, matchMedia: () => system });
  return { root, classes, window, color: () => color, system(dark) { system.matches = dark; changed(); } };
}

test('uygulamanın gece seçimi ilk çizimden önce uygulanır; sistem tercihini geçersiz kılar', () => {
  const p = page('?theme=dark&embedded=1');
  assert.equal(p.root.dataset.theme, 'dark');
  assert.equal(p.color(), '#000000');
  assert.ok(p.classes.has('reader-embedded'));
  p.system(false);
  assert.equal(p.root.dataset.theme, 'dark');
});
test('uygulamada tema değişikliği aynı sayfaya anında aktarılır', () => {
  const p = page('?theme=light', true);
  assert.equal(p.root.dataset.theme, 'light');
  p.window.ebookReaderAppearance({ theme: 'dark', embedded: true });
  assert.equal(p.root.dataset.theme, 'dark');
  assert.ok(p.classes.has('reader-embedded'));
  p.window.ebookReaderAppearance({ theme: 'light' });
  assert.equal(p.root.dataset.theme, 'light');
  assert.equal(p.color(), '#ffffff');
  p.system(true);
  assert.equal(p.root.dataset.theme, 'light');
});
test('bağımsız tarayıcı cihaz temasını izler; geçersiz tema değeri yok sayılır', () => {
  const p = page('?theme=invalid', false);
  assert.equal(p.root.dataset.theme, 'light');
  p.system(true);
  assert.equal(p.root.dataset.theme, 'dark');
  assert.equal(p.color(), '#000000');
});
test('uygulama kanalı gömülü görünümü açar; tema betiği CSS öncesinde yüklenir', () => {
  assert.ok(page('', false, true).classes.has('reader-embedded'));
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('appearance.js') < html.indexOf('style.css'));
});
