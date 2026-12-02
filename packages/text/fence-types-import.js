// SPDX-License-Identifier: Apache-2.0
// Two fences with a block of their own, read by fromMarkdown and written back by toMarkdown:
//   ```diff or ```patch                       a diff block: its file from a +++ b/ (or --- a/)
//                                             header or the fence's title="x", its lang from the
//                                             file's extension
//   ```console or ```shell-session, or a       a terminal block: one code block per command, the
//   ```sh/bash/zsh fence that opens on "$ "    prompt line and the output under it; title="x" its title

import { isMap, str } from './util.js';

export const DIFF_LANGS = new Set(['diff', 'patch']);
/** Fences that are a terminal whatever they hold, and those that are one only when they open on a $ prompt. */
const SESSION_LANGS = new Set(['console', 'shell-session']);
const SHELL_LANGS = new Set(['sh', 'bash', 'zsh']);

const BY_EXTENSION = {
  c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', hpp: 'cpp', cs: 'csharp', css: 'css', ex: 'elixir', exs: 'elixir',
  go: 'go', html: 'html', java: 'java', js: 'javascript', mjs: 'javascript', cjs: 'javascript', json: 'json',
  kt: 'kotlin', md: 'markdown', php: 'php', py: 'python', rb: 'ruby', rs: 'rust', sh: 'bash', sql: 'sql',
  swift: 'swift', ts: 'typescript', tsx: 'typescript', yaml: 'yaml', yml: 'yaml',
};

/** The language a file's extension names, or '' when it names none this list knows. */
export function langOfFile(file) {
  const ext = /\.([A-Za-z0-9]+)$/.exec(str(file))?.[1].toLowerCase();
  return ext !== undefined && Object.hasOwn(BY_EXTENSION, ext) ? BY_EXTENSION[ext] : '';
}

/** The file a diff's headers name: +++ b/<path>, else --- a/<path> (a new or deleted file), else ''. */
export function headerFile(source) {
  const of = (re) => re.exec(str(source))?.[1].trim() ?? '';
  return of(/^\+\+\+ b\/([^\t\n]+)/m) || of(/^--- a\/([^\t\n]+)/m);
}

/** A ```diff or ```patch fence's source as a diff block, or null when it is blank. */
export function diffBlock(source, title) {
  if (source.trim() === '') return null;
  const file = title || headerFile(source);
  const lang = langOfFile(file);
  return { type: 'diff', diff: source, ...(file && { file }), ...(lang && { lang }) };
}

const DOLLAR = /^\$ /;
const ANGLE = /^> /;

/** Whether a fence of `lang` holding `source` is a terminal: a session fence, or a shell one opening on "$ ". */
export function isSession(source, lang) {
  if (source.trim() === '') return false;
  if (SESSION_LANGS.has(lang)) return true;
  return SHELL_LANGS.has(lang) && DOLLAR.test(source.split('\n').find((l) => l.trim() !== '') ?? '');
}

/**
 * A session fence's source as a terminal block, or null when the fence is not one (isSession):
 * a code block of `lang` per command, each its "$ " line (or "> " when no line has "$ ") and the
 * lines up to the next; lines before the first prompt go with the first.
 */
export function terminalBlock(source, lang, title) {
  if (!isSession(source, lang)) return null;
  const lines = source.split('\n');
  const prompt = lines.some((l) => DOLLAR.test(l)) ? DOLLAR : ANGLE;
  const chunks = [];
  for (const line of lines) {
    if (chunks.length && !(prompt.test(line) && chunks.at(-1).some((l) => prompt.test(l)))) chunks.at(-1).push(line);
    else chunks.push([line]);
  }
  const children = chunks.map((c) => ({ type: 'code', value: c.join('\n'), lang }));
  return { type: 'terminal', ...(title && { title }), children };
}

/** A title a fence can hold as title="…": one line, no double quote, no backtick (a ``` fence's info has none). */
const titleable = (t) => !/["`\r\n]/.test(t);

/** `fenced` (a fence util.fence wrote) with title="…" after its info word. */
export const withTitle = (fenced, title) => (title ? fenced.replace(/^(`+\S*)/, (head) => `${head} title="${title}"`) : fenced);

/**
 * The title a diff's fence needs, '' for none, or null when the block cannot be written as its
 * fence: its file cannot sit in title="…", or its lang is not the one its file's extension names.
 */
export function diffTitle(b) {
  const file = str(b.file).trim();
  const header = headerFile(b.diff);
  const title = file !== header ? file : '';
  if (file === '' && header !== '') return null;
  if (!titleable(title) || str(b.lang).trim() !== langOfFile(file)) return null;
  return title;
}

/**
 * A terminal as the one fence fromMarkdown reads back as it: { lang, source }, or null when it is
 * not a run of code blocks of one session language, or has a footer, is live, or its title cannot
 * sit in title="…".
 */
export function sessionOf(b, children) {
  if (!children.length || (b.live !== undefined && b.live !== false) || str(b.footer).trim() !== '' || !titleable(str(b.title))) return null;
  // A child's lang is read only once it is a code block: a paragraph has none.
  const lang = isMap(children[0]) && children[0].type === 'code' ? children[0].lang : undefined;
  const plain = (c) => isMap(c) && c.type === 'code' && c.lang === lang && typeof c.value === 'string' && Object.keys(c).every((k) => k === 'type' || k === 'value' || k === 'lang');
  if (typeof lang !== 'string' || !children.every(plain)) return null;
  const source = children.map((c) => c.value).join('\n');
  return isSession(source, lang) ? { lang, source } : null;
}
