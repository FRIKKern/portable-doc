// The playground's colours: one light and one dark set of --pg-* properties, the only place a colour
// is written. The page follows the system (prefers-color-scheme) until the viewer picks Light or Dark in
// the toolbar; the pick is kept per browser, and a blocked store means System. The preview's
// paper surface follows html[data-theme], as the standalone pages' theme script sets it.

export const THEME_KEY = 'portable-doc:playground-theme';
export const THEME_CHOICES = ['system', 'light', 'dark'];

export const THEMES = {
  light: {
    page: '#f6faf9', field: '#ffffff', ink: '#18302a', muted: '#536b65', line: '#bcd0cb', chip: '#eef4f2', link: '#08735d',
    ok: '#0f6b4f', 'ok-bg': '#e3f5ee', bad: '#a3261b', 'bad-bg': '#fdecea', warn: '#8a5300', backdrop: '#00000066',
  },
  dark: {
    page: '#101715', field: '#17211f', ink: '#e7f2ef', muted: '#a8bdb7', line: '#38534c', chip: '#1f2c29', link: '#74d4bd',
    ok: '#7fe0bd', 'ok-bg': '#11302a', bad: '#ffb4a8', 'bad-bg': '#3a1714', warn: '#f5c46b', backdrop: '#000000a6',
  },
};

// Each text colour the playground CSS sets over each background it sits on.
export const PAIRS = [
  ['ink', 'page'], ['ink', 'field'], ['ink', 'chip'], ['muted', 'page'], ['muted', 'field'], ['muted', 'chip'], ['muted', 'bad-bg'],
  ['link', 'page'], ['ok', 'ok-bg'], ['bad', 'bad-bg'], ['bad', 'page'], ['bad', 'field'], ['bad', 'chip'], ['warn', 'page'], ['warn', 'field'],
];

const props = (set) => Object.entries(set).map(([name, value]) => `--pg-${name}: ${value};`).join(' ');

export const THEME_CSS = `
  :root { ${props(THEMES.light)} }
  @media (prefers-color-scheme: dark) { :root:not([data-pg-theme="light"]) { ${props(THEMES.dark)} } }
  :root[data-pg-theme="dark"] { ${props(THEMES.dark)} }
  html:root { background: var(--pg-page); color: var(--pg-ink); color-scheme: light dark; }
  html:root[data-pg-theme="light"] { color-scheme: light; } html:root[data-pg-theme="dark"] { color-scheme: dark; }
  html:root body a:not(.pg-render a, [class]) { color: var(--pg-link); }
`;

/** The viewer's kept choice: system, light or dark; System when nothing is kept or the store refuses. */
export function storedTheme(storage) {
  try {
    const choice = storage?.getItem(THEME_KEY);
    return THEME_CHOICES.includes(choice) ? choice : 'system';
  } catch {
    return 'system';
  }
}

/** Keeps a Light or Dark pick for the next visit; System forgets it. */
export function storeTheme(storage, choice) {
  try {
    if (choice === 'light' || choice === 'dark') storage?.setItem(THEME_KEY, choice);
    else storage?.removeItem(THEME_KEY);
  } catch {
    // A full or blocked store keeps nothing; the next visit follows the system.
  }
}

/** The theme shown: the pick, or the system's when the pick is System. */
export function themeOf(choice, systemDark) {
  return choice === 'light' || choice === 'dark' ? choice : systemDark ? 'dark' : 'light';
}

/** Marks the page root: data-pg-theme for the playground's own colours, data-theme for the preview. */
export function applyTheme(root, choice, systemDark) {
  if (choice === 'light' || choice === 'dark') root.dataset.pgTheme = choice;
  else delete root.dataset.pgTheme;
  root.dataset.theme = themeOf(choice, systemDark);
}
