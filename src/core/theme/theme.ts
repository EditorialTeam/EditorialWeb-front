export type Theme = 'light' | 'dark';
export const THEME_STORAGE_KEY = 'editorial_theme';

export function readThemePreference(): Theme | null {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : null;
  } catch {
    return null;
  }
}

export function resolveTheme(preference: Theme | null, systemDark: boolean): Theme {
  return preference ?? (systemDark ? 'dark' : 'light');
}
