// Runs before the stylesheet so embedded pages never flash the wrong theme.
(() => {
  const params = new URLSearchParams(location.search);
  const system = matchMedia('(prefers-color-scheme: dark)');
  let theme = params.get('theme');
  let explicit = theme === 'dark' || theme === 'light';
  let embedded = params.get('embedded') === '1' || !!window.LeaderReader?.postMessage;
  function apply() {
    const dark = explicit ? theme === 'dark' : system.matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.classList.toggle('reader-embedded', embedded);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#ffffff');
  }
  window.ebookReaderAppearance = config => {
    if (config?.theme === 'dark' || config?.theme === 'light') {
      theme = config.theme;
      explicit = true;
    }
    if (typeof config?.embedded === 'boolean') embedded = config.embedded;
    apply();
  };
  system.addEventListener('change', apply);
  apply();
})();
