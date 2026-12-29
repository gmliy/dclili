export const THEME_STORAGE_KEY = 'dclili:theme'
export const THEME_CHANGE_EVENT = 'dclili:theme-change'

export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export function isValidThemePreference(val: string | null | undefined): val is ThemePreference {
  return val === 'light' || val === 'dark' || val === 'system'
}

export function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function resolveTheme(pref: ThemePreference): ResolvedTheme {
  return pref === 'system' ? getSystemTheme() : pref
}

export function getStoredThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system'
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY)
    if (isValidThemePreference(raw)) return raw
  } catch {
    // ignore storage restriction
  }
  return 'system'
}

export function applyThemeToDom(pref: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(pref)
  if (typeof document === 'undefined') return resolved
  const root = document.documentElement
  root.setAttribute('data-theme', resolved)
  root.setAttribute('data-theme-pref', pref)
  const color = resolved === 'dark' ? '#111111' : '#ffffff'
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.setAttribute('content', color)
  })
  return resolved
}

export function setThemePreference(pref: ThemePreference): ResolvedTheme {
  const resolved = applyThemeToDom(pref)
  try {
    localStorage.setItem(THEME_STORAGE_KEY, pref)
  } catch {
    // ignore storage restriction
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT))
  }
  return resolved
}

export const THEME_INIT_SCRIPT = `(function(){try{var k='${THEME_STORAGE_KEY}';var p=localStorage.getItem(k);if(p!=='light'&&p!=='dark'&&p!=='system'){p='system';}var dark=p==='dark'||(p==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);var m=dark?'dark':'light';var el=document.documentElement;el.setAttribute('data-theme',m);el.setAttribute('data-theme-pref',p);var c=dark?'#111111':'#ffffff';document.querySelectorAll('meta[name="theme-color"]').forEach(function(mt){mt.setAttribute('content',c);});}catch(e){}})();`
