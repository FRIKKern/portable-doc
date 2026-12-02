// SPDX-License-Identifier: Apache-2.0
// `portable-doc import` of a Word file (.docx): word/document.xml with its styles, numbering and
// relationships, unzip.js unpacking it. Title and Heading1 to Heading6 (or an outline level) become the
// doc's title and headings, numbered and bulleted paragraphs nested lists, tables tables, hyperlinks
// links, bold, italic, strike and monospace runs marks, and pictures image blocks written beside the doc.
// Anything else keeps its text; what is dropped is one notice each.

import path from 'node:path';
import fs from 'node:fs';
import { withIds } from './import-ids.js';
import { read, readWords } from './shared.js';
import { unzip } from './unzip.js';
import { shown } from './words.js';

export const isDocx = (file) => typeof file === 'string' && /\.docx$/i.test(file);

/** Read one input as shared.js's read does, but a .docx file as its bytes: { name, text } with text a Buffer. */
export async function readInput(file, io) {
  if (!isDocx(file)) return read(file, io);
  try {
    return { name: shown(file), text: fs.readFileSync(file) };
  } catch (error) {
    return { name: shown(file), failure: { kind: 'read', message: readWords(error) } };
  }
}

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (s) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    if (name) return ENTITIES[name] ?? all;
    const n = parseInt(hex ?? dec, hex ? 16 : 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
const MAX_DEPTH = 200;

/** XML text as a tree of { name, attrs, children }, a child a string or an element; past MAX_DEPTH only text is kept. */
export function parseXml(text) {
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  let deep = 0; // opens past MAX_DEPTH, kept as text only
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][\s\S]*?>|<\/[^>]*>|<([\w.:-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const m of text.matchAll(re)) {
    const [all, cdata, name, attrText, selfClose, chars] = m;
    if (chars !== undefined || cdata !== undefined) stack.at(-1).children.push(cdata ?? decode(chars));
    else if (all.startsWith('</')) {
      if (deep) deep--;
      else if (stack.length > 1) stack.pop();
    } else if (name) {
      if (stack.length > MAX_DEPTH) {
        if (!selfClose) deep++;
        continue;
      }
      const attrs = {};
      for (const a of attrText.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decode(a[2] ?? a[3]);
      const el = { name, attrs, children: [] };
      stack.at(-1).children.push(el);
      if (!selfClose) stack.push(el);
    }
  }
  return root;
}

const kids = (el, name) => (el?.children ?? []).filter((c) => typeof c !== 'string' && (!name || c.name === name));
const kid = (el, name) => kids(el, name)[0];
const val = (el) => el?.attrs['w:val'];
const on = (el) => !!el && !['0', 'false', 'off', 'none'].includes(val(el) ?? 'true');
/** Every element named `name` under `el`, not looking inside one found. */
const findAll = (el, name, out = []) => {
  for (const c of kids(el)) c.name === name ? out.push(c) : findAll(c, name, out);
  return out;
};
const textOf = (el) => (typeof el === 'string' ? '' : el.name === 'w:t' ? el.children.join('') : el.name === 'w:tab' ? '\t' : el.name === 'w:br' || el.name === 'w:cr' ? '\n' : kids(el).map(textOf).join(''));

const MONO = /^(?:consolas|courier(?: new)?|menlo|monaco|lucida console|source code pro|fira code|fira mono|cascadia (?:code|mono)|jetbrains mono|dejavu sans mono|liberation mono|roboto mono|sf mono)$/i;

function readStyles(xml) {
  const styles = new Map();
  for (const s of findAll(xml, 'w:style')) {
    const pPr = kid(s, 'w:pPr');
    const rPr = kid(s, 'w:rPr');
    styles.set(s.attrs['w:styleId'], {
      name: (val(kid(s, 'w:name')) ?? '').toLowerCase(),
      basedOn: val(kid(s, 'w:basedOn')),
      outline: val(kid(pPr, 'w:outlineLvl')),
      numPr: kid(pPr, 'w:numPr'),
      mono: MONO.test(kid(rPr, 'w:rFonts')?.attrs['w:ascii'] ?? ''),
    });
  }
  return styles;
}

function readNumbering(xml) {
  const abstract = new Map();
  for (const a of findAll(xml, 'w:abstractNum')) {
    const levels = new Map();
    for (const l of kids(a, 'w:lvl')) levels.set(l.attrs['w:ilvl'], { ordered: !['bullet', 'none'].includes(val(kid(l, 'w:numFmt')) ?? 'bullet'), start: Number(val(kid(l, 'w:start')) ?? 1) });
    abstract.set(a.attrs['w:abstractNumId'], levels);
  }
  const nums = new Map();
  for (const n of findAll(xml, 'w:num')) {
    const levels = new Map(abstract.get(val(kid(n, 'w:abstractNumId'))) ?? []);
    for (const o of kids(n, 'w:lvlOverride')) {
      const start = val(kid(o, 'w:startOverride'));
      const was = levels.get(o.attrs['w:ilvl']);
      if (start !== undefined && was) levels.set(o.attrs['w:ilvl'], { ...was, start: Number(start) });
    }
    nums.set(n.attrs['w:numId'], levels);
  }
  return nums;
}

/**
 * A .docx file's bytes as { doc, notices, images }, or { failure: { kind: 'read', message } } when it is
 * not a Word file. `images` is the file name start for pictures ('report' gives report-image-1.png):
 * each is an image block and an entry { name, data } to write beside the doc; left undefined (a doc on
 * stdout), pictures are left out with one notice. With `ids`, withIds.
 */
export function readDocx(bytes, { ids = false, images: stem } = {}) {
  let parts;
  let body;
  const xmlOf = (name) => (parts.has(name) ? parseXml(parts.read(name).toString('utf8')) : null);
  try {
    parts = unzip(bytes);
    body = kid(kid(xmlOf('word/document.xml') ?? {}, 'w:document'), 'w:body');
    if (!body) throw new Error('it has no word/document.xml body');
  } catch (error) {
    return { failure: { kind: 'read', message: `not a Word file: ${error.message}` } };
  }
  const notices = [];
  const files = [];
  let leftOut = 0;
  const styles = readStyles(xmlOf('word/styles.xml'));
  const nums = readNumbering(xmlOf('word/numbering.xml'));
  const rels = new Map(findAll(xmlOf('word/_rels/document.xml.rels'), 'Relationship').map((r) => [r.attrs.Id, r.attrs]));
  const chain = (id, pick) => {
    for (let k = 0; id && k < 20; k++, id = styles.get(id)?.basedOn) {
      const s = styles.get(id);
      const got = s ? pick(s) : pick({ name: id.toLowerCase().replace(/^heading(\d)$/, 'heading $1') });
      if (got !== undefined) return got;
    }
  };
  // 0 the title, 1 to 6 a heading, undefined body text.
  const levelOf = (style, outline) => {
    const fromOutline = (o) => (o !== undefined && Number(o) >= 0 && Number(o) <= 5 ? Number(o) + 1 : undefined);
    return fromOutline(outline) ?? chain(style, (s) => (s.name === 'title' ? 0 : /^heading [1-6]$/.test(s.name) ? Number(s.name.slice(-1)) : fromOutline(s.outline)));
  };

  // A paragraph's runs as inline nodes, and the pictures in it as image blocks.
  function inline(p, at) {
    const segs = [];
    const pics = [];
    const walk = (el, href) => {
      for (const c of kids(el)) {
        if (c.name === 'w:r') {
          const rPr = kid(c, 'w:rPr');
          const font = kid(rPr, 'w:rFonts')?.attrs['w:ascii'] ?? '';
          const marks = { strong: on(kid(rPr, 'w:b')), em: on(kid(rPr, 'w:i')), strikethrough: on(kid(rPr, 'w:strike')) || on(kid(rPr, 'w:dstrike')), code: MONO.test(font) || !!chain(val(kid(rPr, 'w:rStyle')), (s) => (s.mono || /code|verbatim/.test(s.name) ? true : undefined)) };
          for (const r of kids(c)) {
            if (r.name === 'w:drawing' || r.name === 'w:pict') pics.push(r);
            else if (r.name === 'mc:AlternateContent') {
              for (const d of kids(kid(r, 'mc:Choice') ?? kid(r, 'mc:Fallback'))) if (d.name === 'w:drawing' || d.name === 'w:pict') pics.push(d);
            } else if (r.name === 'w:footnoteReference' || r.name === 'w:endnoteReference') notices.push({ code: 'docx_note_dropped', path: at, fix: 'write the note into the text to keep it' });
            else if (r.name !== 'w:rPr') segs.push({ value: textOf(r), marks, href });
          }
        } else if (c.name === 'w:hyperlink') {
          const rel = rels.get(c.attrs['r:id']);
          const target = rel?.TargetMode === 'External' && /^(?:https?|mailto):/i.test(rel.Target ?? '') ? rel.Target : undefined;
          walk(c, href ?? target);
        } else if (!['w:pPr', 'w:del', 'w:moveFrom', 'w:commentReference'].includes(c.name)) walk(c, href);
      }
    };
    walk(p);
    return { content: nodes(segs), pics };
  }

  function nodes(segs) {
    const out = [];
    const same = (a, b) => a.href === b.href && Object.keys(a.marks).every((k) => a.marks[k] === b.marks[k]);
    const merged = [];
    for (const s of segs) {
      if (!s.value) continue;
      if (merged.length && same(merged.at(-1), s)) merged.at(-1).value += s.value;
      else merged.push({ ...s });
    }
    if (merged.length) {
      merged[0].value = merged[0].value.replace(/^\s+/, '');
      merged.at(-1).value = merged.at(-1).value.replace(/\s+$/, '');
    }
    for (const s of merged) {
      if (!s.value) continue;
      let node = s.marks.code ? { type: 'code', value: s.value } : { type: 'text', value: s.value };
      for (const m of ['strong', 'em', 'strikethrough']) if (s.marks[m] && !s.marks.code) node = { type: m, children: [node] };
      const last = out.at(-1);
      if (s.href && last?.type === 'link' && last.href === s.href) last.children.push(node);
      else out.push(s.href ? { type: 'link', href: s.href, children: [node] } : node);
    }
    return out;
  }

  function picture(d, at) {
    const id = findAll(d, 'a:blip')[0]?.attrs['r:embed'] ?? findAll(d, 'v:imagedata')[0]?.attrs['r:id'];
    if (!id) {
      // A text box or a shape, not a picture: its words are kept.
      const value = textOf(d).trim();
      notices.push({ code: 'docx_kept_as_text', path: at, fix: 'a text box or shape keeps only its text' });
      return value ? [{ type: 'paragraph', content: [{ type: 'text', value }] }] : [];
    }
    const rel = rels.get(id);
    const target = rel?.Target ?? '';
    const ext = path.posix.extname(target).slice(1).toLowerCase();
    const part = rel && rel.TargetMode !== 'External' ? path.posix.normalize(target.startsWith('/') ? target.slice(1) : path.posix.join('word', target)) : '';
    if (!part || !parts.has(part) || !/^(?:png|jpe?g|gif|webp|svg)$/.test(ext)) {
      notices.push({ code: 'docx_image_dropped', path: at, fix: 'insert the picture as a PNG, JPEG, GIF, WebP or SVG file' });
      return [];
    }
    if (stem === undefined) {
      leftOut++;
      return [];
    }
    let data;
    try {
      data = parts.read(part);
    } catch (error) {
      notices.push({ code: 'docx_image_dropped', path: at, fix: `the picture cannot be read: ${error.message}` });
      return [];
    }
    const name = `${stem}-image-${files.length + 1}.${ext === 'jpeg' ? 'jpg' : ext}`;
    files.push({ name, data });
    const alt = (findAll(d, 'wp:docPr')[0]?.attrs.descr ?? findAll(d, 'v:shape')[0]?.attrs.alt ?? '').replace(/\s+/g, ' ').trim();
    return [{ type: 'image', src: name, ...(alt ? { alt } : {}) }];
  }

  function table(tbl, at) {
    const rows = kids(tbl, 'w:tr').map((tr) =>
      kids(tr, 'w:tc').map((tc) => {
        if (findAll(tc, 'w:tbl').length) notices.push({ code: 'docx_kept_as_text', path: at, fix: 'a table in a table cell keeps only its text' });
        if (findAll(tc, 'w:drawing').length) notices.push({ code: 'docx_image_dropped', path: at, fix: 'move the picture out of the table to keep it' });
        const paras = findAll(tc, 'w:p').map((p) => inline(p, at).content).filter((c) => c.length);
        return paras.flatMap((c, i) => (i ? [{ type: 'text', value: '\n' }, ...c] : c));
      }),
    );
    const width = rows.reduce((most, r) => Math.max(most, r.length), 0);
    if (!width) return [];
    for (const r of rows) while (r.length < width) r.push([]);
    const first = kids(tbl, 'w:tr')[0];
    return [on(kid(kid(first, 'w:trPr'), 'w:tblHeader')) ? { type: 'table', head: rows[0], rows: rows.slice(1) } : { type: 'table', rows }];
  }

  const blocks = [];
  let title;
  let lists = []; // the open lists, outermost first: { block, level }
  const at = () => `/blocks/${blocks.length}`;
  const addItem = (num, level, content) => {
    const ilvl = Number(level ?? 0);
    const fmt = nums.get(num)?.get(String(ilvl)) ?? { ordered: false, start: 1 };
    while (lists.length && lists.at(-1).level > ilvl) lists.pop();
    const top = lists.at(-1);
    if (top && top.level === ilvl && (top.block.ordered !== fmt.ordered || top.num !== num)) lists.pop();
    if (lists.at(-1)?.level !== ilvl) {
      const block = { type: 'list', ordered: fmt.ordered, ...(fmt.ordered && fmt.start !== 1 && Number.isInteger(fmt.start) ? { start: fmt.start } : {}), items: [] };
      const parent = lists.at(-1);
      if (parent) (parent.block.items.at(-1).children ??= []).push(block);
      else blocks.push(block);
      lists.push({ block, level: ilvl, num });
    }
    lists.at(-1).block.items.push({ content });
  };

  const flow = (els) => {
    for (const el of els) {
      if (el.name === 'w:p') {
        const pPr = kid(el, 'w:pPr');
        const style = val(kid(pPr, 'w:pStyle'));
        const numPr = kid(pPr, 'w:numPr') ?? chain(style, (s) => s.numPr);
        const num = val(kid(numPr, 'w:numId'));
        const level = levelOf(style, val(kid(pPr, 'w:outlineLvl')));
        const { content, pics } = inline(el, at());
        if (num && num !== '0' && level === undefined) {
          if (pics.length) notices.push({ code: 'docx_image_dropped', path: at(), fix: 'move the picture out of the list to keep it' });
          if (content.length) addItem(num, val(kid(numPr, 'w:ilvl')), content);
          continue;
        }
        lists = [];
        if (level === 0 && title === undefined && content.length) title = content.map(plain).join('');
        else if (level !== undefined && content.length) blocks.push({ type: 'heading', level: level || 1, content });
        else if (content.length) blocks.push({ type: 'paragraph', content });
        for (const d of pics) for (const b of picture(d, at())) blocks.push(b);
      } else if (el.name === 'w:tbl') {
        lists = [];
        for (const b of table(el, at())) blocks.push(b);
      } else if (el.name === 'w:sdt') flow(kids(kid(el, 'w:sdtContent')));
      else if (!['w:sectPr', 'w:bookmarkStart', 'w:bookmarkEnd', 'w:proofErr'].includes(el.name)) {
        const value = textOf(el).trim();
        if (value) {
          lists = [];
          notices.push({ code: 'docx_kept_as_text', path: at(), fix: `${el.name} keeps only its text` });
          blocks.push({ type: 'paragraph', content: [{ type: 'text', value }] });
        }
      }
    }
  };
  flow(kids(body));
  const tidy = (list) => {
    list.items = list.items.map((it) => {
      for (const c of it.children ?? []) tidy(c);
      return it.children ? it : it.content;
    });
  };
  for (const b of blocks) if (b.type === 'list') tidy(b);
  if (leftOut) notices.push({ code: 'docx_images_left_out', path: '/blocks', count: leftOut, fix: 'give -o so each picture is written beside the doc' });
  const doc = { ...(title ? { title } : {}), blocks };
  return { ...(ids ? withIds(doc, notices) : { doc, notices }), images: files };
}

const plain = (n) => (n.type === 'text' || n.type === 'code' ? n.value : (n.children ?? []).map(plain).join(''));
