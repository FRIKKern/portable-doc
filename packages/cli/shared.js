// SPDX-License-Identifier: Apache-2.0
// What the commands share: option parsing, reading and parsing a doc, JSON and
// error lines for a terminal, and the React renderer for html.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsonFailureText, parseJson } from './json.js';
import { closest, distance } from './closest.js';
import { PRINT_BUTTON, PRINT_BUTTON_STYLE, PRINT_SCRIPT } from './render-print-button.js';
import { UsageError } from './usage-error.js';
import { shown } from './words.js';

export { UsageError, closest, distance };

/**
 * Split a command's arguments into { files, opts }, or throw UsageError. `flags` maps each
 * flag to its option name, with a trailing "=" when the flag takes a value. A value option
 * given twice (under any of its flags) is a usage error; a repeated boolean flag is harmless.
 */
export function parseArgs(flags, args) {
  const files = [];
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') {
      for (const file of args.slice(i + 1)) files.push(file);
      break;
    }
    if (arg === '-' || !arg.startsWith('-')) {
      files.push(arg);
      continue;
    }
    // --flag=value splits at =; so does -o=value when -o is a known flag, as -o value.
    const eq = arg.indexOf('=');
    const [flag, inline] = eq > 0 && (arg.startsWith('--') || Object.hasOwn(flags, arg.slice(0, eq))) ? [arg.slice(0, eq), arg.slice(eq + 1)] : [arg, undefined];
    const spec = Object.hasOwn(flags, flag) ? flags[flag] : undefined;
    if (!spec) {
      // Long flags get the nearest long flag. A short flag gets none (every short flag is within
      // 2 edits of every other), except a long word given one dash, such as -json for --json.
      const long = Object.keys(flags).filter((f) => f.startsWith('--'));
      const near = flag.startsWith('--') ? closest(flag, long) : flag.length > 2 && long.includes(`-${flag}`) ? `-${flag}` : undefined;
      // A one-dash word with no near flag may be a word or file, such as -foo or -1: -- lets it through.
      const hint = near !== undefined ? `\nDid you mean ${near}?` : flag.startsWith('--') ? '' : '; to give it as a word or file, put -- before it';
      throw new UsageError(`unknown option ${shown(flag)}${hint}`);
    }
    if (!spec.endsWith('=')) {
      if (inline !== undefined) throw new UsageError(`${flag} takes no value`);
      opts[spec] = true;
      continue;
    }
    const value = inline ?? args[++i];
    if (value === undefined || value === '') throw new UsageError(`${flag} needs a value`);
    if (inline === undefined && value.startsWith('-') && value !== '-') throw new UsageError(`${flag} needs a value; for a value that starts with -, write ${flag}=${shown(value)}`);
    const name = spec.slice(0, -1);
    if (Object.hasOwn(opts, name)) throw new UsageError(`${flag} given twice`);
    opts[name] = value;
  }
  return { files, opts };
}

/**
 * A numeric flag's value as a number, or `fallback` when the flag was not given. Only plain digits
 * count (with `integer: false`, one decimal point too), so 1e9, NaN, Infinity, -1 and words never
 * slip through Number(); a value outside min to max (inclusive) is a usage error naming the flag and range.
 */
export function number(flag, value, { min = 1, max = Infinity, integer = true, fallback } = {}) {
  if (value === undefined) return fallback;
  const n = (integer ? /^[0-9]+$/ : /^[0-9]+(?:\.[0-9]+)?$/).test(value) ? Number(value) : NaN;
  if (n >= min && n <= max) return n;
  throw new UsageError(`${flag} takes ${integer ? 'a whole number' : 'a number'} from ${min}${max === Infinity ? '' : ` to ${max}`}, not "${shown(value)}"`);
}

// -C <dir> and --cwd <dir>, which every command with a parser table takes: index.js takes them off
// before the command runs and runs it in that folder, as git -C does, so its files, portable-doc.json,
// git, caches, baselines and outputs all resolve from there, and its messages name paths from there.
export const CWD_USAGE = `  -C, --cwd <dir>  run as if started in <dir>: files, portable-doc.json, git, caches and
                   outputs resolve from it; a second -C is taken from the first`;

/**
 * `args` less each -C and --cwd before --, with the folder they name, resolved from the current one
 * (each later one from the one before): { args, dir }, dir undefined when none is given. A missing
 * value, or a folder that is not there, is a usage error.
 */
export function takeCwd(args) {
  const rest = [];
  let dir;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') {
      for (const word of args.slice(i)) rest.push(word);
      break;
    }
    const m = /^(-C|--cwd)(?:=([\s\S]*))?$/.exec(arg);
    if (!m) {
      rest.push(arg);
      continue;
    }
    const value = m[2] ?? args[++i];
    if (value === undefined || value === '' || (m[2] === undefined && value.startsWith('-'))) throw new UsageError(`${m[1]} needs a folder`);
    dir = path.resolve(dir ?? '.', value);
    let stat;
    try {
      stat = fs.statSync(dir);
    } catch {}
    if (!stat?.isDirectory()) throw new UsageError(`${m[1]} ${shown(value)}: ${stat ? 'is a file, not a folder' : 'no such folder'}`);
  }
  return { args: rest, dir };
}

/** A command's --help: its usage, with the -C line before its Exit paragraph when it has a parser table. */
export const helpText = (command) => {
  if (!command.flags) return command.usage;
  const at = command.usage.indexOf('\nExit:');
  return at === -1 ? `${command.usage}\n${CWD_USAGE}` : `${command.usage.slice(0, at)}\n${CWD_USAGE}${command.usage.slice(at)}`;
};

// The engine's text for a read that failed, in plain words where one is known.
const READ_WORDS = { TOO_BIG: 'is over 32 MiB, the most read from stdin', ENOENT: 'no such file', EISDIR: 'is a folder, not a file', EACCES: 'permission denied', ENOTDIR: 'a folder on its path is a file', ELOOP: 'too many symlinks', EPERM: 'not permitted', UTF16: 'is UTF-16; save it as UTF-8', NOT_UTF8: (e) => `is not UTF-8 (byte ${e.byte} at line ${e.line}, column ${e.column}); save it as UTF-8` };
const worded = (words, error) => (typeof words === 'function' ? words(error) : words);
export const readWords = (error) => (Object.hasOwn(READ_WORDS, error?.code ?? '') ? worded(READ_WORDS[error.code], error) : shown(error?.message));
// The same for a write: there ENOENT means the folder to write into is missing,
// and a read-only volume or a full disk or quota gets words, not the engine's text.
const WRITE_WORDS = { ...READ_WORDS, ENOENT: 'its folder does not exist', EROFS: 'the disk is read-only', ENOSPC: 'the disk is full', EDQUOT: 'the disk quota is used up' };
export const writeWords = (error) => (Object.hasOwn(WRITE_WORDS, error?.code ?? '') ? worded(WRITE_WORDS[error.code], error) : shown(error?.message));

// Strict, as a lenient decode turns bad bytes into U+FFFD and a rewrite would lose them for good.
const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
// The first byte that starts no valid UTF-8 sequence; after E0, ED, F0 and F4 the second byte's range is narrower.
function firstBadByte(b) {
  for (let i = 0, n = 0; i < b.length; i += n + 1) {
    const c = b[i], lo = c === 0xe0 ? 0xa0 : c === 0xf0 ? 0x90 : 0x80, hi = c === 0xed ? 0x9f : c === 0xf4 ? 0x8f : 0xbf;
    n = c < 0x80 ? 0 : c >= 0xc2 && c < 0xe0 ? 1 : c >= 0xe0 && c < 0xf0 ? 2 : c >= 0xf0 && c < 0xf5 ? 3 : -1;
    if (n < 0) return i;
    for (let k = 1; k <= n; k++) if (!(b[i + k] >= (k === 1 ? lo : 0x80) && b[i + k] <= (k === 1 ? hi : 0xbf))) return i;
  }
  return b.length;
}

/** Bytes as UTF-8 text, for files and stdin alike: UTF-16 (byte order mark FF FE or FE FF, or a zero first or second byte) throws code UTF16, other bytes that are not UTF-8 code NOT_UTF8 with the first bad byte's line and column. */
export function utf8Text(bytes) {
  if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff) || bytes[0] === 0 || bytes[1] === 0)) throw Object.assign(new Error('UTF-16'), { code: 'UTF16' });
  try {
    return strict.decode(bytes);
  } catch {
    const at = firstBadByte(bytes), lines = strict.decode(bytes.subarray(0, at)).replace(/^﻿/, '').split('\n');
    const line = lines.length, column = Array.from(lines[line - 1]).length + 1;
    const byte = `0x${(bytes[at] ?? 0).toString(16).toUpperCase().padStart(2, '0')}`;
    throw Object.assign(new Error('not UTF-8'), { code: 'NOT_UTF8', byte, line, column });
  }
}

/** A file's text as UTF-8; a UTF-16 file throws code UTF16, one not UTF-8 code NOT_UTF8. */
export const readUtf8 = (file) => utf8Text(fs.readFileSync(file));

// Under --stdin-filename, the most bytes read from stdin, as rename's and the language server's MAX_DOC_BYTES.
export const MAX_STDIN_BYTES = 32 * 1024 * 1024;
export const tooBig = () => Object.assign(new Error('too big'), { code: 'TOO_BIG' });

/**
 * --stdin-filename <path>: the doc comes from stdin, and `path` stands for it in config lookup, relative links
 * and every name printed; that file is never read or written. Returns { files, io } for the run: files ['-']
 * and io with stdinFilename set, or both as given without the flag. A file besides "-", a terminal on stdin,
 * an -o onto that file, or a flag `refused` names ({ optName: '--flag' }) is a usage error.
 */
export function withStdinFilename(files, opts, io, refused = {}) {
  const at = opts.stdinFilename;
  if (at === undefined) return { files, io };
  for (const [name, flag] of Object.entries(refused)) if (opts[name] !== undefined) throw new UsageError(`--stdin-filename cannot go with ${flag}`);
  if (files.some((f) => f !== '-')) throw new UsageError('--stdin-filename names the doc on stdin, so give no file');
  if (io.stdinIsTTY) throw new UsageError('--stdin-filename reads the doc from stdin; pipe one in');
  if (opts.output !== undefined && opts.output !== '-' && sameFile(at, opts.output)) throw new UsageError('-o would overwrite the file --stdin-filename names');
  return { files: ['-'], io: { ...io, stdinFilename: at } };
}

/** The folder portable-doc.json is looked up from: the --stdin-filename file's, else the working folder. */
export const configFrom = (io) => (io.stdinFilename === undefined ? process.cwd() : path.dirname(path.resolve(io.stdinFilename)));

/** The name an input is shown by: stdin's is <stdin>, or the --stdin-filename path. */
export const inputName = (file, io) => (file !== '-' ? shown(file) : io.stdinFilename === undefined ? '<stdin>' : shown(io.stdinFilename));

/** stdin's text; under --stdin-filename at most MAX_STDIN_BYTES, past that code TOO_BIG. */
export async function stdinText(io) {
  if (io.stdinFilename === undefined) return io.readStdin();
  const text = await io.readStdin(MAX_STDIN_BYTES);
  if (Buffer.byteLength(text, 'utf8') > MAX_STDIN_BYTES) throw tooBig();
  return text;
}

/** Read one input: { name, text } or { name, failure: { kind: 'read', message } }. */
export async function read(file, io) {
  const name = inputName(file, io);
  try {
    const text = file === '-' ? await stdinText(io) : readUtf8(file);
    return { name, text: text.replace(/^﻿/, '') };
  } catch (error) {
    return { name, failure: { kind: 'read', message: readWords(error) } };
  }
}

/** True for a .md or .markdown file: a Markdown note, which a command that only reads may import first. */
export const isNote = (file) => file !== '-' && /\.(?:md|markdown)$/i.test(file);

/**
 * Read and parse one input: { name, doc } or { name, failure: { kind, message, line?, column? } }.
 * With `markdown` (for commands that only read), a note is imported as import does, its name still
 * the .md path; its notices come back as `notices`, not printed.
 */
export async function load(file, io, { markdown = false } = {}) {
  const input = await read(file, io);
  if (input.failure) return input;
  if (!markdown || !isNote(file)) return parseDoc(input.name, input.text);
  // Loaded here, as import.js reads this file.
  const { convert } = await import('./commands/import.js');
  const { doc, notices } = convert(input.text);
  return { name: input.name, doc, notices };
}

/** Parse a doc's text: { name, doc } or { name, failure: { kind: 'json', message, line?, column? } }; a leading byte order mark is skipped, as read skips it. */
export function parseDoc(name, text) {
  const parsed = parseJson(text.replace(/^\uFEFF/, ''));
  if (parsed.ok) return { name, doc: parsed.value };
  const { line, column } = parsed;
  return { name, failure: { kind: 'json', message: shown(jsonFailureText(parsed)), ...(line ? { line, column } : {}) } };
}

// Pretty JSON safe for a terminal: JSON.stringify escapes C0 controls; DEL, C1,
// bidi marks and overrides, line separators and invisibles (as words.js shown)
// are escaped here, inside strings, the only place they occur, so the output
// still parses to the same values. JSON.stringify escapes lone surrogates.
export const jsonSafe = (json) => json.replace(/[\u007f-\u009f\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
export const jsonText = (value) => `${jsonSafe(JSON.stringify(value, null, 2))}\n`;

/**
 * Whether this run colors its output, decided once: `--color always` or `never` wins; under `auto`
 * (or no option) only a terminal stdout is colored, and never when NO_COLOR is set (not empty).
 * Every colored write goes through paint, so no command writes an escape code past this.
 */
export const colorOn = (when, io, env = process.env) => (when === 'always' ? true : when === 'never' ? false : Boolean(io.stdoutIsTTY) && !env.NO_COLOR);

/** `text` in the SGR color `code` when `on`, else as it is. */
export const paint = (on, code, text) => (on ? `\u001b[${code}m${text}\u001b[0m` : text);

export const errorLine = (name, e) => `${name}: ${e.code} at ${shown(e.path) || '(root)'}: ${shown(e.message)}`;

// validate lists up to MAX_ERRORS errors; the rest are only counted.
export const moreLine = (file, more) => (more ? `${file}: ${more} more ${more === 1 ? 'error' : 'errors'}, not listed\n` : '');

const resolves = (specifier) => {
  try {
    return Boolean(import.meta.resolve(specifier));
  } catch {
    return false;
  }
};

// Why html cannot load, or null when it can: react or the renderer not
// installed, or the renderer installed but not built.
export function htmlMissing() {
  if (!resolves('react/jsx-runtime') || !resolves('@portable-doc/react/package.json')) return 'html needs react and @portable-doc/react installed; run "npm ci" in the repo';
  if (!resolves('@portable-doc/react') || !resolves('@portable-doc/react/field-blocks') || !resolves('@portable-doc/react/embed')) return 'html needs @portable-doc/react built; run "npm run react:build" in the repo';
  return null;
}

/** { html } or { missing }: why the React renderer cannot load. `headingIds` gives headings their anchors; `wikilink` is the renderer's wikilink option. */
export async function renderHtml(doc, { headingIds = false, wikilink, blockAttributes } = {}) {
  const missing = htmlMissing();
  if (missing) return { missing };
  const [react, fields, embeds] = await Promise.all([import('@portable-doc/react'), import('@portable-doc/react/field-blocks'), import('@portable-doc/react/embed')]);
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const html = react.renderPortableDocument(blocks, { blocks: { ...fields.fieldBlocks, ...embeds.embedBlocks() }, ...(headingIds ? { headingIds: true } : {}), ...(wikilink ? { wikilink } : {}), ...(blockAttributes ? { blockAttributes } : {}) });
  return { html: `<div class="bp-paper-surface">${html}</div>\n` };
}

/** The stylesheet the built renderer ships: @portable-doc/react/paper-surface.css, i.e. its dist/paper-surface.css; null when it is not there. */
export function stylesheet() {
  try {
    return fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')));
  } catch {
    return null;
  }
}

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The page's one script: follow the reader's light or dark setting, and wire the print button when the page has one.
const themeScript = `
const dark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => { document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'; };
theme();
dark.addEventListener('change', theme);
${PRINT_SCRIPT}`;

// As preview's policy, but for a file: only the theme script runs (by its hash), and render --search's when given, inline styles apply,
// and the page loads nothing but the doc's own media.
const hashOf = (script) => `'sha256-${crypto.createHash('sha256').update(script).digest('base64')}'`;
const policyOf = (scripts) => `default-src 'none'; script-src ${scripts.map(hashOf).join(' ')}; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;
export const standalonePolicy = policyOf([themeScript]);

// Printed pages keep tables and figures readable: a table's head row repeats on each page, a row, image, figure,
// quote, callout or code block is not split across pages when it fits on one, a heading never sits alone at a page's
// foot, and a paragraph leaves at least 3 lines on each side of a break. A code block longer than a page still breaks,
// its frame drawn again on the next page. Print only: the screen page is as it was.
export const PAGE_PRINT_STYLE = `@media print {
  thead { display: table-header-group; }
  tr, img, figure, pre, blockquote, .bp-callout { break-inside: avoid; page-break-inside: avoid; }
  pre { box-decoration-break: clone; -webkit-box-decoration-break: clone; orphans: 3; widows: 3; }
  h1, h2, h3, h4, h5, h6 { break-after: avoid; page-break-after: avoid; }
  p { orphans: 3; widows: 3; }
}`;

// A link to #setup lands on its heading or block: the target, and the block after a targeted heading, get a left
// border (inline-start, so right on rtl pages) while the anchor is current and a background that fades out over 2 s
// from the theme's --pd-mark (contrast-checked with --pd-ink in page-theme.js). Readers who ask for reduced motion
// get the border only. Headings and targets stop below a sticky header. Screen only, CSS only: print is unchanged.
const TARGETED = '.bp-paper-surface :target, .bp-paper-surface :is(h1, h2, h3, h4, h5, h6):target + *';
export const TARGET_STYLE = `@media screen {
  .bp-paper-surface :is(h1, h2, h3, h4, h5, h6), .bp-paper-surface :target { scroll-margin-top: 4rem; }
  ${TARGETED} { border-inline-start: 3px solid var(--pd-accent, currentColor); padding-inline-start: .5rem; animation: pd-target-fade 2s ease-out; }
  @media (prefers-reduced-motion: reduce) { ${TARGETED} { animation: none; } }
}
@keyframes pd-target-fade { from { background-color: var(--pd-mark, color-mix(in srgb, CanvasText 12%, Canvas)); } to { background-color: transparent; } }`;

// The page footer's look (page-footer.js): quiet under the text, kept whole in print with its link's address shown.
const footerStyle = `.pd-page-footer { max-width: 48rem; margin: 2rem auto 0; padding-top: 1rem; border-top: 1px solid color-mix(in srgb, CanvasText 20%, transparent); font-size: 0.875rem; }
@media print { .pd-page-footer { break-inside: avoid; } .pd-page-footer a[href]::after { content: " (" attr(href) ")"; } }`;

/**
 * One whole HTML page around `body`, the stylesheet inline, that opens offline in any browser:
 * light or dark as the reader's system asks; `lang` (en when not given) and `dir` go on <html>.
 * `print` ({ style, cover }, from print-page.js) adds a print stylesheet and a cover before the body.
 * `top` goes before <main>, `end` after it; `script`, one more inline script after `end`, the policy allows by its hash.
 * `theme` (page-theme.js's themeCss) and then `team` (a --css file's text) are stylesheets after all the others.
 * Every page carries TARGET_STYLE, which marks where a #link landed.
 * `footer` (page-footer.js's html) goes after <main>, with its stylesheet.
 * `printButton` puts render-print-button.js's "Print or save as PDF" bar first in <body>, with its stylesheet.
 */
export const standalonePage = ({ title, css, body, lang = 'en', dir, head = '', print, top = '', end = '', script, theme = '', team = '', footer = '', printButton = false }) => `<!doctype html>
<html lang="${escHtml(lang)}"${dir ? ` dir="${escHtml(dir)}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${script === undefined ? standalonePolicy : policyOf([themeScript, script])}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escHtml(title)}</title>
${head ? `${head}\n` : ''}<style>
${String(css).replace(/<\/(style)/gi, '<\\/$1')}
</style>
<style>
body { margin: 0; padding: 2rem 1rem; background: Canvas; color: CanvasText; }
main { max-width: 48rem; margin: 0 auto; }
${PAGE_PRINT_STYLE}
</style>
<style>
${TARGET_STYLE}
</style>
${footer ? `<style>\n${footerStyle}\n</style>\n` : ''}${printButton ? `<style>\n${PRINT_BUTTON_STYLE}\n</style>\n` : ''}${print ? `<style>\n${print.style}\n</style>\n` : ''}${theme ? `<style>\n${theme}\n</style>\n` : ''}${team ? `<style>\n${team}\n</style>\n` : ''}<script>${themeScript}</script>
</head>
<body>
${printButton ? `${PRINT_BUTTON}\n` : ''}${print ? `${print.cover}\n` : ''}${top ? `${top}\n` : ''}<main>
${body}</main>
${footer ? `${footer}\n` : ''}${end ? `${end}\n` : ''}${script === undefined ? '' : `<script>${script}</script>\n`}</body>
</html>
`;

export const isRenderable = (doc) => Array.isArray(doc) || (typeof doc === 'object' && doc !== null && Array.isArray(doc.blocks));

// True when writing `output` would replace the file the doc was read from:
// the same device and inode, so any path, symlink or hard link to it counts.
// An output that does not exist yet cannot be the input.
export function sameFile(input, output) {
  if (input === '-') return false;
  try {
    const [a, b] = [input, output].map((f) => fs.statSync(f, { bigint: true }));
    return a.dev === b.dev && a.ino === b.ino;
  } catch {
    return path.resolve(input) === path.resolve(output);
  }
}
