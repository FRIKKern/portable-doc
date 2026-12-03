// The Open folder's Relink panel: one address (or, as a prefix, every address under it) or a whole domain moved
// in every doc of the folder, as portable-doc relink and relink --domain move them (their own moved and
// domainMove, bundled, not copied). relinkPlan lists each change first; relinkAcross makes them all as one step
// across the docs, so undoRelink takes it all back. Nothing is fetched, and a new address the renderers would
// refuse (javascript:, data:) is refused. Plain functions on a plain folder, so the tests run them without a browser.
import { validate } from '@portable-doc/validate';
import { safeImageUrl } from '../../packages/text/util.js';
import { lossyAt } from '../../packages/cli/json.js';
import { addresses } from '../../packages/cli/link-list.js';
import { isPrefix, moved } from '../../packages/cli/move-section-core.js';
import { checkHost, domainMove } from '../../packages/cli/relink-domain.js';
import { edit, problemsOf } from './folder.js';

const isDoc = (v) => Array.isArray(v) || (typeof v === 'object' && v !== null && Array.isArray(v.blocks));
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
// `folder` with doc i's text now texts.get(i); `past` gives that doc's undo steps then (its own Undo in this doc steps back too).
const withTexts = (folder, texts, past) => ({ ...folder, docs: folder.docs.map((d, i) => (texts.has(i) ? { ...d, text: texts.get(i), past: past(d, i), problems: problemsOf(texts.get(i)) } : d)) });
const n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;

/** The move `ask` ({ domain, prefix, from, to }) asks for: { move } from an address to its new one (null: not moved), else { error }. */
function moveFor(ask) {
  const [from, to] = [ask.from, ask.to].map((s) => (typeof s === 'string' ? s.trim() : ''));
  if (from === '' || to === '') return { error: ask.domain ? 'give the old host and the new one' : 'give the old address and the new one' };
  if (ask.domain) {
    try {
      checkHost(from, 'old');
      checkHost(to, 'new');
    } catch (e) {
      return { error: e.message.replace('--domain takes', 'a domain is') };
    }
    if (from.toLowerCase() === to.toLowerCase()) return { error: 'the old host and the new one are the same' };
    return { move: domainMove(from, to) };
  }
  if (from === to) return { error: 'the old address and the new one are the same' };
  if (safeImageUrl(to) === null) return { error: `${to} is not a safe address: a link may be http, https, mailto, tel, a path or a #name, not javascript: or data:` };
  if (ask.prefix && !(isPrefix(from) && isPrefix(to))) return { error: 'as a prefix, each address ends with / or is a whole scheme and host, such as https://docs.example' };
  return { move: (href) => moved(href, from, to, ask.prefix) };
}

/**
 * Every link `ask` would change in `folder`, the editor holding `text`: { rows: [{ index, file, path, from, to }] }
 * (index the doc's place in the folder, path the block's), with `settled` the folder holding `text`; else { error }.
 */
export function relinkPlan(folder, ask, text) {
  const { move, error } = moveFor(ask);
  if (error) return { error };
  const settled = edit(folder, text);
  const rows = [];
  for (const [index, d] of settled.docs.entries()) {
    let doc;
    try {
      doc = JSON.parse(d.text);
    } catch {}
    if (!isDoc(doc)) continue;
    for (const a of addresses(blocksOf(doc))) {
      const to = move(a.href);
      if (to !== null && to !== a.href) rows.push({ index, file: d.path, path: a.path, from: a.href, to });
    }
  }
  return { rows, settled };
}

/**
 * Make every change relinkPlan lists, as one step: { folder, text, message, rows, left } with `text` the open doc's
 * text now, `left` the docs left as they were (one that would not validate after it, or whose numbers a rewrite would
 * change) and `folder.lastRelink` the step undoRelink takes back; else { error } and nothing changes.
 */
export function relinkAcross(folder, ask, text) {
  const plan = relinkPlan(folder, ask, text);
  if (plan.error) return plan;
  const { move } = moveFor(ask);
  const { settled } = plan;
  const texts = new Map();
  const left = [];
  let count = 0;
  for (const index of new Set(plan.rows.map((r) => r.index))) {
    const was = settled.docs[index].text;
    const doc = JSON.parse(was);
    const places = addresses(blocksOf(doc)).map((a) => ({ ...a, to: move(a.href) })).filter((a) => a.to !== null && a.to !== a.href);
    for (const a of places) for (const set of a.sets) set(a.to);
    const checked = validate(doc);
    const lossy = checked.ok ? lossyAt(was.replace(/^\uFEFF/, '')) : null;
    if (!checked.ok) left.push(`${settled.docs[index].path} (it would not validate: ${checked.errors[0].message})`);
    else if (lossy) left.push(`${settled.docs[index].path} (a rewrite would change a value at line ${lossy.line}, column ${lossy.column})`);
    else {
      texts.set(index, `${JSON.stringify(doc, null, 2)}\n`);
      count += places.length;
    }
  }
  const what = ask.domain ? `on ${ask.from.trim()}` : `${ask.prefix ? 'under' : 'to'} ${ask.from.trim()}`;
  if (!texts.size) return { error: left.length ? `nothing relinked: left ${left.join(', ')}` : `no link in the folder is ${what}` };
  const before = new Map([...texts.keys()].map((i) => [i, settled.docs[i].text]));
  const next = { ...withTexts(settled, texts, (d) => [...d.past, d.text].slice(-100)), lastRelink: { before, after: texts } };
  const said = `Relinked ${n(count, 'link')} in ${n(texts.size, 'doc')}.${left.length ? ` Left as ${left.length === 1 ? 'it is' : 'they are'}: ${left.join(', ')}.` : ''}`;
  return { folder: next, text: next.docs[next.open].text, message: said, rows: plan.rows.filter((r) => texts.has(r.index)), left };
}

/** The last relink taken back in every doc it changed: { folder, text }, or null when there is none or one of those docs was edited since. */
export function undoRelink(folder) {
  const step = folder.lastRelink;
  if (!step || [...step.after].some(([i, t]) => folder.docs[i]?.text !== t)) return null;
  const back = { ...withTexts(folder, step.before, (d, i) => (d.past.at(-1) === step.before.get(i) ? d.past.slice(0, -1) : d.past)), lastRelink: null };
  return { folder: back, text: back.docs[back.open].text };
}
