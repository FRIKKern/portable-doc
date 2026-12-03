// SPDX-License-Identifier: Apache-2.0
// `import note.textbundle` or `note.textpack`: a Bear, Ulysses or iA Writer note as one doc, the assets it
// names copied beside the doc as <doc>-assets/. Only the bundle's own files are read: a folder's regular
// files under it (a symlink is never followed), or a TextPack's entries, unzipped by zip.js under its caps.
// Every step is charged to the import's one work meter (packages/text/import-work.js), the parse too.

import fs from 'node:fs';
import path from 'node:path';
import { meterFor } from '../text/import-work.js';
import { convert, noticeLine } from './commands/import.js';
import { writeDataImages } from './data-images.js';
import { dotRelative } from './import-url.js';
import { addresses } from './link-list.js';
import { UsageError, jsonText, readWords, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';
import { unzip } from './zip.js';

export const isTextBundle = (file) => typeof file === 'string' && /\.(?:textbundle[\\/]?|textpack)$/i.test(file);

const TEXT_NAMES = ['text.md', 'text.markdown', 'text.txt'];
const MARKDOWN_TYPES = new Set(['net.daringfireball.markdown', 'public.plain-text', 'org.textbundle.markdown']);
const MAX_DEPTH = 16;
// What naming one file or address costs the meter, beside its name's bytes.
const STEP = 64;

// A zip entry's or folder file's bundle path, posix, or null when it would leave the bundle.
function own(name) {
  if (/^[/\\]|^[a-z]:/i.test(name) || name.includes('\\') || name.includes('\0')) return null;
  const at = path.posix.normalize(name).replace(/^\.\//, '');
  return at === '..' || at.startsWith('../') ? null : at;
}

// A regular file of the folder bundle `root` (its real path), or null: a symlink, or anything else, is not read.
function plainFile(root, at) {
  const file = path.join(root, at);
  try {
    const stat = fs.lstatSync(file);
    return stat.isFile() && path.relative(root, fs.realpathSync(file)).split(path.sep)[0] !== '..' ? file : null;
  } catch {
    return null;
  }
}

/** A folder bundle as { text, info, assets: Map<bundle path, () => Buffer> }; the assets/ walk stops when the meter is spent. */
function readFolder(folder, meter) {
  const root = fs.realpathSync(folder);
  const read = (at) => {
    const file = plainFile(root, at);
    return file && fs.readFileSync(file);
  };
  const assets = new Map();
  const walk = (at, depth) => {
    if (depth > MAX_DEPTH || !plainFolder(root, at)) return;
    for (const e of fs.readdirSync(path.join(root, at), { withFileTypes: true })) {
      const name = `${at}/${e.name}`;
      if (!meter.spend(STEP + name.length)) return;
      if (e.isDirectory()) walk(name, depth + 1);
      else if (e.isFile()) assets.set(name, () => read(name));
    }
  };
  walk('assets', 0);
  const textName = TEXT_NAMES.find((n) => plainFile(root, n));
  return { text: textName && read(textName), info: read('info.json'), assets };
}

const plainFolder = (root, at) => {
  try {
    return fs.lstatSync(path.join(root, at)).isDirectory();
  } catch {
    return false;
  }
};

/** A TextPack's bytes as readFolder gives a folder's; its entries may sit under one <name>.textbundle/ folder. */
function readPack(bytes, meter) {
  const entries = new Map();
  for (const e of unzip(bytes)) {
    if (!meter.spend(STEP + e.name.length)) break;
    const at = own(e.name);
    if (at !== null && !e.name.endsWith('/')) entries.set(at, e.data);
  }
  const top = [...entries.keys()].find((k) => /^[^/]+\.textbundle\/(?:text\.[a-z]+|info\.json)$/i.test(k))?.split('/')[0];
  const base = !TEXT_NAMES.some((n) => entries.has(n)) && top ? `${top}/` : '';
  const assets = new Map();
  for (const [k, data] of entries) if (k.startsWith(`${base}assets/`)) assets.set(k.slice(base.length), () => data);
  const textName = TEXT_NAMES.find((n) => entries.has(base + n));
  return { text: textName && entries.get(base + textName), info: entries.get(`${base}info.json`), assets };
}

// The bundle path a relative address names (its ?query and #fragment dropped), '' for one leaving the bundle, null for any other address.
function target(href) {
  if (/^(?:[a-z][a-z0-9+.-]*:|[/\\#?])/i.test(href)) return null;
  let at = href.replace(/[?#][\s\S]*$/, '');
  try {
    at = decodeURIComponent(at);
  } catch {}
  return own(at) ?? '';
}

/**
 * A bundle as { doc, notices, pictures } or { error }: its text.md read as a Markdown note is (front matter,
 * notices), info.json's creator as meta.app; each assets/ file the note names copied as <stem>-assets/<path>
 * (pictures, [{ name, data }]) and its address rewritten there; the rest left out with one notice.
 */
export function importTextBundle(file, { stem, ids = false, limits } = {}) {
  const meter = meterFor(limits);
  let bundle;
  try {
    bundle = /\.textpack$/i.test(file) ? readPack(fs.readFileSync(file), meter) : readFolder(file, meter);
  } catch (error) {
    return { error: error.code ? readWords(error) : error.message };
  }
  if (!bundle.text) return { error: `no ${TEXT_NAMES.slice(0, 2).join(' or ')} in the bundle` };
  let info = {};
  try {
    info = bundle.info && bundle.info.length <= 65536 ? JSON.parse(bundle.info.toString('utf8')) : {};
  } catch {}
  const text = bundle.text.toString('utf8');
  meter.spend(text.length);
  const read = convert(dotRelative(text), ids, false, false, meter);
  const { notices } = read;
  const app = [info?.creatorIdentifier, info?.creatorURL].find((v) => typeof v === 'string' && v.trim());
  const { title, meta, ...rest } = read.doc;
  const both = app && meta?.app === undefined ? { ...meta, app } : meta;
  const doc = { ...(title === undefined ? {} : { title }), ...(both === undefined ? {} : { meta: both }), ...rest };
  if (typeof info?.type === 'string' && !MARKDOWN_TYPES.has(info.type)) notices.push({ code: 'textbundle_type_read_as_markdown', path: '/blocks', fix: `info.json names ${info.type}; the note was read as Markdown` });
  const copied = new Map();
  for (const a of addresses(doc.blocks ?? [])) {
    if (!meter.spend(STEP + a.href.length)) {
      notices.push({ code: meter.limits.notice, rule: 'budget', path: a.path, fix: 'the addresses from here on were kept as written' });
      break;
    }
    const at = target(a.href);
    if (at === '') notices.push({ code: 'textbundle_outside_not_read', path: a.path, fix: `${a.href} is outside the bundle; kept as written, nothing read` });
    if (!at || !bundle.assets.has(at)) continue;
    if (!copied.has(at)) copied.set(at, `${stem}-assets/${at.slice('assets/'.length)}`);
    for (const set of a.sets) set(`./${copied.get(at)}`);
  }
  const pictures = [];
  for (const [at, name] of copied) {
    const data = bundle.assets.get(at)();
    if (data) pictures.push({ name, data });
  }
  const left = [...bundle.assets.keys()].filter((at) => !copied.has(at));
  if (left.length) notices.push({ code: 'textbundle_assets_left_out', path: '/blocks', count: left.length, fix: `the note names ${left.length === 1 ? 'it' : 'them'} nowhere: ${left.slice(0, 5).join(', ')}${left.length > 5 ? ', …' : ''}` });
  return { doc, notices, pictures };
}

/** `import note.textbundle -o doc.json` (or a .textpack): write the doc and its assets; 0, or 2 when the bundle cannot be read or a file written. */
export function runTextBundle(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a TextBundle or TextPack needs -o naming the doc to write');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a TextBundle`);
  if (sameFile(file, output)) throw new UsageError('-o would overwrite the input file');
  const fail = (said, error, extra = {}) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...extra, error }));
    else io.stderr(`${said}: ${error.message}\n`);
    return 2;
  };
  const got = importTextBundle(file, { stem: path.basename(output, path.extname(output)), ids: opts.ids });
  if (got.error) return fail(shown(file), { kind: 'read', message: got.error });
  try {
    fs.writeFileSync(output, jsonText(got.doc));
  } catch (error) {
    return fail(shown(output), { kind: 'write', message: `cannot write: ${writeWords(error)}` }, { output: shown(output) });
  }
  const error = writeDataImages(got.pictures, path.dirname(output));
  if (error) return fail(shown(output), error, { output: shown(output) });
  io.onNotices?.(got.notices);
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), output: shown(output), notices: got.notices }));
  else if (got.notices.length) io.stderr(got.notices.map((n) => noticeLine(shown(file), n)).join(''));
  return 0;
}
