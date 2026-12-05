// The link picker (Ctrl+K on words selected in the preview): the doc's #anchors, an open folder's docs and headings from
// its search index, a typed http(s) address (never fetched), fuzzy ranked; Enter links the words as one JSON edit.
import { fold } from '../../packages/mcp/find.js';
import { anchors } from '../../packages/cli/anchors.js';
import { hrefTo, POSIX } from '../../packages/cli/move-section-core.js';
import { parseJson, rangeOfPointer } from './parse.js';

export const SHOWN_PICKS = 50; // how many picks the list shows

const plain = (text) => fold(String(text)).folded.toLowerCase().replace(/\s+/g, ' ').trim();
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const step = (key) => `/${String(key).replace(/~/g, '~0').replace(/\//g, '~1')}`;

/** Every link target, [{ kind, label, detail, href }]: the doc's headings (headingsOf's `outline`), then with
 * folderIndex's `index` and the open doc's path `open` each other doc (titled by its first heading) and its headings. */
export function linkTargets({ outline = [], index = null, open = null } = {}) {
  const names = anchors(outline);
  const out = outline.map((h, i) => ({ kind: 'heading', label: h.text === '' ? '(no text)' : h.text, detail: `#${names[i]}`, href: `#${names[i]}` }));
  if (!index?.index || open === null) return out;
  const from = POSIX.dirname(`/${open}`);
  const docs = new Map();
  for (const { file, section } of index.index.entries()) {
    if (file === open) continue;
    if (!docs.has(file)) docs.set(file, { href: hrefTo(from, `/${file}`, './'), sections: [] });
    if (section.heading !== null) docs.get(file).sections.push(section);
  }
  for (const [file, { href, sections }] of docs) {
    out.push({ kind: 'doc', label: sections[0]?.heading || file, detail: href, href });
    for (const s of sections) out.push({ kind: 'heading', label: s.heading || '(no text)', detail: `${href}#${s.anchor}`, href: `${href}#${s.anchor}` });
  }
  return out;
}

// How well `typed` matches `text`, both plain: the whole text best, then a part of it (earlier better),
// then its letters in order (fewer gaps better); null for no match.
function score(text, typed) {
  if (text === typed) return 3000;
  const at = text.indexOf(typed);
  if (at !== -1) return 2000 - Math.min(at, 999);
  let [gaps, from] = [0, 0];
  for (const ch of typed) {
    const found = text.indexOf(ch, from);
    if (found === -1) return null;
    gaps += found === from ? 0 : 1;
    from = found + 1;
  }
  return 1000 - Math.min(gaps, 999);
}

const ADDRESS = /^https?:\/\/[^\s/?#]+\S*$/i;

/** The picks for `typed`, best first, at most SHOWN_PICKS: a typed http(s) address as an external link, then
 * the targets whose label (or, a little lower, address) matches, ties in order. */
export function rankTargets(targets, typed) {
  const raw = String(typed ?? '').trim();
  const want = plain(raw);
  const ranked = [];
  targets.forEach((t, order) => {
    const byHref = want === '' ? null : score(plain(t.href), want);
    const best = (want === '' ? 0 : score(plain(t.label), want)) ?? (byHref === null ? null : byHref - 500);
    if (best !== null) ranked.push({ t, best, order });
  });
  ranked.sort((a, b) => b.best - a.best || a.order - b.order);
  const picks = ranked.map((r) => r.t);
  if (ADDRESS.test(raw)) picks.unshift({ kind: 'address', label: raw, detail: 'external link, not fetched', href: raw });
  return picks.slice(0, SHOWN_PICKS);
}

// Every list of text spans under `value` at `pointer`, in document order: [{ pointer, spans }].
function spanLists(value, pointer, out = []) {
  if (Array.isArray(value)) {
    if (value.some(Boolean) && value.every((s) => isMap(s) && s.type === 'text' && typeof s.value === 'string')) out.push({ pointer, spans: value });
    else value.forEach((v, i) => spanLists(v, pointer + step(i), out));
  } else if (isMap(value)) for (const [k, v] of Object.entries(value)) spanLists(v, pointer + step(k), out);
  return out;
}

/** `spans` with the text from..to given `change(marks)` as its marks: spans cut where it starts and ends, the
 * parts outside kept as they were. A part left with no marks has no marks key. */
export function remarked(spans, from, to, change) {
  const out = [];
  let at = 0;
  for (const span of spans) {
    const end = at + span.value.length;
    const cuts = [at, Math.min(Math.max(from, at), end), Math.min(Math.max(to, at), end), end];
    for (const k of [0, 1, 2]) {
      const value = span.value.slice(cuts[k] - at, cuts[k + 1] - at);
      if (value === '') continue;
      const piece = { ...span, value };
      if (k === 1) {
        const marks = change(span.marks ?? []);
        if (marks.length) piece.marks = marks;
        else delete piece.marks;
      }
      out.push(piece);
    }
    at = end;
  }
  return out;
}

/** The spans laid out as `old` (their text before) was: on one line, or one span a line at its indent. */
export function laidOut(old, spans) {
  if (!old.includes('\n')) return JSON.stringify(spans);
  const inner = /^\[\s*?\n([ \t]*)/.exec(old)?.[1] ?? '  ';
  const close = /\n([ \t]*)\]$/.exec(old)?.[1] ?? '';
  return `[\n${spans.map((s) => inner + JSON.stringify(s)).join(',\n')}\n${close}]`;
}

/** Where `words`, selected in top-level block `block` at text offset `offset` of the JSON `text`, are: their nearest
 * place in one span list, { kind, spans, at, start, end, old } (kind the block's type, start..end the list's range in `text`), or { error }. */
export function wordsIn(text, { block, words, offset = 0 }) {
  const parsed = parseJson(text);
  if (!parsed.ok) return { error: 'the JSON does not parse' };
  const root = Array.isArray(parsed.value) ? '' : '/blocks';
  const blocks = Array.isArray(parsed.value) ? parsed.value : parsed.value?.blocks;
  if (!Array.isArray(blocks) || !isMap(blocks[block])) return { error: 'that block is gone' };
  if (String(words ?? '').trim() === '') return { error: 'no words are selected' };
  let best = null;
  let base = 0;
  for (const list of spanLists(blocks[block], `${root}/${block}`)) {
    const joined = list.spans.map((s) => s.value).join('');
    for (let at = joined.indexOf(words); at !== -1; at = joined.indexOf(words, at + 1)) {
      const off = Math.abs(base + at - offset);
      if (best === null || off < best.off) best = { off, list, at };
    }
    base += joined.length;
  }
  if (best === null) return { error: 'the selected words are not in one paragraph or item of that block' };
  const range = rangeOfPointer(text, best.list.pointer);
  return { kind: blocks[block].type, spans: best.list.spans, at: best.at, start: range.start, end: range.end, old: text.slice(range.start, range.end) };
}

/** The edit of the JSON `text` that links `words`, selected in top-level block `block` at text offset `offset`, to
 * `href`: { start, end, text }, one range so one Undo step, or { error }; each part keeps its marks, an old link replaced. */
export function linkEdit(text, { block, words, offset = 0, href }) {
  const found = wordsIn(text, { block, words, offset });
  if (found.error) return found;
  const spans = remarked(found.spans, found.at, found.at + words.length, (marks) => [...marks.filter((m) => m?.type !== 'link'), { type: 'link', href }]);
  return { start: found.start, end: found.end, text: laidOut(found.old, spans) };
}
