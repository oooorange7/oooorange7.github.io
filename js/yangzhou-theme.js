(() => {
  const root = document.documentElement;
  try {
    const saved = localStorage.getItem('Stellar.theme');
    if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;
  } catch { /* The page also works when browser storage is unavailable. */ }
  document.addEventListener('DOMContentLoaded', () => {
    const buttons = typeof document.querySelectorAll === 'function'
      ? [...document.querySelectorAll('[data-yangzhou-theme]')]
      : [document.querySelector('[data-yangzhou-theme]')].filter(Boolean);
    if (!buttons.length) return;
    const toggle = () => {
      const current = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      const next = current === 'dark' ? 'light' : 'dark';
      root.dataset.theme = next;
      try { localStorage.setItem('Stellar.theme', next); } catch { /* Optional preference only. */ }
    };
    buttons.forEach(button => button.addEventListener('click', toggle));
  });
})();
