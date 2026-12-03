// SPDX-License-Identifier: Apache-2.0
// What the commands share: option parsing, reading and parsing a doc, JSON and
// error lines for a terminal, and the React renderer for html.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsonFailureText, parseJson } from './json.js';
import { closest, distance } from './closest.js';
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

// The engine's text for a read that failed, in plain words where one is known.
const READ_WORDS = { TOO_BIG: 'is over 16 MiB, the most validate takes; not read', ENOENT: 'no such file', EISDIR: 'is a folder, not a file', EACCES: 'permission denied', ENOTDIR: 'a folder on its path is a file', ELOOP: 'too many symlinks', EPERM: 'not permitted', UTF16: 'is UTF-16; save it as UTF-8', NOT_UTF8: (e) => `is not UTF-8 (byte ${e.byte} at line ${e.line}, column ${e.column}); save it as UTF-8` };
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

/** The most stdin gives a command: validate's limit, the 16 MiB an MCP message carries. Past it the read stops with code TOO_BIG. */
export const MAX_STDIN_BYTES = 16 * 1024 * 1024;

/** How a doc read from stdin is named: the path --stdin-filename gave (io.stdinName), else <stdin>. */
export const stdinLabel = (io) => (io.stdinName === undefined ? '<stdin>' : shown(io.stdinName));

/** The folder portable-doc.json is looked up from: --stdin-filename's folder, else the working folder. */
export const configFrom = (io) => (io.stdinName === undefined ? process.cwd() : path.dirname(path.resolve(io.stdinName)));

/**
 * With --stdin-filename <path> (opts.stdinFilename), `io` with stdinName set: the doc comes from stdin, and its
 * name, portable-doc.json and relative links are the path's, which is never read nor written. Without it, `io` as it is.
 * A file besides stdin, --write, --staged, --since, an -o that is the path, or stdin a terminal is a usage error.
 */
export function stdinNamed(opts, files, io) {
  const as = opts.stdinFilename;
  if (as === undefined) return io;
  if (files.some((f) => f !== '-')) throw new UsageError('--stdin-filename names the doc piped to stdin, so give no file');
  if (opts.write) throw new UsageError('--write rewrites files, so it cannot go with --stdin-filename; the doc comes from stdin');
  if (opts.staged || opts.since !== undefined) throw new UsageError(`--stdin-filename reads stdin, so it cannot go with ${opts.staged ? '--staged' : '--since'}`);
  if (opts.output !== undefined && opts.output !== '-' && sameFile(as, opts.output)) throw new UsageError('-o would overwrite the file --stdin-filename names');
  if (io.stdinIsTTY) throw new UsageError('--stdin-filename reads the doc from stdin; pipe one in');
  return { ...io, stdinName: as };
}

/** Read one input: { name, text } or { name, failure: { kind: 'read', message } }. A doc on stdin is named as stdinLabel names it. */
export async function read(file, io) {
  const name = file === '-' ? stdinLabel(io) : shown(file);
  try {
    const text = file === '-' ? await io.readStdin() : readUtf8(file);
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
  if (!markdown || !isNote(file === '-' ? (io.stdinName ?? file) : file)) return parseDoc(input.name, input.text);
  // Loaded here, as import.js reads this file.
  const { convert } = await import('./commands/import.js');
  const { doc, notices } = convert(input.text);
  return { name: input.name, doc, notices };
}

/** Parse a doc's text: { name, doc } or { name, failure: { kind: 'json', message, line?, column? } }. */
export function parseDoc(name, text) {
  const parsed = parseJson(text);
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
export async function renderHtml(doc, { headingIds = false, wikilink } = {}) {
  const missing = htmlMissing();
  if (missing) return { missing };
  const [react, fields, embeds] = await Promise.all([import('@portable-doc/react'), import('@portable-doc/react/field-blocks'), import('@portable-doc/react/embed')]);
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const html = react.renderPortableDocument(blocks, { blocks: { ...fields.fieldBlocks, ...embeds.embedBlocks() }, ...(headingIds ? { headingIds: true } : {}), ...(wikilink ? { wikilink } : {}) });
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

// The page's one script: follow the reader's light or dark setting.
const themeScript = `
const dark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => { document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'; };
theme();
dark.addEventListener('change', theme);
`;

// As preview's policy, but for a file: only the theme script runs (by its hash), inline styles apply,
// and the page loads nothing but the doc's own media.
export const standalonePolicy = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(themeScript).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

/**
 * One whole HTML page around `body`, the stylesheet inline, that opens offline in any browser:
 * light or dark as the reader's system asks; `lang` (en when not given) and `dir` go on <html>.
 */
export const standalonePage = ({ title, css, body, lang = 'en', dir, head = '' }) => `<!doctype html>
<html lang="${escHtml(lang)}"${dir ? ` dir="${escHtml(dir)}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${standalonePolicy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escHtml(title)}</title>
${head ? `${head}\n` : ''}<style>
${String(css).replace(/<\/(style)/gi, '<\\/$1')}
</style>
<style>
body { margin: 0; padding: 2rem 1rem; background: Canvas; color: CanvasText; }
main { max-width: 48rem; margin: 0 auto; }
</style>
<script>${themeScript}</script>
</head>
<body>
<main>
${body}</main>
</body>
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
