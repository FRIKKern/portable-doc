// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder>` of a Notion Markdown and CSV export: every page and folder is named
// "<Page> <32 hex id>", so docs are named for the page without the id (a slug, -2 for a clash), links
// between pages point at those names, titles lose the id, and an empty property table under the
// title is dropped. Callouts (<aside>) are read by the Markdown import itself (aside-import.js).
// Its HTML export (notionHtml) is rewritten into the HTML readHtml reads before it reads it.

import path from 'node:path';
import { asideTone, importMeta, meterFor } from '@portable-doc/text';
import { cellText } from './csv-import.js';
import { slug } from './anchors.js';

// A Notion id at the end of a name (its _all.csv view keeps the _all).
const ID = / [0-9a-f]{32}(?=(?:_all)?$)/i;

/** The name without its Notion id. */
export const withoutId = (name) => name.replace(ID, '');

/** True when some note's name, or a folder's on its path under `folder`, ends in a Notion id. */
export const isNotion = (folder, notes) => notes.some((n) => path.relative(folder, n).split(path.sep).some((part) => ID.test(part) || ID.test(path.basename(part, path.extname(part)))));

/**
 * Each note's doc under `outFolder` as a Map, note -> doc path: each name with a Notion id as a slug
 * of it without the id, folders too, so Guide <id>.md and Guide <id>/Child <id>.md give guide.json and
 * guide/child.json; a name another doc in that folder has gets -2, -3. Names without an id stay.
 */
export function notionTargets(folder, notes, outFolder) {
  const taken = new Map(); // a doc folder -> the lowercased names in it
  const name = (part) => (ID.test(part) ? slug(withoutId(part)) || 'page' : part);
  const plan = notes.map((note) => {
    const parts = path.relative(folder, note).split(path.sep);
    const stem = path.basename(parts.at(-1), path.extname(parts.at(-1)));
    let dir = outFolder;
    for (const part of parts.slice(0, -1)) dir = path.join(dir, name(part));
    const kept = !ID.test(stem);
    const base = kept ? stem : name(stem);
    if (kept) (taken.get(dir) ?? taken.set(dir, new Set()).get(dir)).add(`${base}.json`.toLowerCase());
    return { note, dir, base, kept };
  });
  const out = new Map();
  for (const { note, dir, base, kept } of plan) {
    const names = taken.get(dir) ?? taken.set(dir, new Set()).get(dir);
    let file = `${base}.json`;
    if (!kept) {
      for (let n = 2; names.has(file.toLowerCase()); n++) file = `${base}-${n}.json`;
      names.add(file.toLowerCase());
    }
    out.set(note, path.join(dir, file));
  }
  return out;
}

// A Markdown link's address, (Setup%20<id>.md), one level of parentheses inside it.
const DEST = /\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;

/**
 * `text` with each bare link to another note of the export, as Notion writes them (Setup%20<id>.md),
 * led by ./, so the Markdown import keeps it as a link (it keeps only ./, ../, / and URL addresses)
 * and relinkDoc can point it at its doc. Any other address stays as written.
 */
export function notionLinks(text, note, notes) {
  const known = new Set(notes.map((n) => path.resolve(n)));
  const from = path.dirname(path.resolve(note));
  return text.replace(DEST, (all, href) => {
    if (/^[./\\#?]/.test(href) || /^[a-z][a-z0-9+.-]*:/i.test(href)) return all;
    let file = href.replace(/[?#].*$/s, '');
    try {
      file = decodeURIComponent(file);
    } catch {
      return all;
    }
    return known.has(path.resolve(from, file)) ? `](./${href})` : all;
  });
}

const blank = (cell) => !cellText(cell).trim();

/**
 * A Notion page's { doc, notices } tidied: its title the front matter's, else its first # heading's
 * words, else `note`'s name, each without a Notion id; a two-column table right after that heading
 * whose value cells are all empty (Notion's properties with none set) dropped, with one
 * notion_properties_dropped notice. A database's .csv keeps the title its file name gives, without the id.
 * `fields`, an HTML page's properties (notionHtml), go into its meta, under any the page's head gave.
 */
export function notionDoc({ doc, notices, ...rest }, note, fields = {}) {
  const first = doc.blocks[0];
  const heading = first?.type === 'heading' && first.level === 1 ? cellText(first.content).trim() : '';
  const { title: had, ...body } = doc;
  const title = withoutId(had ?? (heading || path.basename(note, path.extname(note)))).trim();
  const props = heading ? doc.blocks[1] : undefined;
  const empty = props?.type === 'table' && (!props.head || props.head.length === 2) && props.rows.every((r) => r.length === 2 && blank(r[1]));
  const blocks = empty ? doc.blocks.filter((_, i) => i !== 1) : doc.blocks;
  const { meta, ...other } = body;
  const both = Object.keys(fields).length ? importMeta({ meta: { ...fields, ...meta }, blocks: [] }).meta : meta;
  const out = { ...(title ? { title } : {}), ...(both ? { meta: both } : {}), ...other, blocks };
  return { ...rest, doc: out, notices: empty ? [...notices, { code: 'notion_properties_dropped', path: '/blocks/1', fix: 'fill the properties in Notion, or write the table by hand' }] : notices };
}

// A page of Notion's HTML export: its body is a div.page-body.
const PAGE_BODY = /\bclass="[^"<>]*\bpage-body\b/;
/** True for the text of a page Notion's HTML export wrote. */
export const isNotionHtml = (text) => typeof text === 'string' && PAGE_BODY.test(text);

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
// Notion writes each list item as a list of its own: the next list's opening tag, right after one's close.
const NEXT_LIST = /\s*<(ul|ol)\b([^<>]*)>/y;
const LIST_CLASSES = ['bulleted-list', 'numbered-list', 'to-do-list'];
// A callout's icon, right after its <figure>: an emoji in span.icon, or a picture.
const ICON = /\s*<div\b[^<>]*>\s*(?:<span class="icon"[^<>]*>([^<]{0,32})<\/span>|<img\b[^<>]*>)\s*<\/div>/y;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�');
const decode = (s) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos|nbsp));/gi, (m, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name.toLowerCase()]));
// A cell's words: a multi-select's values joined by commas, tags dropped (each scan stops at the next <).
const words = (html) => decode(html.replace(/<\/span>\s*<span\b/g, '</span>, <span').replace(/<[^<>]*>/g, '')).replace(/\s+/g, ' ').trim();

/**
 * A page of Notion's HTML export as { html, meta, meter }: `html` the page in the HTML readHtml reads,
 * read on `meter` next. figure.callout is an alert box (div.admonition <tone>), its icon's emoji the tone
 * by the Markdown import's table (asideTone), the icon dropped; ul.toggle's wrapper around each <details>
 * dropped (an expandable); Notion's run of one-item lists one list; a to-do list's div.checkbox a
 * checkbox <input>, checked for checkbox-on; the header's table.properties dropped, each row with a value in `meta` (its name slugged); the header icon
 * dropped; a bare link to another of `notes` led by ./ so relinkDoc points it at its doc. Each tag is
 * charged on the meter (import-work.js); where the budget runs out, the rest is kept as written.
 */
export function notionHtml(text, { note = '', notes = [], limits } = {}) {
  const meter = meterFor(limits);
  const s = typeof text === 'string' ? text : '';
  const known = new Set(notes.map((n) => path.resolve(n)));
  const from = path.dirname(path.resolve(note));
  const out = [];
  const stack = [];
  const open = new Map(); // a tag name -> how many are open
  const meta = {};
  let row = null;
  let cell = -1;
  let props = null;
  let last = 0;
  const tags = /<(\/?)([a-z][a-z0-9]*)\b([^<>]*)>/gi;
  const push = (entry) => {
    stack.push(entry);
    open.set(entry.name, (open.get(entry.name) ?? 0) + 1);
  };
  // An element's end: a dropped one takes its words with it, a renamed one its own close.
  const end = (e, tag) => {
    open.set(e.name, open.get(e.name) - 1);
    if (e.drop !== undefined) out.length = e.drop;
    else out.push(e.close ?? tag);
    if (e === props) props = null;
  };
  const link = (attrs) => attrs.replace(/(\bhref=")([^"]*)"/i, (all, lead, href) => {
    if (/^[./\\#?]/.test(href) || /^[a-z][a-z0-9+.-]*:/i.test(href)) return all;
    try {
      return known.has(path.resolve(from, decodeURIComponent(href.replace(/[?#].*$/s, '')))) ? `${lead}./${href}"` : all;
    } catch {
      return all;
    }
  });
  for (let m = tags.exec(s); m && meter.spend(m.index - last + m[0].length + 1); m = tags.exec(s)) {
    out.push(s.slice(last, m.index));
    last = tags.lastIndex;
    const [tag, slash, raw, attrs] = m;
    const name = raw.toLowerCase();
    const has = (c, a = attrs) => ` ${/\bclass="([^"]*)"/i.exec(a)?.[1] ?? ''} `.includes(` ${c} `);
    if (slash) {
      // A list closed right before another of its kind and tag goes on as one list (its own items).
      const list = stack.at(-1)?.name === name ? stack.at(-1).list : undefined;
      NEXT_LIST.lastIndex = last;
      const next = list && NEXT_LIST.exec(s);
      if (next && next[1].toLowerCase() === name && has(list, next[2]) && meter.spend(next[0].length)) {
        last = tags.lastIndex = NEXT_LIST.lastIndex;
        continue;
      }
      if (props && (name === 'th' || name === 'td') && cell !== -1) {
        meter.spend(m.index - cell);
        row?.push(words(s.slice(cell, m.index)));
        cell = -1;
      } else if (props && name === 'tr' && row) {
        const key = slug(row[0] ?? '');
        if (key && row[1]) meta[key] = row[1];
        row = null;
      }
      if (!open.get(name)) out.push(tag);
      else for (let e = stack.pop(); e; e = e.name === name ? null : stack.pop()) end(e, e.name === name ? tag : '');
      continue;
    }
    const top = stack.at(-1);
    if (props && name === 'tr') row = [];
    if (props && (name === 'th' || name === 'td')) cell = last;
    if (name === 'div' && has('checkbox') && top?.name === 'li' && top.todo) {
      out.push(`<input type="checkbox"${has('checkbox-on') ? ' checked' : ''}>`);
      push({ name, close: '' });
    } else if (VOID.has(name) || attrs.endsWith('/')) {
      if (!(name === 'img' && has('page-cover-image'))) out.push(tag);
    } else if (name === 'table' && has('properties') && !props) {
      props = { name, drop: out.length };
      push(props);
    } else if (has('page-header-icon')) push({ name, drop: out.length });
    else if (name === 'figure' && has('callout')) {
      ICON.lastIndex = last;
      const icon = ICON.exec(s);
      if (icon && meter.spend(icon[0].length)) last = tags.lastIndex = ICON.lastIndex;
      out.push(`<div class="admonition ${asideTone(icon?.[1] ?? '').tone}">`);
      push({ name, close: '</div>' });
    } else if ((name === 'ul' && has('toggle')) || (name === 'li' && top?.toggle)) {
      push({ name, close: '', toggle: name === 'ul' });
    } else {
      out.push(name === 'a' ? `<a${link(attrs)}>` : tag);
      push({ name, todo: name === 'li' && top?.list === 'to-do-list', list: name === 'ul' || name === 'ol' ? LIST_CLASSES.find((c) => has(c)) : undefined });
    }
  }
  out.push(s.slice(last));
  return { html: out.join(''), meta, meter };
}
