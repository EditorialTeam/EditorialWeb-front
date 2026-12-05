// Apply the saved or system theme before the page is painted.
(() => {
  let saved;
  try { saved = localStorage.getItem('editorial_theme'); } catch { /* Storage can be disabled. */ }
  const systemDark = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = saved === 'light' || saved === 'dark' ? saved : systemDark ? 'dark' : 'light';
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.classList.toggle('light', theme === 'light');
  document.documentElement.style.colorScheme = theme;
})();
