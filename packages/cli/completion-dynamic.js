// SPDX-License-Identifier: Apache-2.0
// `portable-doc __complete <words...>`: the hidden command the bash, zsh and fish completion scripts call for
// what a script cannot hold: doc paths under the current folder (less portable-doc.json's exclude), a doc's
// #anchors, rule and check ids and format ids. It reads no file outside the current folder; it lists paths
// without parsing a doc, and parses only the one doc named before a #. Each table loads only when asked.

import fs from 'node:fs';
import path from 'node:path';

/** The commands whose arguments are docs and #anchors. */
export const DOC_COMMANDS = ['section', 'get', 'links', 'anchors', 'move-section'];

/** The most anchors offered for one doc. */
export const MAX_ANCHORS = 500;

// The largest doc parsed for its anchors, as rename reads.
const MAX_DOC_BYTES = 32 * 1024 * 1024;

const rules = async () => (await import('./lint-core.js')).RULES;
const checkNames = async () => (await import('./commands/check.js')).CHECK_NAMES;

/** "command --flag": the words it takes, each table loaded on first use. */
export const FLAG_WORDS = {
  'lint --ignore': rules,
  'lint --only': rules,
  'check --ignore': rules,
  'check --rule': async () => (await import('./check-rules.js')).CLI_RULE_NAMES,
  'check --only': checkNames,
  'check --skip': checkNames,
  'render --format': async () => (await import('./formats.js')).formatNames(),
  'import --from': async () => (await import('./import-formats.js')).INPUT_FORMATS.map((row) => row.id),
};

// Their flags take a comma-separated list: the word after the last comma completes.
const LISTS = ['lint', 'check'];

// Only plain words go to a shell, so none can break its quoting or splitting.
const plain = (word) => /^[\p{L}\p{N}_./#:@+-]+$/u.test(word);

const startingWith = (words, cur) => [...new Set(words)].filter((w) => w.startsWith(cur) && plain(w));

const readdir = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

/** The doc paths, /-separated from `root`, that start `prefix`: .json files, not in a dot folder, node_modules or an excluded one. */
export async function docPaths(prefix, root = process.cwd()) {
  const dot = prefix.startsWith('./') ? './' : '';
  const want = prefix.slice(dot.length);
  if (path.isAbsolute(want) || want === '..' || want.startsWith('../')) return [];
  const excluded = await excluderOf(root);
  const out = [];
  const walk = (rel) => {
    for (const e of readdir(path.join(root, rel))) {
      const at = rel ? `${rel}/${e.name}` : e.name;
      if (e.name.startsWith('.') || e.name === 'node_modules' || excluded(at)) continue;
      // A symlink is neither, so the walk never leaves the folder.
      if (e.isDirectory() && (at.startsWith(want) || want.startsWith(`${at}/`))) walk(at);
      else if (e.isFile() && e.name.endsWith('.json') && e.name !== 'portable-doc.json' && at.startsWith(want)) out.push(`${dot}${at}`);
    }
  };
  walk('');
  return out.filter(plain).sort();
}

// Whether a path from `root` is left out by the exclude globs of root's own portable-doc.json (no file above it is read).
async function excluderOf(root) {
  let exclude = [];
  try {
    exclude = [JSON.parse(fs.readFileSync(path.join(root, 'portable-doc.json'), 'utf8')).exclude ?? []].flat();
  } catch {}
  const globs = exclude.filter((g) => typeof g === 'string').map((g) => g.replace(/^\.\//, '').replace(/\/+$/, ''));
  if (globs.length === 0) return () => false;
  const { globRegex } = await import('./config.js');
  const res = globs.map(globRegex);
  return (at) => res.some((re) => re.test(at));
}

/** `file`'s top-level heading anchors that start `want`, at most MAX_ANCHORS; none for a file outside `root`. */
export async function docAnchors(file, want, root = process.cwd()) {
  let blocks;
  try {
    const real = fs.realpathSync(path.resolve(root, file));
    const rel = path.relative(fs.realpathSync(root), real);
    if (rel === '' || rel.split(path.sep)[0] === '..' || path.isAbsolute(rel) || fs.statSync(real).size > MAX_DOC_BYTES) return [];
    const doc = JSON.parse(fs.readFileSync(real, 'utf8'));
    blocks = Array.isArray(doc) ? doc : doc?.blocks;
  } catch {
    return [];
  }
  if (!Array.isArray(blocks)) return [];
  const { heads } = await import('./move-section-core.js');
  return startingWith(heads(blocks).map((h) => h.anchor), want).slice(0, MAX_ANCHORS);
}

/** What completes the last of `words` (the command, its arguments, the word being typed), from `root`. */
export async function completions(words, root = process.cwd()) {
  const [command, ...rest] = words;
  if (command === undefined || rest.length === 0) return [];
  const [prev, cur] = [rest.at(-2), rest.at(-1)];
  const table = FLAG_WORDS[`${command} ${prev}`];
  if (table) {
    const comma = LISTS.includes(command) ? cur.lastIndexOf(',') + 1 : 0;
    return startingWith(await table(), cur.slice(comma)).map((w) => `${cur.slice(0, comma)}${w}`);
  }
  if (!DOC_COMMANDS.includes(command) || cur.startsWith('-')) return [];
  const hash = cur.indexOf('#');
  // "guide.json#in", or "#in" after the doc (section guide.json #in).
  if (hash > 0) return (await docAnchors(cur.slice(0, hash), cur.slice(hash + 1), root)).map((a) => `${cur.slice(0, hash)}#${a}`);
  if (hash === 0) return prev?.endsWith('.json') ? (await docAnchors(prev, cur.slice(1), root)).map((a) => `#${a}`) : [];
  return docPaths(cur, root);
}

/** Run `__complete`: one word a line on stdout, nothing at all when nothing completes. Always exits 0. */
export async function complete(words, io) {
  const out = await completions(words).catch(() => []);
  if (out.length) io.stdout(`${out.join('\n')}\n`);
  return 0;
}
