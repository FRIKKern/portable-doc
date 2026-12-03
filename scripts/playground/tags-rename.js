// The Tags panel's Rename…: a tag renamed in every doc of an Open folder, in meta.tags (deduplicated) and #tag
// nodes, nested tags with it (ops/oncall follows ops), with the rewrite portable-doc tags --rename uses (its own
// retag, bundled, not copied). One step across every doc it changed, so undoRename takes it all back; a doc that
// would not validate after the rename is left as it is and named. Plain functions on a plain folder, so the tests
// run them without a browser.
import { validate } from '@portable-doc/validate';
import { lossyAt } from '../../packages/cli/json.js';
import { retag, tagsOf } from '../../packages/cli/tags-core.js';
import { edit, problemsOf } from './folder.js';

const isDoc = (v) => Array.isArray(v) || (typeof v === 'object' && v !== null && Array.isArray(v.blocks));
const under = (tag, old) => tag === old || tag.startsWith(`${old}/`);
// `folder` with doc i's text now texts.get(i); `past` gives that doc's undo steps then (its own Undo in this doc steps back too).
const withTexts = (folder, texts, past) => ({ ...folder, docs: folder.docs.map((d, i) => (texts.has(i) ? { ...d, text: texts.get(i), past: past(d, i), problems: problemsOf(texts.get(i)) } : d)) });
const n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;

/**
 * Rename the tag `from` to `to` (a leading # dropped) in every doc of `folder`, the editor holding `text`:
 * { folder, text, message, merged, left } with `text` the open doc's text now, `merged` the tags it renamed into
 * that docs used already, `left` the docs left as they were, and `folder.lastRename` the step undoRename takes
 * back; else { error } and nothing changes.
 */
export function renameTag(folder, from, to, text) {
  const [old, now] = [from, to].map((t) => (typeof t === 'string' ? t.trim().replace(/^#/, '') : ''));
  if (old === '' || now === '') return { error: 'name the tag and its new name' };
  if (old === now) return { error: 'the old and new tags are the same' };
  const settled = edit(folder, text);
  const used = new Set();
  const docs = [];
  for (const [i, d] of settled.docs.entries()) {
    let doc;
    try {
      doc = JSON.parse(d.text);
    } catch {}
    if (!isDoc(doc)) continue;
    for (const { tag } of tagsOf(doc)) used.add(tag);
    docs.push({ i, doc });
  }
  const merged = [...used].filter((t) => under(t, old)).map((t) => now + t.slice(old.length)).filter((t) => used.has(t));
  const texts = new Map();
  const left = [];
  for (const { i, doc } of docs) {
    if (!retag(doc, old, now).length) continue;
    const { path, text: was } = settled.docs[i];
    const checked = validate(doc);
    const lossy = checked.ok ? lossyAt(was.replace(/^\uFEFF/, '')) : null;
    if (!checked.ok) left.push(`${path} (it would not validate: ${checked.errors[0].message})`);
    else if (lossy) left.push(`${path} (a rewrite would change a value at line ${lossy.line}, column ${lossy.column})`);
    else texts.set(i, `${JSON.stringify(doc, null, 2)}\n`);
  }
  if (!texts.size) return { error: left.length ? `nothing renamed: left ${left.join(', ')}` : `no doc in the folder uses #${old}` };
  const before = new Map([...texts.keys()].map((i) => [i, settled.docs[i].text]));
  const next = { ...withTexts(settled, texts, (d) => [...d.past, d.text].slice(-100)), lastRename: { before, after: texts } };
  const said = [
    `Renamed #${old} to #${now} in ${n(texts.size, 'doc')}`,
    merged.length ? `; merged into ${merged.map((t) => `#${t}`).join(', ')}, used already` : '',
    '.',
    left.length ? ` Left as ${left.length === 1 ? 'it is' : 'they are'}: ${left.join(', ')}.` : '',
  ];
  return { folder: next, text: next.docs[next.open].text, message: said.join(''), merged, left };
}

/** The last rename taken back in every doc it changed: { folder, text }, or null when there is none or one of those docs was edited since. */
export function undoRename(folder) {
  const step = folder.lastRename;
  if (!step || [...step.after].some(([i, t]) => folder.docs[i]?.text !== t)) return null;
  const back = { ...withTexts(folder, step.before, (d, i) => (d.past.at(-1) === step.before.get(i) ? d.past.slice(0, -1) : d.past)), lastRename: null };
  return { folder: back, text: back.docs[back.open].text };
}
