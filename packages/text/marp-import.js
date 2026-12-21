// SPDX-License-Identifier: Apache-2.0
// A slide deck written for Marp or Slidev (a .md file) as a doc, one section per slide. One pass over
// the lines, each line charged on the import's one meter (import-work.js), then each slide read by
// readMarkdown on the same meter:
//   --- title, author, date ---   the doc's title and meta, through importMeta; any other key is a deck
//                                 setting (marp, theme, paginate), one notice
//   ---                           a slide break, never inside a code fence
//   # Heading                     a slide's first heading is its section's heading; a slide with none
//                                 gets the heading Slide n
//   <!-- words -->                a presenter note: the slide's notes, an expandable titled Notes
//   <!-- _class: lead -->         a Marp directive: left out, one notice for all of them
//   --- layout: center ---        Slidev's front matter of one slide: left out, one notice for all of them
//   ![bg](src)                    a background image: an image, one notice for all of them
// Nothing is fetched and no file is read.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';

/** The notice codes: deck settings and Marp directives left out, Slidev slide front matter left out, background images read as images. */
export const DECK_DIRECTIVES_DROPPED = 'deck_directives_dropped';
export const SLIDE_FRONT_MATTER_DROPPED = 'slide_front_matter_dropped';
export const DECK_BACKGROUND_IMAGE = 'deck_background_image';

// What one slide costs beyond its lines: its section and a read of its own, so a deck of empty slides is bounded too.
const SLIDE_WORK = 8192;
const HEAD = 4096;
const BREAK = /^---[ \t]*$/;
const OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const KEY = /^([A-Za-z_][\w-]*)[ \t]*:[ \t]*(.*)$/;
const YAML_MORE = /^(?:[ \t]+\S|[ \t]*$|-[ \t])/;
const ITEM = /^[ \t]*-[ \t]+(\S.*)$/;
/** Marp's directive names; each with a _ before it is a directive for its one slide. toMarp keeps notes from reading as them. */
export const DIRECTIVE_NAMES = ['theme', 'style', 'headingDivider', 'size', 'math', 'title', 'author', 'description', 'image', 'keywords', 'url', 'marp', 'paginate', 'header', 'footer', 'class', 'backgroundColor', 'backgroundImage', 'backgroundPosition', 'backgroundRepeat', 'backgroundSize', 'color', 'transition', 'lang'];
const DIRECTIVE = new RegExp(`^[ \\t]*(?:_?(?:${DIRECTIVE_NAMES.join('|')})[ \\t]*:.*|fit)[ \\t]*$`);
const BACKGROUND = /!\[[ \t]*bg\b[^[\]\n]*\]\(/g;
const LAYOUTS = /^layout[ \t]*:[ \t]*['"]?(?:cover|center|end|fact|full|iframe|iframe-left|iframe-right|image-left|image-right|intro|none|quote|section|statement|two-cols|two-cols-header)['"]?[ \t]*$/m;
const FRONT_KEYS = new Set(['title', 'author', 'date']);

// YAML's escapes in a double-quoted string, the ones JSON.stringify writes (toMarp's title) among them.
const ESCAPES = { 0: '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0', L: '\u2028', P: '\u2029' };
const ESCAPE = /\\(?:x([\da-fA-F]{2})|u([\da-fA-F]{4})|U([\da-fA-F]{8})|([^]))/g;
const unescaped = (s) =>
  s.replace(ESCAPE, (all, x, u, U, c) => {
    const code = Number.parseInt(x ?? u ?? U ?? '', 16);
    return c === undefined ? (code <= 0x10ffff ? String.fromCodePoint(code) : all) : (ESCAPES[c] ?? all);
  });
// A quoted YAML string's text: "…" with its escapes read, '…' with '' read as one '.
const unquote = (s) => {
  const m = /^(["'])(.*)\1$/.exec(s);
  return !m ? s : m[1] === '"' ? unescaped(m[2]) : m[2].replaceAll("''", "'");
};
const listOrText = (s) => (/^\[.*\]$/.test(s) ? s.slice(1, -1).split(',').map((x) => unquote(x.trim())).filter(Boolean) : unquote(s));
// Charge `n` on the meter only when it fits, so what came before where it ran out is still read.
const charge = (meter, n) => meter.spent + n <= meter.limits.budget && meter.spend(n);

/**
 * 'marp' for a text whose front matter (in its first 4 kB) has marp: true, 'slidev' for one whose front
 * matter has a theme or a Slidev layout and a --- slide break after it, else null: plain Markdown, with
 * front matter or --- rules or both, is neither.
 */
export function deckKind(text) {
  const head = (typeof text === 'string' ? text : '').slice(0, HEAD).replace(/\r\n?/g, '\n');
  const front = /^﻿?---[ \t]*\n((?:.*\n)*?)---[ \t]*(?:\n|$)/.exec(head);
  if (!front) return null;
  if (/^marp[ \t]*:[ \t]*true[ \t]*$/m.test(front[1])) return 'marp';
  const slidev = /^theme[ \t]*:[ \t]*\S/m.test(front[1]) || LAYOUTS.test(front[1]);
  return slidev && /(?:^|\n)---[ \t]*(?:\n|$)/.test(head.slice(front[0].length)) ? 'slidev' : null;
}

// The front matter from lines[1] on into `front`: its title, author and date, and the other keys' names.
// The index after its closing line, or 0 when there is none (or the meter ran out in it).
function frontOf(lines, meter, front) {
  let key = null;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!charge(meter, line.length + 2)) return 0;
    if (BREAK.test(line)) return i + 1;
    const top = KEY.exec(line);
    if (top) {
      key = top[1] === 'authors' ? 'author' : top[1];
      if (!FRONT_KEYS.has(key)) {
        front.dropped.add(top[1]);
        key = null;
      } else if (top[2].trimEnd()) front.meta[key] = listOrText(top[2].trimEnd());
      continue;
    }
    const item = key === 'author' && ITEM.exec(line);
    if (item) front.meta.author = [front.meta.author ?? []].flat().concat(unquote(item[1].trimEnd()));
  }
  return 0;
}

/**
 * A Marp or Slidev deck's text as { doc, notices }, by the rules above; each slide is readMarkdown's,
 * on the same meter (`limits` as readMarkdown's). Where the meter runs out, the rest of the text is
 * one plain paragraph with the budget notice. Never throws.
 */
export function fromMarp(text, limits) {
  const meter = meterFor(limits);
  const src = typeof text === 'string' ? text.replace(/^﻿/, '') : '';
  const kind = deckKind(src) ?? 'marp';
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const front = { meta: {}, dropped: new Set() };
  const directives = kind === 'marp' ? front.dropped : new Set();
  const slideFront = kind === 'slidev' ? front.dropped : new Set();
  const firsts = {}; // notice code -> the first line it is about
  const seen = (code, line) => (firsts[code] ??= line);
  let n = BREAK.test(lines[0]) ? frontOf(lines, meter, front) : 0;
  if (front.dropped.size) seen(kind === 'marp' ? DECK_DIRECTIVES_DROPPED : SLIDE_FRONT_MATTER_DROPPED, 1);
  const slides = [];
  let slide = { at: n + 1, lines: [], notes: [], notesAt: 0 };
  let fence = null; // the open code fence: { char, len }
  let comment = null; // the open comment's lines
  let cut = 0; // the source line (from 1) from which the rest is plain text, 0 for none
  const note = (parts, at) => {
    const words = parts.join('\n').trim();
    if (!words) return;
    const rows = words.split('\n');
    if (rows.every((row) => DIRECTIVE.test(row) || !row.trim())) {
      for (const row of rows) if (row.trim()) directives.add(row.trim().split(/[ \t]*:/)[0]);
      seen(DECK_DIRECTIVES_DROPPED, at);
    } else {
      slide.notesAt ||= at;
      slide.notes.push(words);
    }
  };
  for (; n < lines.length; n++) {
    const line = lines[n];
    if (!charge(meter, line.length + 2)) {
      cut = slide.at;
      break;
    }
    if (comment) {
      const end = line.indexOf('-->');
      slide.lines.push(end < 0 ? '' : line.slice(end + 3));
      comment.parts.push(end < 0 ? line : line.slice(0, end));
      if (end >= 0) {
        note(comment.parts, comment.at);
        comment = null;
      }
      continue;
    }
    if (fence) {
      const c = CLOSE.exec(line);
      if (c && c[1][0] === fence.char && c[1].length >= fence.len) fence = null;
      slide.lines.push(line);
      continue;
    }
    if (BREAK.test(line)) {
      if (n > 0 || slide.lines.length) slides.push(slide);
      // Slidev's front matter of the slide that starts here: key lines up to the next ---.
      if (kind === 'slidev' && KEY.test(lines[n + 1] ?? '')) {
        const keys = [];
        let k = n + 1;
        for (; k < lines.length && charge(meter, lines[k].length + 2); k++) {
          if (BREAK.test(lines[k])) break;
          const key = KEY.exec(lines[k]);
          if (key) keys.push(key[1]);
          else if (!YAML_MORE.test(lines[k])) break;
        }
        if (BREAK.test(lines[k] ?? '')) {
          for (const key of keys) slideFront.add(key);
          seen(SLIDE_FRONT_MATTER_DROPPED, n + 2);
          n = k;
        }
      }
      slide = { at: n + 2, lines: [], notes: [], notesAt: 0 };
      continue;
    }
    const open = OPEN.exec(line);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) fence = { char: open[1][0], len: open[1].length };
    const start = open ? -1 : line.search(/\S/);
    if (start >= 0 && line.startsWith('<!--', start)) {
      const end = line.indexOf('-->', start + 4);
      if (end < 0) comment = { parts: [line.slice(start + 4)], at: n + 1, from: slide.lines.length };
      else note([line.slice(start + 4, end)], n + 1);
      slide.lines.push(end < 0 ? '' : line.slice(end + 3));
      continue;
    }
    slide.lines.push(line);
  }
  if (!cut) {
    // A comment never closed is no note: its lines stay as written.
    if (comment) {
      slide.lines.length = comment.from;
      for (let i = comment.at - 1; i < lines.length; i++) slide.lines.push(lines[i]);
    }
    slides.push(slide);
  }

  const blocks = [];
  const notices = [];
  let backgrounds = 0;
  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    if (meter.over || !charge(meter, SLIDE_WORK)) {
      cut = s.at;
      break;
    }
    const md = s.lines.join('\n').replace(BACKGROUND, () => {
      backgrounds += 1;
      seen(DECK_BACKGROUND_IMAGE, s.at);
      return '![](';
    });
    const read = md.trim() ? readMarkdown(md, meter) : { blocks: [], notices: [] };
    if (read.blocks[0]?.type !== 'heading') blocks.push({ type: 'heading', level: 2, content: [{ type: 'text', value: `Slide ${i + 1}` }] });
    const base = blocks.length;
    for (const b of read.blocks) blocks.push(b);
    for (const k of read.notices) notices.push(moved(k, `/blocks/${base}`, s.at - 1));
    if (s.notes.length && !meter.over) {
      const said = readMarkdown(s.notes.join('\n\n'), meter);
      const at = blocks.length;
      blocks.push({ type: 'expandable', summary: 'Notes', blocks: said.blocks });
      for (const k of said.notices) notices.push({ ...moved(k, `/blocks/${at}/blocks/0`, 0), line: s.notesAt });
    }
  }
  if (cut) {
    const rest = lines.slice(cut - 1).join('\n').replace(/\s+/g, ' ').trim();
    const spent = notices.find((k) => k.code === meter.limits.notice && k.rule === 'budget');
    if (rest) blocks.push({ type: 'paragraph', content: [{ type: 'text', value: rest }] });
    if (!spent) notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, cut, lines.length - cut + 1));
  }
  const own = [];
  if (directives.size) own.push({ code: DECK_DIRECTIVES_DROPPED, path: '/blocks', line: firsts[DECK_DIRECTIVES_DROPPED], keys: [...directives], fix: 'deck settings and directives style the slides; they are not part of the doc' });
  if (slideFront.size) own.push({ code: SLIDE_FRONT_MATTER_DROPPED, path: '/blocks', line: firsts[SLIDE_FRONT_MATTER_DROPPED], keys: [...slideFront], fix: "a slide's front matter lays the slide out; it is not part of the doc" });
  if (backgrounds) own.push({ code: DECK_BACKGROUND_IMAGE, path: '/blocks', line: firsts[DECK_BACKGROUND_IMAGE], count: backgrounds, fix: 'a background image is read as an image in its slide' });
  const { title, ...meta } = front.meta;
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices: [...own, ...notices] };
}

// A slide's notice with its path under `under` (a block of the doc for /blocks/k) and its line moved by `by`.
function moved(k, under, by) {
  const path = typeof k.path === 'string' ? k.path.replace(/^\/blocks\/(\d+)/, (_, i) => under.replace(/\d+$/, (b) => `${Number(b) + Number(i)}`)) : k.path;
  return { ...k, path, ...(typeof k.line === 'number' ? { line: k.line + by } : {}) };
}
