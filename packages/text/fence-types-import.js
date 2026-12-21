// SPDX-License-Identifier: Apache-2.0
// Two fences with a block of their own: a ```diff or ```patch fence is a diff block, and a
// ```console or ```shell-session fence, or a sh, bash or zsh one that opens on a `$ ` prompt,
// is a terminal block of one code block per command and its output. The Markdown writer writes
// both back as these fences (blocks-layout.js).

const DIFF = new Set(['diff', 'patch']);
const SESSION = new Set(['console', 'shell-session']);
const SHELL = new Set(['sh', 'bash', 'zsh', 'shell']);

/** A file's language by its extension, as a code fence names it. */
const LANGS = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx', ts: 'typescript', tsx: 'tsx',
  py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', swift: 'swift',
  c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', hpp: 'cpp', cs: 'csharp', php: 'php', ex: 'elixir', exs: 'elixir',
  erl: 'erlang', hs: 'haskell', scala: 'scala', lua: 'lua', sh: 'bash', bash: 'bash', zsh: 'zsh',
  css: 'css', scss: 'scss', html: 'html', xml: 'xml', json: 'json', yml: 'yaml', yaml: 'yaml',
  toml: 'toml', md: 'markdown', sql: 'sql', vue: 'vue', svelte: 'svelte', dart: 'dart',
};

/** The language of a file name by its extension, '' when none is known. */
export function langOfFile(file) {
  const ext = /\.([A-Za-z0-9]+)$/.exec(file)?.[1].toLowerCase();
  return (ext && Object.hasOwn(LANGS, ext) && LANGS[ext]) || '';
}

/** The file a diff names in its `+++ b/x` header, else its `--- a/x` one; '' when none (or /dev/null). */
export function fileOfDiff(source) {
  const named = (mark) => {
    const line = source.split('\n').find((l) => l.startsWith(`${mark} `));
    const path = line === undefined ? '' : line.slice(4).split('\t')[0].trim();
    return path === '/dev/null' ? '' : path.replace(/^[ab]\//, '');
  };
  return named('+++') || named('---');
}

/** A diff block of a fence's source: its file the fence's title, else its header's, its language the file's. */
function diffBlock(source, title) {
  const file = title ?? fileOfDiff(source);
  const lang = langOfFile(file);
  return { type: 'diff', diff: source, ...(file ? { file } : {}), ...(lang ? { lang } : {}) };
}

/** The prompt a line opens with, `$` or `>`, or '' when it is output. */
const promptOf = (line) => (/^\$( |$)/.test(line) ? '$' : /^>( |$)/.test(line) ? '>' : '');

/**
 * A session's lines split into commands, each with the output under it: a new one at each
 * line opening with the first command's prompt (so a `> ` continuation after `$ ` stays in its
 * command). Output before the first command is a part of its own. null when no line is a command.
 */
export function sessionParts(source) {
  const lines = source.split('\n');
  const prompt = lines.map(promptOf).find(Boolean);
  if (!prompt) return null;
  const parts = [];
  for (const line of lines) {
    if (promptOf(line) === prompt || !parts.length) parts.push([line]);
    else parts[parts.length - 1].push(line);
  }
  return parts.map((p) => trimNewlines(p.join('\n'))).filter((p) => p.trim() !== '');
}

/** A text without its trailing newlines, in one pass from its end (a /\n+$/ retries at every newline of a run). */
function trimNewlines(text) {
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 10) end--;
  return text.slice(0, end);
}

/** A terminal block of a session: one console code block per command, the fence's title its title. */
function terminalBlock(source, title) {
  const parts = sessionParts(source);
  if (!parts?.length) return null;
  const children = parts.map((value) => ({ type: 'code', value, lang: 'console' }));
  return { type: 'terminal', ...(title !== undefined ? { title } : {}), children };
}

/**
 * The block a fence of `lang` reads as when it has one of its own, else null (a code block).
 * `title` is its title="…" attribute, or undefined; `nest` whether a block may hold blocks there.
 */
export function fenceTypeBlock(source, lang, title, nest) {
  const l = lang.toLowerCase();
  if (DIFF.has(l)) return source.trim() === '' ? null : diffBlock(source, title);
  if (!nest) return null;
  if (SESSION.has(l)) return terminalBlock(source, title);
  if (SHELL.has(l)) {
    const first = source.split('\n').find((line) => line.trim() !== '');
    return first !== undefined && /^\$ /.test(first) ? terminalBlock(source, title) : null;
  }
  return null;
}
