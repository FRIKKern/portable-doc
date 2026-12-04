// SPDX-License-Identifier: Apache-2.0
// A slide deck written for Marp or Slidev (.md): one pass over the lines, each charged on the import's one
// meter (import-work.js), then each slide's Markdown read by readMarkdown on the same meter:
//   --- title, author, date ---      the doc's title and meta, through importMeta; any other key (marp,
//                                    theme, paginate, layout) styles the deck: one notice
//   ---                              a slide break, outside a code fence; each slide is a section: its
//                                    opening heading at level 2 (later ones at 3 or below), else Slide n
//   <!-- words -->                   presenter notes: an expandable titled Notes at the slide's end
//   <!-- _class: lead -->            a Marp directive, dropped: one notice for them all
//   --- layout: center ---           a Slidev slide's own front matter, dropped: one notice for them all
//   ![bg left](a.png)                a background image, kept as an image: one notice for them all
// Each slide break costs SLIDE_WORK, so a deck of empty slides runs out too. Where the meter runs out, the
// rest of the text is one plain paragraph with the budget notice. Nothing is fetched and no file is read.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';

/** The code of the one notice naming the Marp directives (comments and front matter keys) left out. */
export const MARP_DIRECTIVES_DROPPED = 'marp_directives_dropped';
/** The code of the one notice naming the Slidev front matter keys (the deck's and each slide's) left out. */
export const SLIDEV_FRONT_MATTER_DROPPED = 'slidev_front_matter_dropped';
/** The code of the one notice that slide backgrounds were kept as images. */
export const DECK_BACKGROUNDS_KEPT = 'deck_backgrounds_kept';
/** What one slide costs the meter past its lines: about what reading a short slide costs. */
export const SLIDE_WORK = 4096;

const BREAK = /^---[ \t]*$/;
const FENCE = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/;
const CLOSE = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/;
const COMMENT = /^[ \t]{0,3}<!--/;
const KEY = /^([A-Za-z_][\w-]*)[ \t]*:(?:[ \t]+(.*))?$/;
const NESTED = /^(?:[ \t]+\S|[ \t]*$)/;
const ITEM = /^[ \t]+-[ \t]+(?:name[ \t]*:[ \t]*)?([^:\n]+)$/;
// A background's keywords are short; the bound keeps a long line of ![bg from a scan per match.
const BG = /!\[bg(?=[\s\]])[^\]\n]{0,200}\]\(/g;
const DIRECTIVE = /^[ \t]*_?([A-Za-z]+)[ \t]*:/;
const DIRECTIVES = new Set(['theme', 'style', 'headingDivider', 'lang', 'size', 'math', 'title', 'author', 'description', 'image', 'keywords', 'url', 'marp', 'paginate', 'header', 'footer', 'class', 'backgroundColor', 'backgroundImage', 'backgroundPosition', 'backgroundRepeat', 'backgroundSize', 'color', 'transition']);
const FRONT_KEYS = new Set(['title', 'author', 'date']);

const unquote = (s) => /^(["'])(.*)\1$/.exec(s)?.[2] ?? s;
const listOrText = (s) => (/^\[.*\]$/.test(s) ? s.slice(1, -1).split(',').map((x) => unquote(x.trim())).filter(Boolean) : unquote(s));
// Charge `n` on the meter only when it fits, so the text before where it ran out is still read.
const charge = (meter, n) => meter.spent + n <= meter.limits.budget && meter.spend(n);

/**
 * True for a Marp or Slidev deck: a text whose front matter (in its first 4 kB) has marp: true, or Slidev's
 * theme or a layout no blog uses, with a --- slide break after it. Plain Markdown is never one.
 */
export function isDeck(text) {
  const head = (typeof text === 'string' ? text : '').slice(0, 4096).replace(/\r\n?/g, '\n');
  const front = /^\uFEFF?---[ \t]*\n((?:(?!---[ \t]*\n)[^\n]*\n){0,200})---[ \t]*(?:\n|$)/.exec(head);
  if (!front) return false;
  if (/^marp[ \t]*:[ \t]*true[ \t]*$/m.test(front[1])) return true;
  const slidev = /^theme[ \t]*:[ \t]*\S/m.test(front[1]) || /^layout[ \t]*:[ \t]*(?!["']?(?:post|page|home|default)["']?[ \t]*$)\S/m.test(front[1]);
  return slidev && /^---[ \t]*$/m.test(head.slice(front[0].length));
}

// The front matter from lines[1] on into `deck`: title, author and date as meta, other keys by name. The
// index after its closing line, or 0 when there is none (or the meter ran out in it).
function frontOf(lines, meter, deck) {
  let author = false;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!charge(meter, line.length + 2)) return 0;
    if (BREAK.test(line)) return i + 1;
    const top = KEY.exec(line);
    if (top) {
      const key = top[1] === 'authors' ? 'author' : top[1];
      const value = top[2]?.trimEnd();
      author = key === 'author';
      if (key === 'marp' && value === 'true') deck.marp = true;
      if (!FRONT_KEYS.has(key)) deck.keys.add(top[1]);
      else if (value && !/^[|>]/.test(value)) deck.meta[key] = listOrText(value);
      continue;
    }
    const item = author && ITEM.exec(line);
    if (item?.[1].trim()) deck.meta.author = [deck.meta.author ?? []].flat().concat(unquote(item[1].trim()));
  }
  return 0;
}

// A Slidev slide's own front matter: the key lines right after the break at lines[at], up to a --- line.
// The index of that closing line, or -1 when the lines are not one; each line looked at is charged.
function slideFront(lines, at, meter, keys) {
  if (!KEY.test(lines[at + 1] ?? '')) return -1;
  const found = [];
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!charge(meter, line.length + 2)) return -1;
    if (BREAK.test(line)) {
      for (const key of found) keys.add(key);
      return i;
    }
    const top = KEY.exec(line);
    if (top) found.push(top[1]);
    else if (!NESTED.test(line) || COMMENT.test(line) || FENCE.test(line)) return -1;
  }
  return -1;
}

/**
 * A Marp or Slidev deck's text as { doc, notices }, by the rules above (`limits` as readMarkdown's, or the
 * import's meter). Never throws.
 */
export function fromMarp(text, limits) {
  const meter = meterFor(limits);
  const lines = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const counted = lines.at(-1) === '' ? lines.length - 1 : lines.length;
  const deck = { meta: {}, keys: new Set(), marp: false };
  const directives = new Set();
  const settings = new Set();
  const seen = { directive: 0, front: 0, bg: 0 };
  const slides = [];
  let slide = null;
  const next = (from) => slides.push((slide = { from, md: [], notes: [] }));
  let n = BREAK.test(lines[0]) ? frontOf(lines, meter, deck) : 0;
  next(n);
  let fence = null;
  let comment = null; // { body: [{ md, at }] } while a comment is open; its words are notes or directives
  const said = (body) => {
    const words = body.filter((l) => l.md.trim() !== '');
    if (!words.length) return;
    const names = words.map((l) => DIRECTIVE.exec(l.md)?.[1]);
    if (deck.marp && names.every((name) => DIRECTIVES.has(name))) {
      for (const name of names) directives.add(name);
      seen.directive ||= body[0].at;
    } else slide.notes.push(...(slide.notes.length ? [{ md: '', at: body[0].at }] : []), ...body);
  };
  const push = (md, at) => {
    const bg = md.includes('![bg') ? md.replace(BG, '![](') : md;
    if (bg !== md) seen.bg ||= at;
    slide.md.push({ md: bg, at });
  };
  for (; n < lines.length; n++) {
    let line = lines[n];
    if (!charge(meter, line.length + 2)) break;
    if (!comment && !fence && COMMENT.test(line)) {
      comment = { body: [] };
      line = line.slice(line.indexOf('<!--') + 4);
    }
    if (comment) {
      const end = line.indexOf('-->');
      comment.body.push({ md: end === -1 ? line : line.slice(0, end), at: n + 1 });
      if (end !== -1) {
        said(comment.body);
        comment = null;
        if (line.slice(end + 3).trim()) push(line.slice(end + 3), n + 1);
      }
      continue;
    }
    if (fence) {
      const c = CLOSE.exec(line);
      if (c && c[1][0] === fence.char && c[1].length >= fence.len) fence = null;
      push(line, n + 1);
      continue;
    }
    if (BREAK.test(line)) {
      if (!charge(meter, SLIDE_WORK)) break;
      next(n + 1);
      const end = deck.marp ? -1 : slideFront(lines, n, meter, settings);
      if (end !== -1) {
        seen.front ||= n + 2;
        n = end;
      }
      continue;
    }
    const open = FENCE.exec(line);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      fence = { char: open[1][0], len: open[1].length };
      push(line, n + 1);
      continue;
    }
    push(line, n + 1);
  }
  if (comment) said(comment.body);
  // Where the split ran out, the text from there on is kept as plain text.
  let rest = n < lines.length ? n : -1;

  const blocks = [];
  const notices = [];
  for (const [i, s] of slides.entries()) {
    if (meter.over || meter.stop !== Infinity) {
      rest = s.from;
      break;
    }
    if (!s.md.some((l) => l.md.trim() !== '') && !s.notes.length) continue;
    const base = blocks.length;
    const read = readMarkdown(s.md.map((l) => l.md).join('\n'), meter);
    const opens = read.blocks[0]?.type === 'heading';
    if (!opens) blocks.push({ type: 'heading', level: 2, content: [{ type: 'text', value: `Slide ${i + 1}` }] });
    read.blocks.forEach((b, k) => blocks.push(b.type !== 'heading' ? b : { ...b, level: k === 0 ? 2 : Math.max(3, b.level) }));
    for (const k of read.notices) notices.push(moved(k, s.md, `/blocks/${base + (opens ? 0 : 1)}`, base + (opens ? 0 : 1)));
    if (!s.notes.length) continue;
    // Past the budget the notes keep their words as one plain paragraph, under the slide's budget notice.
    const spoken = s.notes.map((l) => l.md).join('\n');
    const plain = spoken.replace(/\s+/g, ' ').trim();
    const notes = meter.over ? { blocks: plain ? [{ type: 'paragraph', content: [{ type: 'text', value: plain }] }] : [], notices: [] } : readMarkdown(spoken, meter);
    if (!notes.blocks.length) continue;
    for (const k of notes.notices) notices.push(moved(k, s.notes, `/blocks/${blocks.length}/blocks`, 0));
    blocks.push({ type: 'expandable', summary: 'Notes', blocks: notes.blocks });
  }
  if (rest !== -1) {
    const words = lines.slice(rest).join('\n').replace(/\s+/g, ' ').trim();
    const spent = notices.find((k) => k.code === meter.limits.notice && k.rule === 'budget');
    if (spent) spent.lines = Math.max(spent.lines ?? 1, counted - spent.line + 1);
    else notices.push(budgetNotice(meter, `/blocks${words ? `/${blocks.length}` : ''}`, rest + 1, counted - rest));
    if (words) blocks.push({ type: 'paragraph', content: [{ type: 'text', value: words }] });
  }
  const head = [];
  const kept = [...deck.keys];
  if (deck.marp && (directives.size || kept.length)) head.push({ code: MARP_DIRECTIVES_DROPPED, path: '/blocks', line: kept.length ? 1 : seen.directive, keys: [...new Set([...kept, ...directives])], fix: 'Marp directives style the slides; they are not part of the doc' });
  if (!deck.marp && (settings.size || kept.length)) head.push({ code: SLIDEV_FRONT_MATTER_DROPPED, path: '/blocks', line: kept.length ? 1 : seen.front, keys: [...new Set([...kept, ...settings])], fix: "Slidev's front matter lays out the slides; it is not part of the doc" });
  if (seen.bg) head.push({ code: DECK_BACKGROUNDS_KEPT, path: '/blocks', line: seen.bg, fix: 'a slide background is kept as an image in the slide' });
  const { title, ...meta } = deck.meta;
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices: [...head, ...notices] };
}

// A notice of a slide's (or its notes') own read at the deck's lines and paths: `lines` the read's lines,
// `/blocks/k` of the read as `/blocks/(shift + k)` under `under`'s parent (or k under `under` for notes).
function moved(k, lines, under, shift) {
  const at = typeof k.line === 'number' ? lines[k.line - 1]?.at : undefined;
  const parent = under.replace(/\/\d+$/, '');
  const path = typeof k.path === 'string' ? k.path.replace(/^\/blocks(?:\/(\d+))?/, (_, i) => (i === undefined ? under : `${parent}/${Number(i) + shift}`)) : k.path;
  return { ...k, path, ...(at !== undefined ? { line: at } : {}) };
}
