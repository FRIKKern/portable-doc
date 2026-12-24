// The playground's Open folder: every doc of a folder (or of several dropped files) in a file list beside
// the editor, each with its own text, undo steps and Check count, links between them followed in the
// preview, and Download all as one zip. Plain functions on a plain folder, so the tests run them without a browser.
import { anchors } from '../../packages/cli/anchors.js';
import { firstThree, folderKind, leftOut } from '../../packages/cli/left-out.js';
import { checkTabOf } from './check.js';
import { zipBytes, deflateRaw } from './epub.js';
import { fileTypeOf } from './file-types.js';
import { headingsOf } from './outline.js';
import { overCap } from './share.js';
import { WAYS_IN } from './ways-in.js';

export const MAX_FOLDER_FILES = 500;
export const MAX_FOLDER_BYTES = 20_000_000;
const MAX_UNDO = 100;

/** The Check tab's problem count for a doc's `text`: its rows, or 1 when the text is not JSON. */
export function problemsOf(text) {
  try {
    const checked = checkTabOf(JSON.parse(text));
    return checked.tooBig ? 1 : checked.rows.length;
  } catch {
    return 1;
  }
}

// A file's path in the folder: its path under the folder picked, else its name (a dropped file).
const pathOf = (file) => (file.webkitRelativePath ? file.webkitRelativePath.split('/').slice(1).join('/') : file.name);
const files = (n) => `${n} ${n === 1 ? 'file' : 'files'}`;

// An importer that does not read a file (a .env, a config it cannot take) gives a doc with none of its words, and a notice of this kind.
const saysNotRead = ({ notes }) => notes?.notices.some(({ code }) => code.endsWith('_refused')) === true;

/**
 * The folder of `list` (Files, or anything with name, size and text()): { docs, open, message }, each doc
 * { path, text, base, past, problems } in path order, read as Open file reads one (WAYS_IN.file), so a
 * non-JSON doc is imported. Only endings the file-types table opens are read; at most `maxFiles` files and
 * `maxBytes` in all. `message` names what was left out, those never looked at too (left-out.js), or is ''.
 */
export async function readFolder(list, { maxFiles = MAX_FOLDER_FILES, maxBytes = MAX_FOLDER_BYTES } = {}) {
  const sorted = [...list]
    .map((file) => ({ file, path: pathOf(file) }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const isRead = ({ path }) => fileTypeOf(path) && !fileTypeOf(path).cli;
  const all = sorted.filter(isRead);
  // A hidden folder with no file that is looked at is counted, not named.
  const hiddenOf = (path) => {
    const parts = path.split('/').slice(0, -1);
    const at = parts.findIndex((part) => folderKind(part) !== '');
    return at >= 0 && folderKind(parts[at]) === 'hidden' ? parts.slice(0, at + 1).join('/') : undefined;
  };
  const looked = new Set(all.map(({ path }) => hiddenOf(path)));
  const hidden = new Set();
  const others = sorted.filter((one) => !isRead(one)).map(({ path }) => path).filter((path) => {
    const at = hiddenOf(path);
    if (at === undefined || looked.has(at)) return true;
    hidden.add(at);
    return false;
  });
  const left = leftOut(others, undefined, { hidden: hidden.size });
  const docs = [];
  const past = { count: all.slice(maxFiles).map(({ path }) => path), bytes: [], unread: [], refused: [] };
  let bytes = 0;
  for (const { file, path } of all.slice(0, maxFiles)) {
    if (overCap(bytes + (file.size ?? 0), maxBytes)) past.bytes.push(path);
    else {
      const taken = await WAYS_IN.file(file, path);
      // What is not read counts toward the size, as it would if it were.
      const unread = taken.unread || saysNotRead(taken);
      if (unread) bytes += file.size ?? 0;
      if (unread || taken.error) past[unread ? 'unread' : 'refused'].push(path);
      else {
        bytes += file.size ?? 0;
        docs.push({ path, text: taken.text, base: taken.text, past: [], problems: problemsOf(taken.text) });
      }
    }
  }
  const said = [
    past.count.length ? `${files(past.count.length)} past the ${maxFiles}-file limit (${firstThree(past.count)})` : '',
    past.bytes.length ? `${files(past.bytes.length)} past ${maxBytes / 1_000_000} MB in all (${firstThree(past.bytes)})` : '',
    past.unread.length ? `${files(past.unread.length)} that ${past.unread.length === 1 ? 'is' : 'are'} not read here, such as settings, keys or data (${firstThree(past.unread)})` : '',
    past.refused.length ? `${files(past.refused.length)} too big or not readable (${firstThree(past.refused)})` : '',
    left.said,
  ].filter(Boolean);
  // Open file does not offer an ending that is not read; a file dropped on the editor is taken whatever its name.
  const todo = [
    left.named ? ' Drop one alone on the editor to read it, or to see why it is not read.' : past.unread.length ? ' Open one alone to see why, and what to do.' : '',
    past.count.length || past.bytes.length ? ' Open those past the limit as a folder of their own.' : '',
  ].join('');
  return { docs, open: 0, message: said.length ? `Left out ${said.join('; ')}.${todo}` : '' };
}

/** What the status says once a folder is `read` (readFolder): how many docs it gave, or that it gave none, then its message. */
export function readSaid({ docs, message }) {
  if (docs.length) return `Opened ${docs.length} ${docs.length === 1 ? 'doc' : 'docs'} from the folder.${message ? ` ${message}` : ''}`;
  return message ? `No file in the folder was opened. ${message}` : 'The folder holds no doc the playground opens.';
}

/** `folder` with its open doc's text now `text`: the text it held kept as an undo step, and counted again. */
export function edit(folder, text) {
  const doc = folder.docs[folder.open];
  if (!doc || doc.text === text) return folder;
  const next = { ...doc, text, past: [...doc.past, doc.text].slice(-MAX_UNDO), problems: problemsOf(text) };
  return { ...folder, docs: folder.docs.map((d, i) => (i === folder.open ? next : d)) };
}

/** `folder` with doc `index` open, the open doc first keeping `text`, the editor's text now. */
export const switchTo = (folder, index, text) => ({ ...edit(folder, text), open: index });

/**
 * One undo step in the open doc, the editor holding `text`: { folder, text } with the text to show, or null
 * when there is none. A text the doc has not kept yet goes back to the last one kept.
 */
export function undoIn(folder, text) {
  const doc = folder.docs[folder.open];
  if (!doc) return null;
  if (doc.text !== text) return { folder, text: doc.text };
  if (!doc.past.length) return null;
  const back = { ...doc, text: doc.past.at(-1), past: doc.past.slice(0, -1), problems: problemsOf(doc.past.at(-1)) };
  return { folder: { ...folder, docs: folder.docs.map((d, i) => (i === folder.open ? back : d)) }, text: back.text };
}

/** `href`'s path resolved from the folder `from` is in: '' when it leaves the folder. */
export function resolve(from, href) {
  const parts = from.split('/').slice(0, -1);
  for (const part of href.split('/')) {
    if (part === '..') {
      if (!parts.length) return '';
      parts.pop();
    } else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}

const stem = (path) => path.replace(/(.)\.[^./]*$/, '$1');

/**
 * Where a preview link `href` leads in `folder`, read from the open doc: { index, heading } for a relative
 * link to one of its docs (by path, else by path with another ending, as an import keeps the name), heading
 * { id, text, path } for its #anchor, null when the doc has none; null for any other link.
 */
export function linkIn(folder, href) {
  if (typeof href !== 'string' || /^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(href)) return null;
  const [where, anchor = ''] = href.split('#', 2);
  let path;
  let name;
  try {
    path = resolve(folder.docs[folder.open]?.path ?? '', decodeURIComponent(where.split('?')[0]));
    name = decodeURIComponent(anchor);
  } catch {
    return null;
  }
  if (!path) return null;
  const exact = folder.docs.findIndex((d) => d.path === path);
  const index = exact >= 0 ? exact : folder.docs.findIndex((d) => stem(d.path) === stem(path));
  if (index < 0) return null;
  let heads = [];
  try {
    heads = headingsOf(JSON.parse(folder.docs[index].text));
  } catch {}
  const at = name ? anchors(heads).indexOf(name) : -1;
  return { index, heading: at < 0 ? null : { id: name, text: heads[at].text, path: heads[at].path } };
}

/** Download all: { name, type, text } with `text` a zip of every doc as JSON, each named by its path with a .json ending. */
export async function folderZip(folder, deflate = deflateRaw) {
  const taken = new Set();
  const entries = folder.docs.map((d) => {
    let name = `${stem(d.path)}.json`;
    for (let n = 2; taken.has(name); n++) name = `${stem(d.path)}-${n}.json`;
    taken.add(name);
    return { name, data: d.text };
  });
  return { name: 'docs.zip', type: 'application/zip', text: await zipBytes(entries, deflate) };
}
