// SPDX-License-Identifier: Apache-2.0
// The fences import reads as diff and terminal blocks, and the writers write them back as:
// a ```diff or ```patch fence is a diff block, its file from a title="…" or its +++ b/ (else
// --- a/) header line, its language from that file's extension; a ```console or
// ```shell-session fence, or a sh, bash, zsh or shell fence, whose first line is a prompt is a
// terminal block, one code block per command and its output, in the fence's language.

import { fence, isMap, str } from './util.js';

const DIFFS = new Set(['diff', 'patch']);
const SESSIONS = new Set(['console', 'shell-session']);
const SCRIPTS = new Set(['sh', 'bash', 'zsh', 'shell']);

// The language a diff's file is in, by its extension, in the names the goldens use.
const EXT_LANG = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx', ts: 'typescript', tsx: 'tsx',
  ex: 'elixir', exs: 'elixir', heex: 'heex', erl: 'erlang', py: 'python', rb: 'ruby', go: 'go',
  rs: 'rust', java: 'java', kt: 'kotlin', swift: 'swift', c: 'c', h: 'c', cpp: 'cpp', cs: 'csharp',
  php: 'php', css: 'css', scss: 'scss', html: 'html', json: 'json', yml: 'yaml', yaml: 'yaml',
  toml: 'toml', md: 'markdown', sql: 'sql', sh: 'bash', zsh: 'zsh', lua: 'lua', dart: 'dart',
};

/** Whether a fence's language is a diff's. */
export const isDiffLang = (lang) => DIFFS.has(str(lang).toLowerCase());

/** A file's language by its extension, or ''. */
export function fileLang(file) {
  const ext = /\.([^./]+)$/.exec(str(file))?.[1].toLowerCase();
  return ext && Object.hasOwn(EXT_LANG, ext) ? EXT_LANG[ext] : '';
}

/** The file a diff's +++ b/ header names, else its --- a/ one (not /dev/null), or ''. */
export function diffFile(source) {
  const named = (mark) => {
    const m = new RegExp(`^\\${mark[0]}{3} (.+)$`, 'm').exec(source);
    const path = m?.[1].split('\t')[0].trim() ?? '';
    return path === '/dev/null' ? '' : path.replace(new RegExp(`^${mark[1]}/`), '');
  };
  return named('+b') || named('-a');
}

/** A diff fence's block: { type: 'diff', diff, file?, lang? }, its file the title when one is given. */
export function diffBlock(source, title) {
  const file = title || diffFile(source);
  const lang = fileLang(file);
  return { type: 'diff', diff: source, ...(file ? { file } : {}), ...(lang ? { lang } : {}) };
}

// The prompt a command starts with: `$ ` in a script language, `$ ` or `> ` in a session.
const promptOf = (lang) => (SESSIONS.has(str(lang).toLowerCase()) ? /^[$>] / : SCRIPTS.has(str(lang).toLowerCase()) ? /^\$ / : null);

/** A shell fence's commands, each with its output, or null when its first line is no prompt. */
export function commands(source, lang) {
  const prompt = promptOf(lang);
  if (!prompt || !prompt.test(source)) return null;
  const out = [];
  for (const line of source.split('\n')) {
    if (prompt.test(line)) out.push([line]);
    else out.at(-1).push(line);
  }
  return out.map((lines) => lines.join('\n'));
}

/** A shell fence's terminal block, or null: one code block per command, the title kept. */
export function terminalBlock(source, lang, title) {
  const list = commands(source, lang);
  if (!list) return null;
  return { type: 'terminal', ...(title ? { title } : {}), children: list.map((value) => ({ type: 'code', value, lang })) };
}

// A title as a fence's title="…" holds it, as import reads it back: one line, no quote or backtick, trimmed.
const titleOk = (t) => !/["`\r\n]/.test(t) && t === t.trim();
const titled = (fenced, title) => (title ? fenced.replace(/^`+[^\n]*/, (open) => `${open} title="${title}"`) : fenced);

/** A diff block as its fence, or null when the fence would not hold its file and language. */
export function diffFence(b) {
  const source = str(b.diff);
  const file = str(b.file);
  if (source.trim() === '' || !titleOk(file) || str(b.lang) !== fileLang(file)) return null;
  return titled(fence(source, 'diff'), file === diffFile(source) ? '' : file);
}

/**
 * A terminal block as one shell fence, or null: when it has no footer and is not live, and its
 * children are code blocks of one shell language, each one command (a prompt on its first line
 * only) and its output, holding nothing else.
 */
export function terminalFence(b, children) {
  if (str(b.footer) !== '' || (b.live !== undefined && b.live !== false) || !children.length) return null;
  const title = str(b.title);
  const lang = isMap(children[0]) ? str(children[0].lang) : '';
  if (!titleOk(title) || !promptOf(lang)) return null;
  const one = (c) => isMap(c) && c.type === 'code' && c.lang === lang && Object.keys(c).every((k) => k === 'type' || k === 'value' || k === 'lang') && commands(str(c.value), lang)?.length === 1;
  if (!children.every(one)) return null;
  return titled(fence(children.map((c) => c.value).join('\n'), lang), title);
}
