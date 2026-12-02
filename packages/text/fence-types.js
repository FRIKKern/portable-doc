// SPDX-License-Identifier: Apache-2.0
// The diff and terminal blocks' Markdown spelling, both ways: a ```diff or ```patch
// fence is a diff block, a ```console fence (or a sh fence led by a $ prompt) a
// terminal block of its commands, and the Markdown writers write each back as
// the fence that reads back the same.

import { asList, fence, isMap, str } from './util.js';
import { fieldOf } from './read-aliases.js';

const DIFF_LANGS = new Set(['diff', 'patch']);
// Fences that are a terminal however they start, and shell fences that are one when a $ prompt leads.
const SESSION_LANGS = new Set(['console', 'shell-session']);
const SHELL_LANGS = new Set(['sh', 'bash', 'zsh']);
const PROMPT = /^[$>] /;

// A file's language by its extension, for a diff's `lang`.
const EXT_LANG = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
  ex: 'elixir', exs: 'elixir', heex: 'elixir', erl: 'erlang', py: 'python', rb: 'ruby', go: 'go', rs: 'rust',
  java: 'java', kt: 'kotlin', swift: 'swift', c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', hpp: 'cpp', cs: 'csharp',
  php: 'php', css: 'css', scss: 'scss', html: 'html', json: 'json', md: 'markdown', yml: 'yaml', yaml: 'yaml',
  toml: 'toml', sql: 'sql', sh: 'bash', bash: 'bash', zsh: 'bash', lua: 'lua', dart: 'dart', vue: 'vue', svelte: 'svelte',
};

/** A fence's title="…" attribute, or null. */
const titleOf = (info) => /(?:^|\s)title="([^"]*)"/.exec(str(info))?.[1] ?? null;
// A title the fence's info string can hold: one line, no quote, no backtick.
const writable = (title) => title.trim() !== '' && !/["`\r\n]/.test(title);
/** A fence of `source` whose info string is `lang`, and title="…" when there is one. */
const titled = (source, lang, title) => {
  const f = fence(source, lang);
  return title ? f.replace(/^(`+[^\n]*)/, `$1 title="${title}"`) : f;
};

/** The file a diff's ---/+++ header lines name, a/ and b/ dropped: the new file's, else the old one's. */
function headerFile(source) {
  const name = (mark) => {
    const line = source.split('\n').find((l) => l.startsWith(`${mark} `));
    const path = line?.slice(4).split('\t')[0].trim() ?? '';
    return path === '' || path === '/dev/null' ? '' : path.replace(/^[ab]\//, '');
  };
  return name('+++') || name('---');
}

const langOfFile = (file) => {
  const ext = /\.([^./]+)$/.exec(file)?.[1].toLowerCase();
  return (ext && EXT_LANG[ext]) || '';
};

/** A command's lines and its output's, each led by a prompt; lines before the first prompt are one part of their own. */
function commands(source) {
  const parts = [];
  for (const line of source.split('\n')) {
    if (PROMPT.test(line) || !parts.length) parts.push([line]);
    else parts.at(-1).push(line);
  }
  return parts.map((p) => p.join('\n'));
}

const isTerminalFence = (lang, source) =>
  SESSION_LANGS.has(lang) || (SHELL_LANGS.has(lang) && /^\$ /.test(source.split('\n').find((l) => l.trim() !== '') ?? ''));

/**
 * The block a fenced `source` with language `lang` and info string `info` is, when it is a diff
 * or a terminal; null otherwise. `nest` says a terminal's code blocks fit one level down.
 */
export function fenceType(lang, source, info, nest) {
  if (source.trim() === '') return null;
  const title = titleOf(info);
  if (DIFF_LANGS.has(lang)) {
    const file = title || headerFile(source);
    const fileLang = langOfFile(file);
    return { type: 'diff', diff: source, ...(file && { file }), ...(fileLang && { lang: fileLang }) };
  }
  if (!nest || !isTerminalFence(lang, source)) return null;
  const children = commands(source).map((value) => ({ type: 'code', value, lang }));
  return { type: 'terminal', ...(title !== null && { title }), children };
}

/**
 * A diff block as the ```diff fence import reads back as it, its file a title when its headers
 * name another; null when it has no diff or holds what the fence cannot (a language its file's
 * extension does not give, an id).
 */
export function diffFence(b) {
  const source = str(b.diff);
  if (source.trim() === '' || b.id != null) return null;
  const file = str(b.file).trim();
  const named = headerFile(source);
  if (file !== str(b.file) || str(b.lang) !== langOfFile(file) || (file === '' && named !== '')) return null;
  if (file !== named && !writable(file)) return null;
  return titled(source, 'diff', file !== named ? file : '');
}

/**
 * A terminal block as the fence import reads back as it, or null when it holds more than its
 * commands: a footer, a live mark, a block that is not one command's code in the same shell.
 */
export function terminalFence(b) {
  if (str(b.footer).trim() !== '' || (b.live != null && b.live !== false) || b.id != null) return null;
  const title = b.title == null ? '' : str(b.title);
  if (title !== '' && !writable(title)) return null;
  const kids = asList(fieldOf(b, 'children'));
  if (!kids.length || !kids.every((k) => isMap(k) && k.type === 'code' && Object.keys(k).every((key) => ['type', 'value', 'lang'].includes(key)))) return null;
  const lang = str(kids[0].lang);
  const values = kids.map((k) => str(k.value));
  const source = values.join('\n');
  if (!kids.every((k) => k.lang === lang) || /\n$/.test(source)) return null;
  const back = fenceType(lang, source, '', true);
  if (!back || back.children.length !== values.length || back.children.some((c, i) => c.value !== values[i])) return null;
  return titled(source, lang, title);
}
