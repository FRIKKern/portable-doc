// SPDX-License-Identifier: Apache-2.0
// fromFountain: a Fountain screenplay (.fountain, .spmd) as a doc. Read block by block:
//   Title: Credit: Author: Draft date: ...   the title page atop the script: the doc's title and meta
//   # ## ###                                  sections: headings
//   = words                                   a synopsis: a callout of tone note
//   INT. EXT. EST. INT./EXT. I/E, or .FORCED  scene headings, one level below the deepest section so far
//   NAME (V.O.) or @Name, then its lines      a character's dialogue: a quote whose first line is the name,
//                                             each (parenthetical) line in italics; a line "— name" alone
//                                             after it, as toFountain writes a cite, is its cite
//   CUT TO: (uppercase, ending TO:), or >x    transitions: paragraphs
//   !forced action, any other lines           action: paragraphs, line breaks kept, each line's leading ! dropped
//   *i* **b** ***both*** _u_                  em, strong, both, underline
//   ===                                       a page break: a divider
//   [[notes]] /* boneyard */                  left out, one notice each; [\u200b[ and ]\u200b], as toFountain
//                                             writes brackets in a doc's words, read as [[ and ]], and
//                                             /\u200b* and *\u200b/ as /* and */
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run
// and every note or boneyard dropped as it is read; where the work passes the budget the rest is one plain
// paragraph with the budget's notice. Each closer is searched for once from where the last search stopped,
// past any sign a \ makes literal, so *a\*b* is one em around a*b, as toFountain writes it.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { budgetNotice, meterFor } from './import-work.js';
import { importMeta } from './import-meta.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const KEY = /^([A-Za-z][A-Za-z ]*):[ \t]*(.*)$/;
const MORE = /^(?:\t| {3,})/;
const SECTION = /^(#{1,6})[ \t]*(.*)$/;
const SCENE = /^(?:INT\.?\/EXT|INT|EXT|EST|I\/E)[. ]/i;
const BREAK = /^={3,}[ \t]*$/;
// The line toFountain writes after a dialogue for its cite: "— name", a ! before it when the name is in capitals.
const CITE = /^!?—[ \t]+(\S.*)$/;
const UPPER = /\p{Lu}/u;
const LOWER = /\p{Ll}/u;
const KEYS = { title: 'title', credit: 'credit', author: 'author', authors: 'author', source: 'source', 'draft date': 'date', date: 'date' };

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' ? n.value : plain(n.children ?? []))).join('');
const upper = (s) => UPPER.test(s) && !LOWER.test(s);
// A scene heading without its #1A# scene number; string steps, so a long run of spaces costs one pass.
function unnumbered(s) {
  const at = s.endsWith('#') ? s.lastIndexOf('#', s.length - 2) : -1;
  return at > 0 && !/\s/.test(s.slice(at + 1, -1)) ? s.slice(0, at).trimEnd() : s;
}
// A cue's name: the @ that forces it and the ^ of dual dialogue dropped, its extensions kept.
const cueName = (s) => (s.endsWith('^') ? s.slice(0, -1).trimEnd() : s).replace(/^@/, '');

// Whether the [[ or ]] at `at` starts on the bracket that ends a pair toFountain escaped (zero-width spaces, then
// the same bracket, before it) and the same bracket follows it, so the note's own [[ or ]] is the one after:
// [\u200b[[[ opens at its last [[, ]\u200b]]] closes at its last ]], and ]\u200b]] still closes at its ]].
// Each check walks back over the spaces just before one bracket, so the checks of a whole scan stay linear.
function escapedAt(s, at) {
  if (s[at + 2] !== s[at]) return false;
  let i = at - 1;
  if (s[i] !== '\u200b') return false;
  while (s[i] === '\u200b') i--;
  return s[i] === s[at];
}

/** A Fountain screenplay as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromFountain(fountain, limits) {
  const meter = meterFor(limits);
  let src = (typeof fountain === 'string' ? fountain : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const notices = [];

  // Boneyards, then notes, cut from the text; each closer searched once from the last opener.
  for (const [open, shut, code, what] of [
    ['/*', '*/', 'fountain_boneyard_dropped', 'a /* boneyard */ is text the writer set aside'],
    ['[[', ']]', 'fountain_notes_dropped', 'a [[note]] is for the writers, not the script'],
  ]) {
    const kept = [];
    let from = 0;
    let count = 0;
    let first = -1;
    const brackets = open === '[[';
    for (let at = src.indexOf(open); at !== -1; at = src.indexOf(open, from)) {
      // A [ that ends toFountain's [\u200b[ is the doc's own, so no note opens there; likewise for ]\u200b].
      while (brackets && at !== -1 && escapedAt(src, at)) at = src.indexOf(open, at + 1);
      if (at === -1) break;
      let end = src.indexOf(shut, at + open.length);
      while (brackets && end !== -1 && escapedAt(src, end)) end = src.indexOf(shut, end + 1);
      if (end === -1 || !meter.spend(end + shut.length - from)) break;
      kept.push(src.slice(from, at));
      if (first === -1) first = kept.join('').split('\n').length;
      count++;
      from = end + shut.length;
    }
    if (!count) continue;
    src = kept.join('') + src.slice(from);
    notices.push({ code, importer: 'fountain', path: '', line: first, count, fix: `${what}; it is left out of the doc` });
  }
  // The zero-width space toFountain writes after a [ or ] that the same bracket follows, past any more, taken
  // out once the notes are cut: a [[ in the doc's words reads back as [[, and its own zero-width spaces stay.
  src = src.replace(/([[\]])\u200b(?=\u200b*\1)/g, '$1');
  // Likewise the one toFountain writes between a / and a * side by side, so no /* or */ it wrote is a boneyard.
  src = src.replace(/\*\u200b(?=\u200b*\/)/g, '*').replace(/\/\u200b(?=\u200b*\*)/g, '/');

  const all = src.split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const own = (b) => blocks.push(b);

  // Inline nodes of `s`: *em*, **strong**, ***both***, _underline_, a \ before a mark its character.
  function inline(s, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    // The characters a \ makes literal, read left to right as the loop below reads them: none closes a mark.
    const escaped = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) if (s[i] === '\\' && '*_\\'.includes(s[i + 1] ?? ' ')) escaped[++i] = 1;
    const found = new Map();
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        for (at = s.indexOf(m, from); at !== -1 && escaped[at]; ) at = s.indexOf(m, at + 1);
        found.set(m, at);
      }
      return at;
    };
    const out = [];
    let from = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '\\' && '*_\\'.includes(s[i + 1] ?? ' ')) {
        out.push(text(s.slice(from, i)));
        from = ++i;
        continue;
      }
      if (c !== '*' && c !== '_') continue;
      let run = 1;
      while (c === '*' && run < 3 && s[i + run] === '*') run++;
      const m = c.repeat(run);
      const end = closer(m, i + run);
      if (end === -1 || end === i + run) {
        i += run - 1;
        continue;
      }
      const kids = merge(inline(s.slice(i + run, end), depth + 1));
      const node = c === '_' ? { type: 'underline', children: kids } : run === 1 ? { type: 'em', children: kids } : run === 2 ? { type: 'strong', children: kids } : { type: 'strong', children: [{ type: 'em', children: kids }] };
      out.push(text(s.slice(from, i)), node);
      from = end + run;
      i = from - 1;
    }
    out.push(text(s.slice(from)));
    return merge(out);
  }
  // Lines read one by one, a "\n" between them.
  const lines = (ls, each = inline) => merge(ls.flatMap((l, i) => (i ? [text('\n'), ...each(l)] : each(l))));

  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend(2 * (all[charged].length + 2));
    return !meter.over;
  };

  // The title page: Key: value lines atop the script, a value going on over indented lines.
  let k = 0;
  const page = [];
  if (KEY.test(all[0] ?? '')) {
    for (; k < all.length && pay(k) && !BLANK.test(all[k]); k++) {
      const m = KEY.exec(all[k]);
      if (m && !MORE.test(all[k])) page.push({ key: m[1].trim().toLowerCase(), values: m[2].trim() ? [m[2].trim()] : [] });
      else if (page.length) page.at(-1).values.push(all[k].trim());
    }
  }
  const meta = {};
  let title;
  for (const { key, values } of page) {
    const words = values.map((v) => plain(inline(v)).trim()).filter(Boolean);
    if (!words.length) continue;
    const name = Object.hasOwn(KEYS, key) ? KEYS[key] : key.replace(/\s+/g, '_');
    if (name === 'title') title = words.join(' ');
    else meta[name] = name === 'author' && words.length > 1 ? words : words.join(name === 'contact' ? '\n' : ' ');
  }

  let deepest = 0;
  let cut = null;
  for (; k < all.length;) {
    if (!pay(k)) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] });
      cut = budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, k + 1, all.length - k);
      break;
    }
    const l = all[k];
    const t = l.trim();
    const next = all[k + 1];
    let m;
    if (BLANK.test(l)) k++;
    else if (BREAK.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if ((m = SECTION.exec(l))) {
      deepest = Math.max(deepest, m[1].length);
      const content = inline(m[2].trim());
      if (content.length) own({ type: 'heading', level: m[1].length, content });
      k++;
    } else if (l.startsWith('=')) {
      const content = inline(l.slice(1).trim());
      if (content.length) own({ type: 'callout', tone: 'note', content });
      k++;
    } else if ((l.startsWith('.') && !l.startsWith('..')) || SCENE.test(l)) {
      const content = inline(unnumbered(t.replace(/^\./, '')).trim());
      if (content.length) own({ type: 'heading', level: Math.min(6, deepest + 1), content });
      k++;
    } else if ((t.startsWith('>') && !t.endsWith('<')) || (upper(t) && t.endsWith('TO:') && !t.startsWith('@'))) {
      own({ type: 'paragraph', content: inline(t.replace(/^>[ \t]*/, '')) });
      k++;
    } else if ((t.startsWith('@') || (upper(t) && !t.startsWith('!'))) && next !== undefined && !BLANK.test(next)) {
      // A cue: the name, then its lines to a blank line.
      const said = [];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]); k++) said.push(all[k].trim());
      const line = (d) => (/^\(.*\)$/.test(d) ? [{ type: 'em', children: inline(d) }] : inline(d));
      const quote = { type: 'quote', content: merge([text(cueName(t)), text('\n'), ...lines(said, line)]) };
      own(quote);
      // One blank line, then "— name" alone before a blank line or the end: the dialogue's cite, read once.
      const by = k + 1 < all.length && BLANK.test(all[k]) && (all[k + 2] === undefined || BLANK.test(all[k + 2])) ? CITE.exec(all[k + 1].trim()) : null;
      if (by && pay(k + 1)) {
        const cite = plain(inline(by[1])).trim() || by[1];
        // Past the budget the line is no cite: the loop's next pay cuts there, its words kept, with the notice.
        if (!meter.over) {
          quote.cite = cite;
          k += 2;
        }
      }
    } else {
      // Each line's one leading ! is its force, as toFountain writes it before any line that reads as syntax.
      const action = [l];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !BREAK.test(all[k]) && !SECTION.test(all[k]); k++) action.push(all[k]);
      const content = lines(action.map((a) => (a.startsWith('!') ? a.slice(1) : a).trimEnd()));
      if (content.length) own({ type: 'paragraph', content });
    }
  }
  if (cut) notices.push(cut);
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices };
}
