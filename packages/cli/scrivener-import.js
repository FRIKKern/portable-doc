// SPDX-License-Identifier: Apache-2.0
// `import novel.scriv -o folder [--research]`: a Scrivener 3 project (a .scrivx binder, each item's files under
// Files/Data/<UUID>/). Its Draft folder, and with --research its Research folder, become folders of docs in binder
// order: a text item one doc (<slug of its title>.json, -2 for a clash) read from content.rtf by fromRtf, synopsis.txt
// as meta.description, its label and status as meta.label and meta.status, IncludeInCompile No as meta.compile false;
// a folder (or an item with children) a folder with an index.json listing its items. The Trash, snapshots and other
// kinds of item (PDFs, images) are not read. The binder's XML read and the walk over its items draw on one meter
// (import-work.js), each RTF on its own; a DOCTYPE is skipped and no entity expanded; only files inside the project
// are read, and nothing is fetched.

import fs from 'node:fs';
import path from 'node:path';
import { fromRtf, importMeta, meterFor } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { fileInside, leftOf } from './import-file.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** How many binder folders deep the import goes; deeper folders are left out. */
export const FOLDER_CAP = 32;
/** The largest binder, content.rtf or synopsis.txt read, in bytes. */
export const MAX_FILE = 64 * 1024 * 1024;
// What one tag, text run, item or file costs the binder's meter beyond its bytes (import-work.js CELL_WORK).
const ENTRY_WORK = 64;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const TAG = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
const ATTR = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const UUID = /^[0-9A-Za-z-]{1,64}$/;
const FOLDERS = new Set(['Folder', 'DraftFolder', 'ResearchFolder']);
const point = (n) => (n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd');
const decode = (s) => s.replace(/&(amp|lt|gt|quot|apos|#\d{1,7}|#x[0-9a-fA-F]{1,6});/g, (_, e) => ENTITY[e] ?? point(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
const safe = (name, or) => slug(name.slice(0, 200)).slice(0, 80).replace(/-+$/, '') || or;
const t = (value) => ({ type: 'text', value });

/** A folder whose name ends in .scriv holding a .scrivx binder. */
export function isScrivener(folder) {
  if (typeof folder !== 'string' || !/\.scriv[\\/]?$/i.test(folder) || !isFolder(folder)) return false;
  return binderFile(folder) !== undefined;
}

// The project's .scrivx file: the one named for the project, else the first there.
function binderFile(folder) {
  try {
    const meter = meterFor();
    const names = fs.readdirSync(folder, { withFileTypes: true }).filter((e) => meter.spend(ENTRY_WORK) && e.isFile() && /\.scrivx$/i.test(e.name)).map((e) => e.name);
    const own = `${path.basename(folder).replace(/\.scriv[\\/]?$/i, '')}.scrivx`;
    return names.includes(own) ? own : names.sort()[0];
  } catch {
    return undefined;
  }
}

/**
 * XML `text` as a tree of { name, attrs, children, text }, read step by step on `meter`: { root, cut }, `cut` true
 * where the work passed the budget (what was read before stays). Forgiving: a stray < is text, an end tag that
 * closes no open element is skipped. A DOCTYPE is skipped whole; only the five XML entities and character
 * references are decoded.
 */
export function readXml(text, meter) {
  const root = { name: '', attrs: {}, children: [], text: '' };
  const stack = [root];
  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    const end = lt < 0 ? text.length : lt;
    if (!meter.spend(ENTRY_WORK + end - i)) return { root, cut: true };
    if (end > i) stack.at(-1).text += decode(text.slice(i, end));
    if (lt < 0) break;
    const skip = (close, from = lt) => {
      const at = text.indexOf(close, from);
      const to = at < 0 ? text.length : at + close.length;
      return meter.spend(to - lt) ? to : -1;
    };
    let next;
    if (text.startsWith('<!--', lt)) next = skip('-->', lt + 4);
    else if (text.startsWith('<?', lt)) next = skip('?>');
    else if (text.startsWith('<![CDATA[', lt)) {
      next = skip(']]>');
      if (next >= 0) stack.at(-1).text += text.slice(lt + 9, Math.max(lt + 9, next - 3));
    } else if (text.startsWith('<!', lt)) {
      // A DOCTYPE (or any <!...>) is skipped whole, its internal subset [ ... ]> too; the search for [ stops at its >.
      const gt = text.indexOf('>', lt);
      const open = text.slice(lt, gt < 0 ? text.length : gt).indexOf('[');
      next = !meter.spend(gt < 0 ? text.length - lt : gt - lt) ? -1 : open >= 0 ? skip(']>', lt + open) : skip('>');
    } else {
      TAG.lastIndex = lt;
      const m = TAG.exec(text);
      if (!m) {
        // Not a tag: the < is text, charged with the run up to the next one.
        stack.at(-1).text += '<';
        i = lt + 1;
        continue;
      }
      const [whole, close, name, attrText, selfClosing] = m;
      if (!meter.spend(whole.length)) return { root, cut: true };
      if (close) {
        if (stack.length > 1 && stack.at(-1).name === name) stack.pop();
      } else {
        const attrs = {};
        for (const [, key, double, single] of attrText.matchAll(ATTR)) attrs[key] = decode(double ?? single);
        const node = { name, attrs, children: [], text: '' };
        stack.at(-1).children.push(node);
        if (!selfClosing) stack.push(node);
      }
      next = lt + whole.length;
    }
    if (next < 0) return { root, cut: true };
    i = next;
  }
  return { root, cut: false };
}

// The first child of `node` named `name`, each look charged on `meter`.
const child = (node, name, meter) => node?.children.find((c) => meter.spend(1) && c.name === name);
const words = (node) => (node?.text ?? '').replace(/\s+/g, ' ').trim();

const OWN_FILES = ['Files/version.txt', 'Files/search.indexes', 'Files/styles.xml', 'Files/binder.autosave', 'Files/binder.backup', 'Files/user.lock', 'Files/Data/docs.checksum', 'Settings/compile.xml', 'Settings/favorites.xml', 'Settings/recents.txt', 'Settings/ui-common.xml', 'Settings/ui.plist', 'QuickLook/Preview.html', 'QuickLook/Thumbnail.jpg'];

// A file of the project (at real path `root`) as bytes, or a notice why not: read through fileInside (import-file.js),
// so only a regular file inside the project with one name, never a FIFO, at most MAX_FILE bytes.
function readInside(root, rel, notices, opts, onRead) {
  const got = fileInside(root, rel, MAX_FILE, opts);
  if (got) onRead?.(rel);
  if (got?.data) return got.data;
  if (got) notices.push({ code: 'scrivener_file_left_out', path: '', file: rel, fix: got.left ?? `it is over ${MAX_FILE} bytes` });
  return undefined;
}

/**
 * The Scrivener project `project` read as { docs: [{ file, doc, notices }], notices }, `file` each doc's path
 * under the -o folder (index.json for a folder), or { error: { kind, message } }. `limits` are the import's.
 */
export function readScrivener(project, { research = false, limits, onRead } = {}) {
  const name = binderFile(project);
  if (name === undefined) return { error: { kind: 'read', message: 'no .scrivx binder in the project' } };
  const notices = [];
  let home;
  try {
    home = fs.realpathSync(project);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  // The binder as every file the project holds, and not a symbolic link even to one inside it.
  const binderText = readInside(home, name, notices, { link: false }, onRead);
  if (binderText === undefined) return { error: { kind: 'read', message: notices[0] ? leftOf(name, notices[0].fix) : `cannot read ${name}` } };
  // What Scrivener keeps for itself beside the texts.
  for (const own of OWN_FILES) onRead?.(own);
  const meter = meterFor(limits);
  const { root, cut } = readXml(binderText.toString('utf8'), meter);
  const top = child(root, 'ScrivenerProject', meter);
  const named = (settings, list, item) => {
    const out = new Map();
    for (const c of child(child(top, settings, meter), list, meter)?.children ?? []) {
      if (!meter.spend(ENTRY_WORK)) break;
      if (c.name === item && c.attrs.ID !== '-1') out.set(c.attrs.ID, words(c));
    }
    return out;
  };
  const labels = named('LabelSettings', 'Labels', 'Label');
  const statuses = named('StatusSettings', 'StatusItems', 'Status');
  const roots = (child(top, 'Binder', meter)?.children ?? []).filter((c) => meter.spend(ENTRY_WORK) && c.name === 'BinderItem');
  const wanted = roots.filter((c) => c.attrs.Type === 'DraftFolder' || (research && c.attrs.Type === 'ResearchFolder'));
  if (!wanted.some((c) => c.attrs.Type === 'DraftFolder')) return { error: { kind: 'read', message: 'the binder has no Draft folder' } };

  const docs = [];
  let deep = 0;
  const leftOut = new Map();
  let walkCut = false;
  // One item's own doc: its text read from content.rtf on its own meter, its binder title, synopsis and metadata.
  const docOf = (item, extra = []) => {
    const id = UUID.test(item.attrs.UUID ?? '') ? item.attrs.UUID : undefined;
    const own = [];
    const rtf = id === undefined ? undefined : readInside(home, path.join('Files', 'Data', id, 'content.rtf'), own, undefined, onRead);
    const read = rtf === undefined ? { doc: { blocks: [] }, notices: [] } : fromRtf(rtf.toString('utf8'), limits);
    const synopsis = id === undefined ? undefined : readInside(home, path.join('Files', 'Data', id, 'synopsis.txt'), own, undefined, onRead);
    const data = child(item, 'MetaData', meter);
    const label = labels.get(words(child(data, 'LabelID', meter)));
    const status = statuses.get(words(child(data, 'StatusID', meter)));
    const compile = words(child(data, 'IncludeInCompile', meter));
    const description = synopsis === undefined ? '' : synopsis.toString('utf8').replace(/\s+/g, ' ').trim();
    const meta = { ...read.doc.meta, ...(description ? { description } : {}), ...(label ? { label } : {}), ...(status ? { status } : {}), ...(/^no$/i.test(compile) ? { compile: false } : {}) };
    const title = words(child(item, 'Title', meter)) || read.doc.title;
    const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: [...read.doc.blocks, ...extra] });
    return { doc, notices: [...own, ...read.notices] };
  };

  const taken = new Set();
  const next = new Map();
  const queue = wanted.map((item) => ({ item, dir: unique(safe(words(child(item, 'Title', meter)), item.attrs.Type === 'DraftFolder' ? 'draft' : 'research'), taken, next), depth: 0 }));
  queue.reverse();
  while (queue.length) {
    const { item, dir, depth } = queue.pop();
    if (!meter.spend(ENTRY_WORK)) {
      walkCut = true;
      break;
    }
    const names = new Set(['index']);
    const counts = new Map();
    const links = [];
    const later = [];
    for (const c of child(item, 'Children', meter)?.children ?? []) {
      if (!meter.spend(ENTRY_WORK)) {
        walkCut = true;
        break;
      }
      if (c.name !== 'BinderItem') continue;
      const type = c.attrs.Type ?? '';
      const kids = (child(c, 'Children', meter)?.children ?? []).some((k) => meter.spend(1) && k.name === 'BinderItem');
      const title = words(child(c, 'Title', meter));
      if (!FOLDERS.has(type) && type !== 'Text') {
        leftOut.set(type || 'unknown', (leftOut.get(type || 'unknown') ?? 0) + 1);
        continue;
      }
      const base = unique(safe(title, 'untitled'), names, counts);
      if (FOLDERS.has(type) || kids) {
        if (depth + 1 >= FOLDER_CAP) {
          deep += 1;
          continue;
        }
        links.push({ title: title || base, href: `./${base}/index.json` });
        later.push({ item: c, dir: path.join(dir, base), depth: depth + 1 });
      } else {
        links.push({ title: title || base, href: `./${base}.json` });
        docs.push({ file: path.join(dir, `${base}.json`), ...docOf(c) });
      }
    }
    const list = links.length ? [{ type: 'list', ordered: false, items: links.map((l) => [{ type: 'link', href: l.href, children: [t(l.title)] }]) }] : [];
    docs.push({ file: path.join(dir, 'index.json'), ...docOf(item, list) });
    for (let k = later.length - 1; k >= 0; k--) queue.push(later[k]);
    if (walkCut) break;
  }
  if (cut || walkCut) notices.push({ code: meter.limits.notice, rule: 'budget', path: '', fix: `the binder is over the import's work budget of ${meter.limits.budget}; the items after the cut are left out` });
  if (deep) notices.push({ code: 'scrivener_too_deep', path: '', count: deep, fix: `folders more than ${FOLDER_CAP} deep are left out` });
  if (leftOut.size) notices.push({ code: 'scrivener_items_left_out', path: '', count: [...leftOut.values()].reduce((a, b) => a + b, 0), kinds: [...leftOut.keys()], fix: 'only text items and folders are read' });
  return { docs, notices };
}

/** `import novel.scriv -o folder [--research]`: 0, or 2 when the project cannot be read or a doc written. */
export function runScrivener(project, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Scrivener project needs -o naming a folder');
  const other = ['check', 'report', 'watch', 'notion', 'noNotion'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)} does not read a Scrivener project`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a Scrivener project');
  const fail = (error, out) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(project), ...(out ? { output: out } : {}), error }));
    else io.stderr(`${out ?? shown(project)}: ${error.message}\n`);
    return 2;
  };
  const got = readScrivener(project, { research: opts.research, onRead: io.onRead });
  if (got.error) return fail(got.error);
  const written = [];
  for (const d of got.docs) {
    if (opts.ids) withIds(d.doc, d.notices);
    const target = path.join(output, d.file);
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, jsonText(d.doc));
    } catch (error) {
      return fail({ kind: 'write', message: `cannot write: ${writeWords(error)}` }, shown(target));
    }
    written.push({ output: shown(target), notices: d.notices.map((n) => ({ ...n, page: d.file })) });
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(project), files: written, notices: got.notices }));
  else {
    io.stdout(written.map((d) => `${shown(project)} -> ${d.output}\n`).join(''));
    const all = [...got.notices, ...written.flatMap((d) => d.notices)];
    const lines = all.map((n) => `${shown(project)}${n.page ? `:${n.page}` : ''}${n.file ? `:${n.file}` : ''}: ${n.code} at ${n.path || '/'}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
