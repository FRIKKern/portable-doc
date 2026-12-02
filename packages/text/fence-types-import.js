// SPDX-License-Identifier: Apache-2.0
// Fences with an obvious block of their own: a ```diff or ```patch fence is a diff block, a
// ```console or ```shell-session fence (or a sh, bash or zsh one led by a $ prompt) a terminal
// block of its commands. fromMarkdown reads them; the Markdown writer writes them back so.

import { fence } from './util.js';

/** A file's language by its extension, as the code highlighter names it; else the extension. */
const LANGS = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
  ex: 'elixir', exs: 'elixir', heex: 'elixir', erl: 'erlang', sh: 'bash', zsh: 'bash', py: 'python', rb: 'ruby',
  rs: 'rust', md: 'markdown', yml: 'yaml', html: 'xml', svg: 'xml', cc: 'cpp', hpp: 'cpp', h: 'c', toml: 'ini',
};
/** A diff's file's language: by its extension, '' when it has none. */
export function langOfFile(file) {
  const ext = /\.([A-Za-z0-9+]+)$/.exec(file.slice(file.lastIndexOf('/') + 1))?.[1].toLowerCase();
  return ext ? (LANGS[ext] ?? ext) : '';
}

/** The file a diff's +++ b/ (else --- a/) header line names, '' when none does. */
export function fileOfDiff(source) {
  const lines = source.split('\n');
  for (const head of [/^\+\+\+ (?:b\/)?(.+)$/, /^--- (?:a\/)?(.+)$/]) {
    for (const line of lines) {
      const file = head.exec(line)?.[1].split('\t')[0].trim();
      if (file && file !== '/dev/null') return file;
    }
  }
  return '';
}

export const DIFF_LANGS = new Set(['diff', 'patch']);
export const SESSION_LANGS = new Set(['console', 'shell-session']);
export const SHELL_LANGS = new Set(['sh', 'bash', 'zsh']);

/** A diff fence as a diff block: its file the title, else the header's; its language the file's. */
export function diffBlock(source, title) {
  const file = title || fileOfDiff(source);
  const lang = langOfFile(file);
  return { type: 'diff', diff: source, ...(file && { file }), ...(lang && { lang }) };
}

const promptOf = (line) => (/^[$>] /.test(line) ? line[0] : '');
const firstLine = (source) => source.split('\n').find((l) => l.trim() !== '') ?? '';

/**
 * A shell session fence as a terminal block, or null when it is not one: a console or
 * shell-session fence, or a sh, bash or zsh fence whose first line is a $ prompt. Each command
 * (a line led by the first line's prompt, $ or >) and its output is one code block of the
 * fence's language; the code blocks, joined by line ends, are the fence's source.
 */
export function terminalBlock(source, lang, title) {
  if (source.trim() === '') return null;
  const prompt = promptOf(firstLine(source));
  if (!SESSION_LANGS.has(lang) && !(SHELL_LANGS.has(lang) && prompt === '$')) return null;
  const runs = [];
  for (const line of source.split('\n')) {
    if (!runs.length || (prompt && line.startsWith(`${prompt} `))) runs.push([line]);
    else runs.at(-1).push(line);
  }
  const children = runs.map((r) => ({ type: 'code', value: r.join('\n'), lang }));
  return { type: 'terminal', ...(title && { title }), children };
}

/** A fence with a title="…" in its info string; null when the title cannot sit there. */
export function titledFence(source, lang, title) {
  if (/["`\r\n]/.test(title) || title !== title.trim()) return null;
  const out = fence(source, lang);
  if (!title) return out;
  const end = out.indexOf('\n');
  return `${out.slice(0, end)} title="${title}"${out.slice(end)}`;
}
