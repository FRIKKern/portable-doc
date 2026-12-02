// SPDX-License-Identifier: Apache-2.0
// Two blocks with a Markdown fence of their own. A ```diff or ```patch fence is a diff block: its
// file from a title="…" or the --- a/ or +++ b/ header, its language from that file's extension.
// A ```console or ```shell-session fence, or a ```sh, ```bash or ```zsh one, whose first line is a
// $ or > prompt is a terminal block: one code block per command, each with the output under it.
// fromMarkdown reads them (from-markdown.js); toMarkdown writes them back (blocks-layout.js).

import { str } from './util.js';

export const DIFF_LANGS = new Set(['diff', 'patch']);
const SESSION_LANGS = new Set(['console', 'shell-session', 'sh', 'bash', 'zsh']);

// A file's extension to the language the diff golden names (lib/render/compose.ex is elixir).
const EXT = {
  ex: 'elixir', exs: 'elixir', js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx', ts: 'typescript', tsx: 'tsx',
  py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', swift: 'swift', c: 'c', h: 'c', cpp: 'cpp',
  cs: 'csharp', php: 'php', sh: 'bash', css: 'css', scss: 'scss', html: 'html', json: 'json', md: 'markdown', yml: 'yaml',
  yaml: 'yaml', toml: 'toml', sql: 'sql', xml: 'xml', lua: 'lua', erl: 'erlang', hs: 'haskell', scala: 'scala', dart: 'dart',
};

/** The language a file's extension names, '' when none is known. */
export const langOfFile = (file) => EXT[/\.([^./]+)$/.exec(file)?.[1].toLowerCase()] ?? '';

/** The file a diff's headers name, before its first @@ hunk: the +++ one, else the --- one, a/ or b/ left off; '' when none. */
export function diffFile(source) {
  const names = {};
  for (const line of source.split('\n')) {
    if (line.startsWith('@@')) break;
    const m = /^(\+\+\+|---) (.+)$/.exec(line);
    const path = m?.[2].split('\t')[0].trim();
    if (path && path !== '/dev/null') names[m[1]] ??= path.replace(/^[ab]\//, '');
  }
  return names['+++'] ?? names['---'] ?? '';
}

/** A diff fence's block: its file the fence's title, else its headers', and that file's language. */
export function diffBlock(source, title) {
  const file = title || diffFile(source);
  const lang = langOfFile(file);
  return { type: 'diff', diff: source, ...(file && { file }), ...(lang && { lang }) };
}

/**
 * A shell session's commands, each with the output under it: a chunk from each prompt line to
 * the next, the prompt the first line's ($ or >). null when the first line is no prompt. The
 * chunks joined by line ends are the source again.
 */
export function sessionChunks(source) {
  const lines = source.split('\n');
  const mark = /^([$>])(?: |$)/.exec(lines[0])?.[1];
  if (!mark) return null;
  const chunks = [];
  for (const line of lines) {
    if (line === mark || line.startsWith(`${mark} `)) chunks.push([line]);
    else chunks.at(-1).push(line);
  }
  return chunks.map((c) => c.join('\n'));
}

/** A shell fence's terminal block, or null when its language or first line is not a session's. */
export function terminalBlock(source, lang, title) {
  const chunks = SESSION_LANGS.has(lang) ? sessionChunks(source) : null;
  if (!chunks) return null;
  return { type: 'terminal', ...(title && { title }), children: chunks.map((value) => ({ type: 'code', value, lang })) };
}

/** A fence's info string with a title="…": '' for the title when it is blank or holds a quote or line end. */
export const fenceInfo = (lang, title) => (/^[^"\r\n]*\S[^"\r\n]*$/.test(str(title)) ? `${lang} title="${str(title).trim()}"` : lang);

/**
 * A terminal's children as one session fence's body and language, when they read back as those
 * children: each a code block of the same session language, split where import splits it. Else null.
 */
export function sessionOf(children) {
  if (!children.length || !children.every((c) => c?.type === 'code' && typeof c.value === 'string' && Object.keys(c).every((k) => k === 'type' || k === 'value' || k === 'lang'))) return null;
  const lang = str(children[0].lang);
  if (!SESSION_LANGS.has(lang) || children.some((c) => c.lang !== lang)) return null;
  const body = children.map((c) => c.value).join('\n');
  const chunks = sessionChunks(body);
  return chunks && chunks.length === children.length && chunks.every((c, i) => c === children[i].value) ? { body, lang } : null;
}
