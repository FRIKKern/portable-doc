// SPDX-License-Identifier: Apache-2.0
// `portable-doc import` of a Word file (.docx): word/document.xml read with styles.xml, numbering.xml and
// the document's relationships. Title and heading styles (and outline levels) become the title and
// headings, numbered paragraphs nested lists, tables tables, hyperlinks links, bold, italic, strike and
// monospace runs marks, and pictures image blocks written beside the doc. Other content keeps its text.

import fs from 'node:fs';
import path from 'node:path';
import { withIds } from './import-ids.js';
import { readWords } from './shared.js';
import { shown } from './words.js';
import { unzip } from './unzip.js';

export const isDocx = (file) => typeof file === 'string' && /\.docx$/i.test(file);

/** A .docx file's bytes as { name, text } (text a Buffer), or { name, failure } as shared.read gives. */
export function readBytes(file) {
  try {
    return { name: shown(file), text: fs.readFileSync(file) };
  } catch (error) {
    return { name: shown(file), failure: { kind: 'read', message: readWords(error) } };
  }
}

// ── XML: elements as { name, attrs, children }, names without their prefix (w:p is p) ──

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e) => {
  if (e[0] !== '#') return ENTITIES[e] ?? all;
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
});
const local = (name) => name.slice(name.indexOf(':') + 1);

export function parseXml(src) {
  const root = { name: '', attrs: {}, children: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\/[^>]*>|<([^\s/>]+)([^>]*?)(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(src)); ) {
    const top = stack.at(-1);
    if (m[1] !== undefined) top.children.push(m[1]);
    else if (m[5] !== undefined) top.children.push(decode(m[5]));
    else if (m[2] !== undefined) {
      const el = { name: local(m[2]), attrs: {}, children: [] };
      for (const a of m[3].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) el.attrs[local(a[1])] = decode(a[2] ?? a[3]);
      top.children.push(el);
      if (!m[4]) stack.push(el);
    } else if (m[0].startsWith('</') && stack.length > 1) stack.pop();
  }
  return root;
}

const kids = (el, name) => (el?.children ?? []).filter((c) => typeof c !== 'string' && (!name || c.name === name));
const kid = (el, name) => kids(el, name)[0];
const val = (el) => el?.attrs.val;
const on = (el) => el !== undefined && !['0', 'false', 'off'].includes(val(el) ?? 'true');
const find = (el, name) => (el.name === name ? el : kids(el).reduce((hit, c) => hit ?? find(c, name), undefined));

// ── the parts: styles, numbering, relationships ──

const MONO = /consolas|courier|mono|menlo|monaco|inconsolata|lucida console/i;
const monoFonts = (rPr) => MONO.test(Object.values(kid(rPr, 'rFonts')?.attrs ?? {}).join(' '));

function readStyles(root) {
  const byId = new Map(kids(kid(root, 'styles'), 'style').map((s) => [s.attrs.styleId, s]));
  const info = (id, seen = 0) => {
    const s = byId.get(id);
    if (!s || seen > 10) return {};
    const name = (val(kid(s, 'name')) ?? '').toLowerCase();
    const pPr = kid(s, 'pPr');
    const outline = val(kid(pPr, 'outlineLvl'));
    const base = info(val(kid(s, 'basedOn')), seen + 1);
    const heading = /^heading ([1-6])$/.exec(name)?.[1] ?? (outline !== undefined && Number(outline) < 6 ? Number(outline) + 1 : undefined);
    return { title: name === 'title' || (base.title && heading === undefined), level: heading === undefined ? base.level : Number(heading), numPr: kid(pPr, 'numPr') ?? base.numPr, mono: monoFonts(kid(s, 'rPr')) || base.mono };
  };
  const cache = new Map();
  return (id) => (cache.has(id) ? cache.get(id) : (cache.set(id, info(id)), cache.get(id)));
}

function readNumbering(root) {
  const top = kid(root, 'numbering');
  const abstract = new Map(kids(top, 'abstractNum').map((a) => [a.attrs.abstractNumId, a]));
  const nums = new Map(kids(top, 'num').map((n) => [n.attrs.numId, n]));
  return (numId, ilvl) => {
    const num = nums.get(numId);
    const lvl = kids(abstract.get(val(kid(num, 'abstractNumId'))), 'lvl').find((l) => Number(l.attrs.ilvl) === ilvl);
    const override = kids(num, 'lvlOverride').find((o) => Number(o.attrs.ilvl) === ilvl);
    const start = Number(val(kid(override, 'startOverride')) ?? val(kid(lvl, 'start')) ?? 1);
    const ordered = !['bullet', 'none', undefined].includes(val(kid(lvl, 'numFmt')));
    return { ordered, start: Number.isInteger(start) ? start : 1 };
  };
}

// ── the document ──

const text = (value) => ({ type: 'text', value });
const SAFE = /^(?:https?:|mailto:|#|[^:]*$)/i;
const IMAGE = /\.(png|jpe?g|gif|svg|webp)$/i;

/**
 * A .docx file's bytes as { doc, notices, images }, or { failure: { kind: 'read', message } } when it is not a
 * Word file. `images` is the file name start for pictures ('report' gives report-image-1.png): each is an image
 * block and an entry { name, data } to write beside the doc; left undefined (a doc on stdout), pictures are left
 * out with a notice each. Each thing left out is one notice. With `ids`, withIds.
 */
export function readDocx(bytes, { ids = false, images: stem } = {}) {
  let files, body;
  try {
    files = unzip(bytes);
    body = kid(kid(parseXml(files.get('word/document.xml')?.toString('utf8') ?? refuse()), 'document'), 'body') ?? refuse();
  } catch (error) {
    return { failure: { kind: 'read', message: error.code === 'BAD_ZIP' ? `not a Word file: ${error.message}` : 'not a Word file: it has no word/document.xml' } };
  }
  const part = (name) => parseXml(files.get(name)?.toString('utf8') ?? '');
  const style = readStyles(part('word/styles.xml'));
  const numbering = readNumbering(part('word/numbering.xml'));
  const rels = new Map(kids(kid(part('word/_rels/document.xml.rels'), 'Relationships'), 'Relationship').map((r) => [r.attrs.Id, r.attrs]));
  const blocks = [];
  const notices = [];
  const written = [];
  let title;
  const drop = (code, fix) => notices.push({ code, path: `/blocks/${blocks.length}`, fix });

  // A picture as an image block, or null (with a notice) when it cannot be kept.
  function picture(el, where) {
    const id = find(el, 'blip')?.attrs.embed ?? find(el, 'imagedata')?.attrs.id;
    const rel = rels.get(id);
    const file = !rel || rel.TargetMode === 'External' ? undefined : rel.Target.startsWith('/') ? rel.Target.slice(1) : path.posix.normalize(path.posix.join('word', rel.Target));
    const data = file && files.get(file);
    if (!data || !IMAGE.test(file)) return drop('docx_image_left_out', 'save the picture as PNG, JPEG, GIF, SVG or WebP'), null;
    if (where) return drop('docx_image_left_out', `move the picture out of the ${where} to keep it`), null;
    if (stem === undefined) return drop('docx_image_left_out', 'give -o so each picture is written beside the doc'), null;
    const name = `${stem}-image-${written.length + 1}.${IMAGE.exec(file)[1].toLowerCase()}`;
    written.push({ name, data });
    const alt = (find(el, 'docPr')?.attrs.descr ?? find(el, 'cNvPr')?.attrs.descr ?? find(el, 'shape')?.attrs.alt ?? '').trim();
    return { type: 'image', src: name, ...(alt ? { alt } : {}) };
  }

  // A paragraph's runs as segments { value, marks, href } and its pictures as image blocks.
  function runs(el, out, ctx) {
    for (const c of kids(el)) {
      if (c.name === 'r') {
        const rPr = kid(c, 'rPr');
        const marks = {
          strong: on(kid(rPr, 'b')), em: on(kid(rPr, 'i')), strikethrough: on(kid(rPr, 'strike')) || on(kid(rPr, 'dstrike')),
          code: ctx.mono || monoFonts(rPr) || style(val(kid(rPr, 'rStyle'))).mono,
        };
        for (const p of kids(c)) {
          const put = (value) => out.segments.push({ value, marks, href: ctx.href });
          if (p.name === 't') put(p.children.join(''));
          else if (p.name === 'tab') put('\t');
          else if ((p.name === 'br' && p.attrs.type !== 'page' && p.attrs.type !== 'column') || p.name === 'cr') put('\n');
          else if (p.name === 'noBreakHyphen') put('-');
          else if (p.name === 'drawing' || p.name === 'pict' || p.name === 'object') {
            const image = find(p, 'blip') || find(p, 'imagedata') ? picture(p, ctx.where) : null;
            if (image) out.images.push(image);
            else if (find(p, 'txbxContent')) runs(find(p, 'txbxContent'), out, ctx);
          } else if (p.name === 'footnoteReference' || p.name === 'endnoteReference') drop('docx_note_left_out', 'write the footnote into the text to keep it');
        }
      } else if (c.name === 'hyperlink') {
        const target = c.attrs.id ? rels.get(c.attrs.id)?.Target : c.attrs.anchor && `#${c.attrs.anchor}`;
        const href = target && SAFE.test(target) ? target + (c.attrs.id && c.attrs.anchor ? `#${c.attrs.anchor}` : '') : undefined;
        runs(c, out, { ...ctx, href: ctx.href ?? href });
      } else if (!['pPr', 'del', 'moveFrom', 'rPr'].includes(c.name)) runs(c, out, ctx);
    }
    return out;
  }

  // Segments as inline nodes: neighbours with the same link and marks run together.
  function inline({ segments }) {
    const nodes = [];
    const key = (s) => JSON.stringify([s.href, s.marks]);
    for (let i = 0; i < segments.length; ) {
      let j = i;
      while (j < segments.length && segments[j].href === segments[i].href) j++;
      const inner = [];
      for (let k = i; k < j; ) {
        let value = '';
        const { marks } = segments[k];
        for (const at = key(segments[k]); k < j && key(segments[k]) === at; k++) value += segments[k].value;
        if (!value) continue;
        let node = marks.code ? { type: 'code', value: value.replace(/\n/g, ' ') } : text(value);
        for (const mark of ['strikethrough', 'em', 'strong']) if (marks[mark]) node = { type: mark, children: [node] };
        inner.push(node);
      }
      if (inner.length) nodes.push(...(segments[i].href ? [{ type: 'link', href: segments[i].href, children: inner }] : inner));
      i = j;
    }
    const first = nodes[0], last = nodes.at(-1);
    if (first?.type === 'text') nodes[0] = text(first.value.replace(/^\s+/, ''));
    if (last?.type === 'text') nodes[nodes.length - 1] = text(nodes.at(-1).value.replace(/\s+$/, ''));
    return merge(nodes);
  }
  const merge = (nodes) => nodes.reduce((out, n) => {
    if (n.type === 'text' && out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value + n.value);
    else if (n.type !== 'text' || n.value) out.push(n);
    return out;
  }, []);

  const paragraph = (p, where) => {
    const out = runs(p, { segments: [], images: [] }, { mono: style(val(kid(kid(p, 'pPr'), 'pStyle'))).mono, where });
    return { content: inline(out), images: out.images };
  };
  const cellText = (tc) => {
    if (find(tc, 'tbl')) drop('docx_table_flattened', 'a table in a table keeps its text only');
    const parts = [];
    const walk = (el) => kids(el).forEach((c) => (c.name === 'p' ? parts.push(paragraph(c, 'table').content) : c.name !== 'tcPr' && walk(c)));
    walk(tc);
    return merge(parts.filter((c) => c.length).flatMap((c, i) => (i ? [text(' '), ...c] : c)));
  };
  function table(tbl) {
    const rows = kids(tbl, 'tr').map((tr) => ({ header: on(kid(kid(tr, 'trPr'), 'tblHeader')), cells: kids(tr).filter((c) => c.name === 'tc' || c.name === 'sdt').map(cellText) }));
    if (!rows.length) return;
    const head = rows[0].header ? rows.shift().cells : undefined;
    blocks.push(head ? { type: 'table', head, rows: rows.map((r) => r.cells) } : { type: 'table', rows: rows.map((r) => r.cells) });
  }

  // Numbered paragraphs in a row as one list, nested by their level; a new numbering at the top starts another.
  let stack = null;
  function listItem(p, numId, ilvl) {
    const { ordered, start } = numbering(numId, ilvl);
    const fresh = () => ({ type: 'list', ordered, items: [], ...(ordered && start !== 1 ? { start } : {}) });
    if (!stack || (ilvl <= stack[0].level && numId !== stack[0].numId)) {
      stack = [{ list: fresh(), level: ilvl, numId }];
      blocks.push(stack[0].list);
    }
    while (stack.length > 1 && ilvl < stack.at(-1).level) stack.pop();
    if (ilvl > stack.at(-1).level) {
      const items = stack.at(-1).list.items;
      if (!items.length) items.push({ content: [] });
      const list = fresh();
      (items.at(-1).children ??= []).push(list);
      stack.push({ list, level: ilvl, numId });
    }
    stack.at(-1).list.items.push({ content: p.content });
  }

  function walk(el) {
    for (const c of kids(el)) {
      if (c.name === 'tbl') {
        stack = null;
        table(c);
      } else if (c.name === 'p') {
        const pPr = kid(c, 'pPr');
        const s = style(val(kid(pPr, 'pStyle')));
        const numPr = kid(pPr, 'numPr') ?? s.numPr;
        const numId = val(kid(numPr, 'numId'));
        const outline = val(kid(pPr, 'outlineLvl'));
        const level = outline !== undefined && Number(outline) < 6 ? Number(outline) + 1 : s.level;
        const listed = numId && numId !== '0' && level === undefined && !s.title;
        const p = paragraph(c, listed ? 'list' : undefined);
        if (listed) {
          if (p.content.length) listItem(p, numId, Number(val(kid(numPr, 'ilvl')) ?? 0));
          continue;
        }
        if (!p.content.length && !p.images.length) continue;
        stack = null;
        const words = p.content.map((n) => n.value ?? '').join('');
        if (s.title && title === undefined && p.content.every((n) => n.type === 'text')) title = words;
        else if (p.content.length) blocks.push(level !== undefined || s.title ? { type: 'heading', level: level ?? 1, content: p.content } : { type: 'paragraph', content: p.content });
        blocks.push(...p.images);
      } else if (c.name !== 'sectPr') walk(c);
    }
  }
  walk(body);
  // An item is its inline content alone unless it holds a nested list.
  const tidy = (b) => b.type === 'list' && b.items.forEach((it, i) => (b.items[i] = it.children ? (it.children.forEach(tidy), it) : it.content));
  blocks.forEach(tidy);
  const doc = { ...(title ? { title } : {}), blocks };
  return { ...(ids ? withIds(doc, notices) : { doc, notices }), images: written };
}

function refuse() {
  throw new Error('no document');
}
