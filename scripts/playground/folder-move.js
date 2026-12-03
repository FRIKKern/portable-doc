// The Open folder's Move to…: a top-level heading's section of the open doc moved to the end of another doc of
// the folder, as `portable-doc move-section` moves it (its own moveBlocks, bundled, not copied): clashing ids
// renamed and every #link to a moved block, in the doc it left and as ./from.json#name in the folder's other
// docs, rewritten. One step across every doc it changed, so undoMove takes it all back. Plain functions on a
// plain folder, so the tests run them without a browser.
import { validate } from '@portable-doc/validate';
import { lossyAt } from '../../packages/cli/json.js';
import { locate, moveBlocks } from '../../packages/cli/move-section-core.js';
import { edit, problemsOf } from './folder.js';

const isDoc = (v) => Array.isArray(v) || (typeof v === 'object' && v !== null && Array.isArray(v.blocks));
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
// `folder` with doc i's text now texts.get(i); `past` gives that doc's undo steps then (its own Undo in this doc steps back too).
const withTexts = (folder, texts, past) => ({ ...folder, docs: folder.docs.map((d, i) => (texts.has(i) ? { ...d, text: texts.get(i), past: past(d, i), problems: problemsOf(texts.get(i)) } : d)) });

/**
 * Move the section of the open doc's top-level heading at `path` (/blocks/n) to the end of doc `index`, the editor
 * holding `text`: { folder, text, message } with `text` the open doc's text now and `folder.lastMove` the step
 * undoMove takes back, else { error } and nothing changes. Every doc it changes must validate after the move.
 */
export function moveAcross(folder, path, index, text) {
  const settled = edit(folder, text);
  const [src, tgt] = [settled.docs[settled.open], settled.docs[index]];
  if (!tgt || index === settled.open) return { error: 'the section is in that doc already; pick another doc' };
  const docs = [];
  for (const [i, d] of settled.docs.entries()) {
    let doc;
    try {
      doc = JSON.parse(d.text);
    } catch {}
    if (!isDoc(doc) && (d === src || d === tgt)) return { error: `${d.path} is not a doc to move a section ${d === src ? 'from' : 'into'}` };
    if (isDoc(doc)) docs.push({ i, file: `/${d.path}`, doc });
  }
  const order = [docs.find((d) => d.i === settled.open), docs.find((d) => d.i === index), ...docs.filter((d) => d.i !== settled.open && d.i !== index)];
  const found = locate(blocksOf(order[0].doc), path.replace(/^\/(?=\d)/, '/blocks/'));
  if (found.from === undefined) return { error: 'only a top-level heading moves to another doc with its section' };
  const { cut, renamed, changed } = moveBlocks(order, found, undefined, tgt.path);
  const texts = new Map();
  for (const d of order.filter((o) => o.changed)) {
    const name = settled.docs[d.i].path;
    const checked = validate(d.doc);
    if (!checked.ok) return { error: `${name} would not validate after the move (${checked.errors[0].code} at ${checked.errors[0].path || '(root)'}: ${checked.errors[0].message}), so nothing was moved` };
    const lossy = lossyAt(settled.docs[d.i].text.replace(/^\uFEFF/, ''));
    if (lossy) return { error: `${name}: the move would change a value at line ${lossy.line}, column ${lossy.column}, so nothing was moved` };
    texts.set(d.i, `${JSON.stringify(d.doc, null, 2)}\n`);
  }
  const before = new Map([...texts.keys()].map((i) => [i, settled.docs[i].text]));
  const next = { ...withTexts(settled, texts, (d) => [...d.past, d.text].slice(-100)), lastMove: { before, after: texts } };
  const n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
  const message = `Moved ${n(cut.length, 'block')} to ${tgt.path}; ${n(renamed.length, 'id')} renamed, ${n(changed.length, 'link')} rewritten.`;
  return { folder: next, text: next.docs[next.open].text, message };
}

/** The last move taken back in every doc it changed: { folder, text }, or null when there is none or one of those docs was edited since. */
export function undoMove(folder) {
  const step = folder.lastMove;
  if (!step || [...step.after].some(([i, t]) => folder.docs[i]?.text !== t)) return null;
  const back = { ...withTexts(folder, step.before, (d, i) => (d.past.at(-1) === step.before.get(i) ? d.past.slice(0, -1) : d.past)), lastMove: null };
  return { folder: back, text: back.docs[back.open].text };
}
