// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff`: two docs compared block by block, as one line per block,
// as a Markdown list, as JSON, or as a line diff of their plain text (../diff-text.js).
// The block comparison itself is in ../diff-core.js. A note, page or notebook is imported first, as import reads it.

import { toPlainText } from '@portable-doc/text';
import { MAX_VALUE_DEPTH, walkDepth } from '@portable-doc/validate';
import { isFolder } from '../check.js';
import { asDoc, diffDocs, withoutIds } from '../diff-core.js';
import { countsLine, diffFolders, readme as foldersReadme } from '../diff-folders.js';
import { docSection, page, writePage } from '../diff-html.js';
import { outlineRows, printOutline } from '../diff-outline.js';
import { atRev, readme as revReadme } from '../diff-rev.js';
import { atApproval } from '../diff-since-approval.js';
import { checkAsBlock, runAsBlock } from '../diff-as-block.js';
import { MAX_LINES, lineDiff, linesOf, unified } from '../diff-text.js';
import { isNotebook } from '../notebook-import.js';
import { importText, importsText, noticeLine } from './import.js';
import { jsonFailureText, jsonSafe, parseJson } from '../json.js';
import { UsageError, colorOn, jsonText, paint as sgr, parseArgs, readUtf8, readWords, sameFile } from '../shared.js';
import { clip, shown } from '../words.js';

export const order = 4;
export const synopsis = '<a> <b>';
export const summary = 'compare two docs block by block';
export const usage = `Usage: portable-doc diff <a> <b> [--json | --markdown | --stat | --text | --html [-o out]] [--outline] [--ignore-ids] [--outputs] [--verbose] [--color auto|always|never]
       portable-doc diff <file> --rev <ref> [--json | --markdown | --stat | --text | --html [-o out]] [--ignore-ids] [--outputs] [--verbose]
       portable-doc diff <file> --since-approval [--json | --markdown | --stat | --text | --html [-o out]] [--ignore-ids] [--verbose]
       portable-doc diff <old-folder> <new-folder> [--json | --markdown | --stat | --html [-o out]] [--outline] [--ignore-ids] [--outputs] [--verbose]
       portable-doc diff --as-block <old> <new> [--language <lang>] [--into <doc> --after <block-id>]
       portable-doc diff --git <path> <old-file> <old-hex> <old-mode> <new-file> <new-hex> <new-mode>

Compares two docs block by block. A .json file (or stdin) is a doc; a Markdown note (.md, .markdown, .mdx),
an HTML page (.html, .htm), a notebook (.ipynb), or an .org, .tex, .csv, .tsv, .adoc or .rst file is first
imported as import reads it, so a re-wrapped paragraph or a renumbered list is no change; a .json side may
face an imported one. A notebook's outputs are left out, and execution counts and cell ids never count.
One line per block that differs:
  + added   - removed   > moved   ~ changed
with a word diff ([-old-]{+new+}) inside changed text and "old → new" for other fields.
  --json            print the changes as JSON (never colored)
  --markdown        print the changes as a Markdown list for a review comment (never colored)
  --stat            print only the counts, as one line: "2 added, 1 moved" ("no changes" when the same)
  --text            print a unified line diff of the two docs' plain text, as a reader sees it; prints
                    nothing when the text is the same; each side at most 20,000 lines
  --html            write one HTML page (inline CSS, no script, light and dark): a summary line, then each
                    added, removed, moved and changed block, changed text marked word by word
  --outline         compare the sections only: the new doc's headings as an indented outline, each marked
                    + added, - removed (where it was), > moved (from its old position) or ~ retitled (its old
                    title shown), unchanged ones dim, with each section's words before and after; exits as
                    the sections differ, not the blocks; with --json or --markdown, as rows or a nested list
  -o, --output <file>  write the --html page there instead of stdout ("-" is stdout); never an input
  --ignore-ids      match and compare blocks without their ids (nested blocks too), for a doc whose ids
                    were regenerated; not with --git
  --rev <ref>       compare the one file with the same path at a git commit; not there: all added
  --since-approval  compare the one file with its version at the newest git commit where its meta.approval
                    matched its content (renames followed, the 500 newest commits read), so an approver
                    reads only what changed; never approved there: exit 2 saying why
  --outputs         compare a notebook's text and error outputs too (image outputs stay left out)
  --verbose         list each import notice on stderr, as import prints it; else one line counts a side's notices
  --as-block        write the change between two files (inside this folder) or two code blocks (doc.json#id)
                    as a diff block, its unified lines diffed as --text diffs; printed as JSON, its tally
                    (+3 −1) on stderr; exits 0, also for the same sides (an empty diff)
  --language <lang>  the diff block's language; by default the first code block's, or the file's extension
  --into <doc>      insert the diff block into this doc after --after's block, written as format writes it,
                    only when the doc still validates (else exit 1); with --after only
  --after <block-id>  the block (an id or block path) the diff block goes after; with --into only
  --color <when>    auto (the default: only on a terminal and NO_COLOR unset), always or never
  --git             the seven arguments git passes an external diff driver; exits 0 when the docs differ
                    and when a side cannot be read, is bad JSON, is nested deeper than 1,000 levels
                    or is not a doc, so git goes on to the next file
Two folders: one line per doc or note added (+), removed (-), moved (>, old → new) or changed (~), by path.
Exit: 0 the docs are the same, 1 they differ, 2 usage error, unreadable file, unknown ref, bad JSON,
JSON nested deeper than 1,000 levels, or not a doc.`;

const COLORS = ['auto', 'always', 'never'];
const SGR = { '-': 31, '+': 32, '>': 36, '~': 33 };
const MAX_VALUE = 60;
const CONTEXT = 6;

export const flags = { '--json': 'json', '--markdown': 'markdown', '--git': 'git', '--stat': 'stat', '--text': 'text', '--ignore-ids': 'ignoreIds', '--color': 'color=', '--rev': 'rev=', '--since-approval': 'sinceApproval', '--html': 'html', '--output': 'output=', '-o': 'output=', '--outputs': 'outputs', '--verbose': 'verbose', '--outline': 'outline', '--as-block': 'asBlock', '--language': 'language=', '--into': 'into=', '--after': 'after=' };

function parse(args) {
  const { files, opts } = parseArgs(flags, args);
  checkAsBlock(files, opts);
  if (opts.asBlock) return { files, opts };
  opts.color ??= 'auto';
  if (opts.text && (opts.json || opts.markdown || opts.stat || opts.git)) throw new UsageError(`--text cannot go with ${opts.json ? '--json' : opts.markdown ? '--markdown' : opts.stat ? '--stat' : '--git'}`);
  if (opts.markdown && (opts.json || opts.git)) throw new UsageError(`--markdown cannot go with ${opts.json ? '--json' : '--git'}`);
  if (opts.stat && (opts.json || opts.markdown || opts.git)) throw new UsageError(`--stat cannot go with ${opts.json ? '--json' : opts.markdown ? '--markdown' : '--git'}`);
  const other = ['json', 'markdown', 'stat', 'text', 'git'].find((k) => opts[k]);
  if (opts.html && other) throw new UsageError(`--html cannot go with --${other}`);
  const plain = ['text', 'stat', 'html', 'git'].find((k) => opts[k]);
  if (opts.outline && plain) throw new UsageError(`--outline cannot go with --${plain}`);
  if (opts.output !== undefined && !opts.html) throw new UsageError('-o goes with --html');
  if (opts.output !== undefined && opts.output !== '-' && files.some((f) => sameFile(f, opts.output))) throw new UsageError('-o would overwrite an input');
  if (opts.ignoreIds && opts.git) throw new UsageError('--ignore-ids cannot go with --git');
  if (!COLORS.includes(opts.color)) throw new UsageError(`--color must be auto, always or never, not "${shown(opts.color)}"`);
  if (opts.sinceApproval && (opts.rev !== undefined || opts.git)) throw new UsageError(`--since-approval cannot go with ${opts.git ? '--git' : '--rev'}`);
  if (opts.sinceApproval && files[0] === '-') throw new UsageError('--since-approval compares a file, not stdin');
  const one = opts.rev ? '--rev' : opts.sinceApproval ? '--since-approval' : null;
  if (opts.git ? files.length !== 7 && files.length !== 9 : files.length !== (one ? 1 : 2)) throw new UsageError(opts.git ? '--git takes the seven (or, for a rename, nine) arguments git passes' : one ? `give one file with ${one}` : 'give two files');
  if (opts.rev && (opts.git || files[0] === '-')) throw new UsageError(opts.git ? '--rev cannot go with --git' : '--rev compares a file, not stdin');
  if (files.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  return { files, opts };
}

// A notebook's text with every cell's outputs left out, so only its Markdown and code compare; else the text as given.
function withoutOutputs(text) {
  let nb;
  try {
    nb = JSON.parse(text);
  } catch {
    return text;
  }
  if (!Array.isArray(nb?.cells)) return text;
  return JSON.stringify({ ...nb, cells: nb.cells.map((c) => (c && typeof c === 'object' && Array.isArray(c.outputs) ? { ...c, outputs: [] } : c)) });
}

/**
 * { doc } or { error } for one side, with the import's `notices` when `kind` (the path whose name tells the format,
 * file unless git named another) is a note, page or notebook. git passes /dev/null for a side that does not exist:
 * an empty doc. With rev: file as at that git commit. approved: the old text --since-approval found, or its error. `outputs`: keep a notebook's outputs.
 */
async function load(file, io, { git, rev, approved, kind = file, outputs } = {}) {
  if (git && file === '/dev/null') return { doc: { blocks: [], rest: {} } };
  const old = approved ?? (rev ? atRev(file, rev) : {});
  if (old.error) return old;
  if (old.missing) return { doc: { blocks: [], rest: {} } };
  let text = old.text;
  try {
    text ??= file === '-' ? await io.readStdin() : readUtf8(file);
  } catch (error) {
    return { error: readWords(error) };
  }
  if (file !== '-' && importsText(kind)) {
    // Imported exactly as import reads the file, by its name: no second reader.
    const bare = text.replace(/^\uFEFF/, '');
    const out = importText(kind, isNotebook(kind) && !outputs ? withoutOutputs(bare) : bare);
    if (out.failure) return { error: shown(out.failure.message) };
    return { doc: asDoc(out.doc), notices: out.notices };
  }
  const parsed = parseJson(text.replace(/^﻿/, ''));
  if (!parsed.ok) return { error: shown(jsonFailureText(parsed)) };
  // Counted as validate counts it, so a doc diff refuses is one validate refuses too.
  if (walkDepth(parsed.value) > MAX_VALUE_DEPTH) return { error: `nested deeper than ${MAX_VALUE_DEPTH} levels` };
  const doc = asDoc(parsed.value);
  return doc ? { doc } : { error: `not a doc: give a blocks array or { "blocks": [...] }, got ${got(parsed.value)}` };
}

// What a side held instead of a doc, as validate's not_a_doc says it: "none" for a missing blocks, Infinity for 1e999.
const held = (v) => (v !== null && typeof v === 'object' ? (Array.isArray(v) ? 'an array' : 'an object') : typeof v === 'number' && !Number.isFinite(v) ? String(v) : JSON.stringify(typeof v === 'string' ? clip(v) : v));
const got = (v) => shown(v !== null && typeof v === 'object' && !Array.isArray(v) ? (Object.hasOwn(v, 'blocks') ? `blocks ${held(v.blocks)}` : 'none') : held(v));

// A string prints bare unless it would read as another JSON value ("2", "true", ""), then quoted.
const looksLikeJson = (s) => s === '' || parseJson(s).ok;
// A number past JSON's range (1e999) reads Infinity, as validate shows it, not the null JSON.stringify writes.
const value = (v) => (v === undefined ? '(none)' : typeof v === 'number' && !Number.isFinite(v) ? String(v) : shown(clip(typeof v === 'string' && !looksLikeJson(v) ? v : JSON.stringify(v), MAX_VALUE)));

// JSON.parse reads these numbers as infinities, which JSON.stringify would turn into null.
function keepOverflow(key, v) {
  if (v === Infinity) return JSON.rawJSON('1e999');
  if (v === -Infinity) return JSON.rawJSON('-1e999');
  return v;
}

// The last max characters of s, cut on a whole character: the words next to the change that follows.
function clipStart(s, max = MAX_VALUE) {
  if (s.length <= max) return s;
  const split = /[\ud800-\udbff]/.test(s[s.length - max - 1]) && /[\udc00-\udfff]/.test(s[s.length - max]);
  return `…${s.slice(split ? 1 - max : -max)}`;
}

/** Long unchanged text keeps a few words next to each change, each kept run cut at MAX_VALUE as a value is. */
function context(text, first, last) {
  const t = text.match(/\s+|[^\s]+/g);
  const keep = CONTEXT * 2;
  if (t.length <= keep * 2 + 1) return first && !last ? clipStart(text) : clip(text, MAX_VALUE);
  const head = first ? '' : clip(t.slice(0, keep).join(''), MAX_VALUE);
  const tail = last ? '' : clipStart(t.slice(-keep).join(''));
  return `${head.replace(/…$/, '')}…${tail.replace(/^…/, '')}`;
}

// Every ASCII punctuation mark backslash-escaped, so doc text cannot open a link, a mark, a list or a mention.
const mdEscape = (s) => s.replace(/[!-/:-@[-`{-~]/g, '\\$&');
// A mark around the word, its outer spaces kept outside so the mark still renders; a removed space is left out.
const mdMark = (text, m) => text.replace(/^(\s*)([^]*?)(\s*)$/, (_, a, core, z) => (core ? `${a}${m}${core}${m}${z}` : m === '**' ? text : ''));
const WORD = { '-': 'removed', '+': 'added', '>': 'moved', '~': 'changed' };

/** How a change is written: as a terminal line (colored by paint) or as a Markdown bullet. */
const textStyle = (paint) => ({ sign: (op) => paint(op, op), esc: (s) => s, word: (op, t) => paint(op, op === '-' ? `[-${t}-]` : `{+${t}+}`) });
const markdownStyle = { sign: (op) => `- **${WORD[op]}**`, esc: mdEscape, word: (op, t) => mdMark(mdEscape(t), op === '-' ? '~~' : '**') };

function fieldLine(f, st) {
  // The path is built from the doc's own keys, so a long key is cut as a value is; --json keeps it whole.
  const path = st.esc(shown(clip(f.path || '(value)', MAX_VALUE)));
  if (!f.words) return `${path}: ${st.esc(value(f.from))} → ${st.esc(value(f.to))}`;
  const parts = f.words.map((w, k) => {
    if (w.op === '=') return st.esc(shown(context(w.text, k === 0, k === f.words.length - 1)));
    return st.word(w.op, shown(w.text));
  });
  return `${path}: ${parts.join('')}`;
}

function blockLine(c, st) {
  if (c.kind === 'doc') return `${st.sign('~')} doc: ${c.fields.map((f) => fieldLine(f, st)).join('; ')}`;
  const at = c.kind === 'removed' ? c.from : c.to;
  // A long type or id is cut on a whole character, as a value is.
  const type = st.esc(shown(clip(c.type, MAX_VALUE)));
  const id = c.id === null ? null : st.esc(shown(clip(c.id, MAX_VALUE)));
  const label = `${type} ${id === null ? `at [${at}]` : id}`;
  const fields = c.fields.map((f) => fieldLine(f, st)).join('; ');
  switch (c.kind) {
    case 'added': return `${st.sign('+')} ${type} ${id === null ? '' : `${id} `}at [${c.to}]`;
    case 'removed': return `${st.sign('-')} ${type} ${id === null ? '' : `${id} `}at [${c.from}]`;
    case 'moved': return `${st.sign('>')} ${label}: moved [${c.from}] → [${c.to}]${fields ? `; ${fields}` : ''}`;
    default: return `${st.sign('~')} ${label}: ${fields}`;
  }
}

/**
 * --text for two docs ({ blocks, rest }): each side's plain text, every line escaped as other doc strings
 * are, diffed line by line. { lines } (none when the text is the same), or { long } naming a side past MAX_LINES.
 */
export function textLines(docs, names, paint = (op, text) => text) {
  const texts = docs.map((doc) => linesOf(toPlainText({ ...doc.rest, blocks: doc.blocks })).map(shown));
  const long = texts.map((t, k) => t.length > MAX_LINES && `${names[k]}: ${t.length} lines of text, more than --text compares (${MAX_LINES.toLocaleString('en')})`).filter(Boolean);
  return long.length ? { long } : { lines: unified(lineDiff(texts[0], texts[1]), names[0], names[1], paint) };
}

function textDiff(sides, names, paint, io) {
  const { long, lines } = textLines(sides.map((s) => s.doc), names, paint);
  if (long) return io.stderr(long.map((l) => `${l}\n`).join('')), 2;
  if (lines.length) io.stdout(`${lines.join('\n')}\n`);
  return lines.length ? 1 : 0;
}

// The counts after the names on the first line of the listing.
function countsText(s) {
  const docKeys = s.doc ? ', doc keys changed' : '';
  return `${s.added} added, ${s.removed} removed, ${s.moved} moved, ${s.changed} changed${docKeys}`;
}

/** The listing diff prints for a diffDocs result: head and the counts, then one line per block that differs. apply --diff prints it too. */
export const changeLines = (result, head, paint = (op, text) => text) => [`${head}: ${countsText(result.summary)}`, ...result.changes.map((c) => blockLine(c, textStyle(paint)))];

/** --markdown: a diffDocs result as the lines of a Markdown list for a review comment, the first naming the two sides. */
export const markdownLines = (result, names) => [`${mdEscape(names[0])} → ${mdEscape(names[1])}: ${countsText(result.summary)}`, '', ...result.changes.map((c) => blockLine(c, markdownStyle))];

/** --html: a diffDocs result of docs a and b as the one page, titled by the two sides' names. */
export function htmlPage(result, a, b, names) {
  const counts = countsLine(result.summary);
  const title = `${names[0]} → ${names[1]}`;
  return page({ title, summary: counts, sections: [docSection({ title, counts, result, a, b })] });
}

/** An imported side's notices on stderr: each as import prints it with `verbose`, else one line counting them. */
function tellNotices(name, notices, verbose, io) {
  if (!notices?.length) return;
  if (verbose) io.stderr(notices.map((n) => noticeLine(name, n)).join(''));
  else io.stderr(`${name}: imported with ${notices.length} ${notices.length === 1 ? 'notice' : 'notices'} (--verbose lists them)\n`);
}

/** Run `portable-doc diff <args>`. Resolves to the exit code. */
export async function run(args, io) {
  const { files, opts } = parse(args);
  if (opts.asBlock) return runAsBlock(files, opts, io);
  const folders = opts.git || opts.rev || opts.sinceApproval ? 0 : files.filter((f) => f !== '-' && isFolder(f)).length;
  if (folders) {
    // A note a folder diff loads twice (to pair a move) tells its notices once.
    const told = new Set();
    const paint = (code, text) => sgr(!opts.markdown && colorOn(opts.color, io), code, text);
    return diffFolders(files, folders, opts, io, paint, async (f) => {
      const side = await load(f, io, { outputs: opts.outputs });
      if (!told.has(f)) told.add(f), tellNotices(shown(f), side.notices, opts.verbose, io);
      return side;
    });
  }
  const approved = opts.sinceApproval ? atApproval(files[0]) : undefined;
  const [oldFile, newFile] = opts.git ? [files[1], files[4]] : opts.rev || approved ? [files[0], files[0]] : files;
  // git adds the new path and a rename message after the seven arguments for a renamed file.
  const names = opts.git ? [`a/${shown(files[0])}`, `b/${shown(files[7] ?? files[0])}`] : opts.rev || approved ? [`${shown(files[0])}@${shown(opts.rev ?? approved.short ?? 'approval')}`, shown(files[0])] : files.map((f) => (f === '-' ? '<stdin>' : shown(f)));
  const head = `${opts.git ? 'portable-doc diff ' : ''}${names[0]}${opts.git ? ' ' : ' → '}${names[1]}`;
  // Under git the format is the repository path's, not the temporary file's.
  const kinds = opts.git ? [files[0], files[7] ?? files[0]] : [oldFile, newFile];
  const sides = [await load(oldFile, io, { git: opts.git, rev: opts.rev, approved, kind: kinds[0], outputs: opts.outputs }), await load(newFile, io, { git: opts.git, kind: kinds[1], outputs: opts.outputs })];
  sides.forEach((s, k) => tellNotices(names[k], s.notices, opts.verbose, io));
  const errors = sides.map((s, k) => s.error && { file: names[k], message: s.error }).filter(Boolean);
  const failed = errors.map((e) => `${e.file}: ${e.message}`);
  // Under --json, a side that cannot be loaded is JSON on stdout too, as validate --json reports it.
  if (errors.length && opts.json) return io.stdout(jsonText({ equal: false, from: names[0], to: names[1], errors })), opts.git ? 0 : 2;
  // Under git, a side that cannot be read is reported in the diff, and git goes on to the next file.
  if (failed.length && opts.git) return io.stdout(failed.map((f) => `${head}: ${f}\n`).join('')), 0;
  if (failed.length) return io.stderr(failed.map((f) => `${f}\n`).join('')), 2;
  const color = !opts.markdown && colorOn(opts.color, io);
  const paint = (op, text) => sgr(color, SGR[op], text);
  if (opts.text) return textDiff(sides, names, paint, io);
  const [a, b] = sides.map((side) => (opts.ignoreIds ? withoutIds(side.doc) : side.doc));
  if (opts.outline) return printOutline(outlineRows(a, b), names, opts, io, (code, text) => sgr(color, code, text));
  const result = diffDocs(a, b);
  const ok = result.equal ? 0 : 1;
  if (opts.html) return writePage(htmlPage(result, a, b, names), opts.output, io, ok);
  if (opts.stat) return io.stdout(`${countsLine(result.summary)}\n`), ok;
  if (opts.json) {
    const out = { equal: result.equal, from: names[0], to: names[1], summary: result.summary, changes: result.changes };
    io.stdout(`${jsonSafe(JSON.stringify(out, keepOverflow, 2))}\n`);
    return opts.git ? 0 : ok;
  }
  if (result.equal) {
    if (opts.git) io.stdout(`${head}: the same blocks; only the JSON layout differs\n`);
    return 0;
  }
  if (opts.markdown) return io.stdout(`${markdownLines(result, names).join('\n')}\n`), ok;
  io.stdout(`${changeLines(result, head, paint).join('\n')}\n`);
  return opts.git ? 0 : ok;
}

export const readme = `## Diff

\`\`\`console
$ npx portable-doc diff old.json new.json
old.json → new.json: 1 added, 0 removed, 1 moved, 2 changed
> paragraph m: moved [3] → [0]
~ heading h: level: 2 → 3
~ paragraph p1: text: The quick [-brown-]{+red+} fox jumps.
+ callout c at [4]
\`\`\`

The first line counts the changes, and ends \`, doc keys changed\` when the
doc's own keys differ. Then one line per block that differs: \`+\`
added, \`-\` removed, \`>\` moved, \`~\` changed, with the block's type and id, or
its position (\`paragraph at [2]\`, 0-based, in the new doc; in the old one for
a removed block) when it has no id. Text gets a word diff, \`[-old-]{+new+}\`,
with long unchanged runs cut to a few words around each change. Inline
\`content\` is compared as Markdown at the block's own \`content\`, so marks and
links show (\`**bold**\`, a Markdown link). Other fields show
\`path: old → new\`, with \`(none)\` for a side that does not have the field; a
\`null\` is a value, not an absent field. A string prints bare unless it would
read as another JSON value: \`"2"\` prints quoted, \`2\` does not. Changes to the
doc's own keys (\`title\`, …) come first, as \`~ doc:\`. Every string from a doc, and every file name, has its
control characters escaped, as in \`validate\`. A value, field path, block type or id longer
than 60 characters is cut at 60 and ends \`…\`, never inside an emoji;
\`--json\` keeps them whole.

\`--markdown\` prints the same changes as a Markdown list to paste into a
review comment: the count line, a blank line, then one bullet per block,
\`- **changed** paragraph p1: text: The quick ~~brown~~**red** fox jumps\\.\`,
with \`added\`, \`removed\`, \`moved\` or \`changed\` in bold. Every ASCII
punctuation mark from a doc or a file name is escaped with a backslash, so doc
text cannot open a link, a mark or a mention. It is never colored, exits as the
text does, and cannot go with \`--json\` or \`--git\` (exit 2).

\`--text\` compares what a reader sees: each doc's plain text, as
\`render --format text\` prints it, line by line, printed as a unified diff
(\`--- a.json\`, \`+++ b.json\`, then \`@@\` hunks with three lines of context
and \`-\` and \`+\` lines), with no block paths or field names. It prints
nothing and exits 0 when the text is the same, exits 1 when it differs, is
colored as \`--color\` says, and cannot go with \`--json\`, \`--markdown\`,
\`--stat\` or \`--git\` (exit 2). A side whose text is longer than 20,000
lines is refused (exit 2).

\`--stat\` prints only how much changed, as one line of the non-zero counts:
\`2 added, 1 removed, 1 moved, 3 changed\`, ending \`doc keys changed\` when the
doc's own keys differ, or \`no changes\` when the docs are the same. It exits as
the full listing does, and cannot go with \`--json\`, \`--markdown\` or \`--git\`
(exit 2).

\`--outline\` compares the sections only, for a doc that was reorganised: the
new doc's top-level headings as an indented outline, each marked \`+\` added,
\`-\` removed (shown where it stood), \`>\` moved (\`moved from [8]\`, the old
heading's block) or \`~\` retitled (\`was "Setup"\`), unchanged ones dim on a
terminal, each with its section's words before and after (\`7 → 6 words\`).
A section runs to the next heading of its level or above, as \`section\` cuts
it. Headings match by id, then as the blocks match, then by the closest text
(within 2 edits, and a quarter of the text). It exits 1 only when a section was
added, removed, moved or retitled. \`--json\` gives \`[{ path, status, title:
{ before, after }, from, to, depth, words: { before, after } }]\`, \`from\` and
\`to\` the heading's block in each doc or \`null\`; \`--markdown\` writes a
nested list for a pull request. On two folders it outlines each changed doc
whose sections differ, and lists each doc added, removed or moved. It cannot go
with \`--text\`, \`--stat\`, \`--html\` or \`--git\` (exit 2).

\`--html\` writes the same changes as one HTML page for a writer to read: the
\`--stat\` line, then one box per block in doc order, changed text marked word
by word with \`<del>\` and \`<ins>\`, added and removed blocks shown whole. The
page holds its own CSS, runs no script and follows the reader's light or dark
setting; every string from a doc is escaped. \`-o report.html\` writes it to a
file, never over an input. It works for two files, \`--rev\` and two folders,
exits as the listing does, and cannot go with \`--json\`, \`--markdown\`,
\`--stat\`, \`--text\` or \`--git\` (exit 2).

Color: \`--color auto\` (the default) colors only on a terminal, and not when
\`NO_COLOR\` is set; \`always\` and \`never\` force it. \`--json\` is never colored
and prints \`{ equal, from, to, summary: { added, removed, moved, changed, doc },
changes }\`, with \`doc\` true when the doc's own keys differ. Each change is \`{ kind, type, id, from, to, fields }\`: \`kind\` is
\`doc\`, \`added\`, \`removed\`, \`moved\` or \`changed\`; \`from\` and \`to\` are 0-based
positions or \`null\`; \`id\` is \`null\` without one. A field is \`{ path, words }\`
for text, with \`words\` a list of \`{ op: "=" | "-" | "+", text }\`, or
\`{ path, from, to }\`, with \`from\` or \`to\` left out for a side that lacks it.
A moved block that also changed is \`moved\` and carries its fields. The order
is stable: doc keys, then blocks by position. A side that cannot be read, is
bad JSON, is nested deeper than \`MAX_VALUE_DEPTH\` (1,000) levels or is not a
doc prints \`{ equal: false, from, to, errors: [{ file,
message }] }\` on stdout instead, with the same exit code.

Exit: 0 the docs are the same, 1 they differ, 2 a usage error, a file that
cannot be read, bad JSON, JSON nested deeper than \`MAX_VALUE_DEPTH\` (1,000)
levels of arrays and objects, counted as \`validate\` counts them, or JSON that
is not a doc. Docs that differ only in
key order or layout are the same.

\`--ignore-ids\` leaves every block's \`id\` out on both sides before the
compare, nested blocks too, so a doc whose ids were regenerated (re-imported
from Markdown, upgraded, saved by an editor) shows only its content changes.
Blocks then match by content (rule 2 below) and print by position,
\`paragraph at [2]\`. It goes with the plain listing, \`--json\`,
\`--markdown\` and \`--stat\`, not with \`--git\` (exit 2).

How blocks are matched, so that a move never shows as a remove plus an add:

1. By \`id\`: a non-empty string id pairs the first block with it on each side.
2. The blocks left without an id (or with an id already taken on their side),
   in order: first with the first equal block, then with the most similar
   block of the same type that shares at least half its words. Scoring stops
   after a fixed amount of work (20 million pairs looked at and words
   compared), and blocks not reached by then show as removed and added.
3. A block with an id never pairs with one without, so a block that gains or
   changes its id shows as removed and added. A block that repeats an id
   already taken on its side counts as one without (rule 2), so it can pair
   with a block without an id and show as changed.
4. Of the pairs, the longest run that keeps its order stays in place; the
   others are moved. Nested blocks (\`blocks\`, \`children\`, \`items\`) are
   compared by position inside their block, as field changes.

### Before and after as a diff block

\`\`\`console
$ npx portable-doc diff --as-block old.yaml new.yaml --into guide.json --after intro
guide.json: diff block: +1 −1, after intro
\`\`\`

\`--as-block\` turns two versions of a config or a command into a
\`diff\` block, so an upgrade guide shows the change as a rendered
diff instead of two code blocks to compare by eye. Each side is a file inside
the folder the command runs in, or a code block named \`doc.json#block-id\`.
The two texts are diffed line by line, as \`--text\` diffs them, into unified
lines (\`---\`, \`+++\`, \`@@\` hunks with three lines of context); the
block's \`lang\` is \`--language\`, else the first side's code block
language or file extension (\`.yml\` is \`yaml\`). The block prints as JSON
on stdout and its tally, \`+N −M\` as the renderer shows it, on stderr.
With \`--into doc.json --after <block-id>\` it is inserted after that block
(an id or a block path) and the doc is written as \`format\` writes it, only
when it still validates (else exit 1). Two sides that are the same give an
empty diff and say so. It exits 0, or 2 for a side that is not a file inside
the folder, not a code block, cannot be read, or is longer than 20,000 lines.
It cannot go with the other outputs, \`--rev\` or \`--git\` (exit 2). In the
editor, \`portable-doc lsp\` offers the same as the action Compare with next
code block on a code block followed by another, inserting the diff block after
the second.

### In git

Two ways, one per path. A textconv driver lets git's own line diff run on the
rendered text, and on the raw file when it does not parse:

\`\`\`sh
echo '*.pd.json diff=portable-doc-text' >> .gitattributes
git config diff.portable-doc-text.textconv "sh -c 'npx portable-doc render --format text --force -- \\"\\$1\\" 2>/dev/null || cat -- \\"\\$1\\"' -"
\`\`\`

An external diff driver prints this command's block diff instead:

\`\`\`sh
echo '*.pd.json diff=portable-doc' >> .gitattributes
git config diff.portable-doc.command 'npx portable-doc diff --git --'
\`\`\`

git runs a driver command with seven arguments (\`path old-file old-hex
old-mode new-file new-hex new-mode\`, \`/dev/null\` for a side that does not
exist), and two more for a rename (\`new-path\` and git's rename message).
\`--git\` takes both forms and names the sides \`a/<path>\` and \`b/<new-path>\`.
It exits 0 when the docs differ, and also when a side cannot be read, is bad
JSON, is nested deeper than \`MAX_VALUE_DEPTH\` (1,000) levels or is not a doc,
printing why in the diff, since git stops at a driver that exits
non-zero. \`git diff\` uses the driver; \`git log -p\` and \`git show\` need
\`--ext-diff\`.

${foldersReadme}\n\n${revReadme}

### Notes, pages and notebooks

\`\`\`console
$ npx portable-doc diff notes/a.md notes/b.md
notes/a.md → notes/b.md: 0 added, 0 removed, 0 moved, 1 changed
~ paragraph at [2]: content: The fox [-jumps-]{+leaps+} over the dog.
\`\`\`

A side that is not \`.json\` but a Markdown note (\`.md\`, \`.markdown\`,
\`.mdx\`), an HTML page (\`.html\`, \`.htm\`), a Jupyter notebook (\`.ipynb\`), or an
\`.org\`, \`.tex\`, \`.csv\`, \`.tsv\`, \`.adoc\` or \`.rst\` file is first imported
exactly as [\`import\`](#import) reads it, then compared block by block. So a
re-wrapped paragraph, a renumbered list or \`*\` turned \`-\` is no change, and a
reworded sentence is one changed block with its words marked. A \`.json\` doc may
face a note: the note's imported doc is compared. It works for two files, two
folders, \`--rev\` (\`diff guide.md --rev HEAD~1\`) and \`--git\` (the format is
the repository path's), with every output: the listing, \`--json\`,
\`--markdown\`, \`--stat\`, \`--text\` and \`--html\`. Stdin is always JSON. A
notebook is compared by its Markdown and code cells: execution counts, cell ids and
outputs never show; \`--outputs\` compares its text, stream and error outputs too
(image outputs stay left out, as \`import\` leaves them without \`-o\`). A side's
import notices are counted on stderr, \`notes/a.md: imported with 2 notices
(--verbose lists them)\`; \`--verbose\` prints each as \`import\` does. A notebook
that is not one (bad JSON, nbformat before 4) is a side that cannot be read, exit 2.`;
