import type { ThemeMode } from '../core/types';

const VALID: ThemeMode[] = ['dark', 'night', 'system'];

export function applyTheme(mode: ThemeMode): void {
  const root = document.documentElement;
  const resolved: 'dark' | 'night' =
    mode === 'system' ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'dark' : 'dark') : mode;
  root.dataset.theme = resolved;
  root.dataset.themeMode = mode;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = resolved === 'night' ? '#0a0000' : '#0b0f19';
}

export function parseThemeMode(value: string | undefined): ThemeMode | null {
  if (!value) return null;
  return (VALID as string[]).includes(value) ? (value as ThemeMode) : null;
}

export function watchSystemTheme(onChange: () => void): void {
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  query.addEventListener('change', onChange);
}
