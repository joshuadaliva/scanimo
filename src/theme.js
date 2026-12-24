const dark = matchMedia('(prefers-color-scheme: dark)')

export function getTheme() {
  try { return localStorage.getItem('theme') || 'auto' } catch { return 'auto' }
}
export function applyTheme(t = getTheme()) {
  const isDark = t === 'dark' || (t === 'auto' && dark.matches)
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]').content = isDark ? '#0C111D' : '#F3F5F9'
}
export function setTheme(t) {
  try { localStorage.setItem('theme', t) } catch { /* private mode: lasts until the app closes */ }
  applyTheme(t)
}
dark.addEventListener('change', () => applyTheme())
