// SPDX-License-Identifier: Apache-2.0
// `portable-doc import` of a Word file (.docx): word/document.xml read with its styles, numbering and
// relationships. Title and heading styles (or outline levels) become the title and headings, numbered
// paragraphs nested lists, w:tbl a table, hyperlinks links, bold, italic, strike and monospace runs marks,
// and embedded pictures image blocks written beside the doc. Other content keeps its text.

import fs from 'node:fs';
import path from 'node:path';
import { withIds } from './import-ids.js';
import { readWords } from './shared.js';
import { unzip } from './unzip.js';
import { shown } from './words.js';

/** Whether `file` names a Word file. */
export const isDocx = (file) => typeof file === 'string' && file.toLowerCase().endsWith('.docx');

/** A .docx file's bytes as { name, text } (text a Buffer), or { name, failure } as read gives it. */
export function readDocxFile(file) {
  try {
    return { name: shown(file), text: fs.readFileSync(file) };
  } catch (error) {
    return { name: shown(file), failure: { kind: 'read', message: readWords(error) } };
  }
}

// ── XML: a tree of { name, attrs, kids }, text as strings ──────────────────

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const codePoint = (n) => (n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '');
const decode = (s) => s.replace(/&(#[xX][0-9a-fA-F]+|#\d+|\w+);/g, (m, e) => (e[0] !== '#' ? ENTITIES[e] ?? m : codePoint(/x/i.test(e[1]) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))));
const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)([^>]*?)(\/?)>|([^<]+)/g;

export function parseXml(text) {
  const root = { name: '', attrs: {}, kids: [] };
  const stack = [root];
  for (const [, cdata, close, open, attrText, empty, chars] of text.matchAll(TOKEN)) {
    const top = stack.at(-1);
    if (chars !== undefined || cdata !== undefined) top.kids.push(cdata ?? decode(chars));
    else if (close !== undefined) {
      const at = stack.findLastIndex((el) => el.name === close);
      if (at > 0) stack.length = at;
    } else if (open !== undefined) {
      const attrs = {};
      for (const [, k, v1, v2] of attrText.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[k] = decode(v1 ?? v2);
      const el = { name: open, attrs, kids: [] };
      top.kids.push(el);
      if (!empty) stack.push(el);
    }
  }
  return root;
}

const els = (el, name) => (el?.kids ?? []).filter((k) => typeof k === 'object' && (!name || k.name === name));
const kid = (el, name) => els(el, name)[0];
const val = (el, name) => kid(el, name)?.attrs['w:val'];
const deep = (el, name, out = []) => {
  for (const k of els(el)) (k.name === name ? out.push(k) : deep(k, name, out));
  return out;
};
const on = (el) => (el ? !['0', 'false', 'off', 'none'].includes(String(el.attrs['w:val'] ?? 'true').toLowerCase()) : undefined);
const MONO = /mono|courier|consolas|menlo|monaco|lucida console|code/i;

/** A run's marks from its w:rPr: { bold, italic, strike, code }, each true, false or undefined (not said). */
const runMarks = (rPr) => {
  const fonts = kid(rPr, 'w:rFonts')?.attrs;
  return {
    bold: on(kid(rPr, 'w:b')),
    italic: on(kid(rPr, 'w:i')),
    strike: on(kid(rPr, 'w:strike')) || on(kid(rPr, 'w:dstrike')),
    code: fonts ? MONO.test(fonts['w:ascii'] ?? fonts['w:hAnsi'] ?? '') : undefined,
  };
};
const PLAIN = { bold: undefined, italic: undefined, strike: undefined, code: undefined };
const over = (base, top) => Object.fromEntries(Object.keys(base).map((k) => [k, top[k] ?? base[k]]));

const IMAGE_TYPES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']);
const SAFE_HREF = /^(?:https?:|mailto:|#|[^:]*$)/i;
const fail = (message) => ({ failure: { kind: 'read', message: `not a Word file import reads: ${message}` } });

/**
 * A .docx file's bytes as { doc, notices, images }, or { failure: { kind: 'read', message } }. `images` is the
 * file name start for pictures ('report' gives report-image-1.png): each is an image block and an entry
 * { name, data } in images to write beside the doc; left undefined (a doc on stdout), pictures are left out
 * with one notice. Each other thing left out is one notice. With `ids`, withIds.
 */
export function readDocx(bytes, { ids = false, images: stem } = {}) {
  let pkg, main, part;
  try {
    pkg = unzip(bytes);
    const top = pkg.has('_rels/.rels') ? relations(pkg, '_rels/.rels', '') : new Map();
    main = [...top.values()].find((r) => r.type.endsWith('/officeDocument'))?.target ?? 'word/document.xml';
    part = parseXml(pkg.read(main).toString('utf8'));
  } catch (error) {
    return fail(error.message);
  }
  const dir = path.posix.dirname(main);
  const rels = relationsOr(pkg, `${dir}/_rels/${path.posix.basename(main)}.rels`, dir);
  const partOf = (type, fallback) => {
    const name = [...rels.values()].find((r) => r.type.endsWith(`/${type}`))?.target ?? `${dir}/${fallback}`;
    try {
      return pkg.has(name) ? parseXml(pkg.read(name).toString('utf8')) : null;
    } catch {
      return null;
    }
  };
  const styles = readStyles(partOf('styles', 'styles.xml'));
  const numbering = readNumbering(partOf('numbering', 'numbering.xml'));
  const prefix = stem === undefined ? undefined : String(stem).replace(/[^A-Za-z0-9._-]+/g, '-') || 'doc';

  const blocks = [];
  const notices = [];
  const files = [];
  const written = new Map();
  let title;
  let leftOut = 0;
  let lists = []; // the open list blocks, one per level
  const counts = new Map(); // `${numId}:${level}` → items so far, so a list broken by a paragraph counts on
  const at = () => `/blocks/${blocks.length}`;
  const drop = (code, fix) => notices.push({ code, path: at(), fix });
  const push = (block) => {
    lists = [];
    blocks.push(block);
  };

  // A paragraph's runs as segments { text, href, bold, italic, strike, code }; pictures to `drawings`.
  function segments(p, base, drawings) {
    const segs = [];
    const walk = (el, href) => {
      for (const k of els(el)) {
        if (k.name === 'w:r') run(k, href);
        else if (k.name === 'w:hyperlink') {
          const rel = rels.get(k.attrs['r:id']);
          const to = rel?.target ?? (k.attrs['w:anchor'] ? `#${k.attrs['w:anchor']}` : undefined);
          const keep = rel?.external && SAFE_HREF.test(to);
          if (to && !keep) drop('docx_link_left_out', `${k.attrs['w:anchor'] ? 'a link inside the document' : 'a link that is not http, https or mailto'} kept as its text`);
          walk(k, keep ? to : href);
        } else if (['w:ins', 'w:smartTag', 'w:customXml', 'w:sdt', 'w:sdtContent', 'w:fldSimple', 'w:dir', 'w:bdo', 'w:moveTo'].includes(k.name)) walk(k, href);
        else if (k.name === 'm:oMath' || k.name === 'm:oMathPara') {
          drop('docx_equation_kept_as_text', 'write the equation as an equation block');
          segs.push({ text: deep(k, 'm:t').map((t) => t.kids.join('')).join(''), ...base, href });
        }
      }
    };
    const run = (r, href) => {
      const style = styles.get(val(kid(r, 'w:rPr'), 'w:rStyle'));
      const marks = over(over(base, style?.marks ?? PLAIN), runMarks(kid(r, 'w:rPr')));
      const add = (text) => segs.push({ text, href, ...marks });
      const inner = (k) => {
        if (k.name === 'w:t') add(k.kids.filter((t) => typeof t === 'string').join(''));
        else if (k.name === 'w:tab') add('\t');
        else if (k.name === 'w:cr' || (k.name === 'w:br' && !['page', 'column'].includes(k.attrs['w:type']))) add('\n');
        else if (k.name === 'w:noBreakHyphen') add('-');
        else if (k.name === 'w:drawing') drawings.push(k);
        else if (k.name === 'mc:AlternateContent') els(kid(k, 'mc:Choice')).forEach(inner);
        else if (k.name === 'w:pict' || k.name === 'w:object') drop('docx_object_left_out', 'save the object as a picture to keep it');
        else if (k.name === 'w:footnoteReference' || k.name === 'w:endnoteReference') drop('docx_note_left_out', 'move the note text into the doc');
      };
      els(r).forEach(inner);
    };
    walk(p);
    return segs;
  }

  // Segments as inline nodes: link outermost, then strong, em and strikethrough around text or code.
  function inline(segs) {
    const merged = [];
    const same = (a, b) => ['href', 'bold', 'italic', 'strike', 'code'].every((k) => (a[k] || undefined) === (b[k] || undefined));
    for (const s of segs) {
      if (!s.text) continue;
      const last = merged.at(-1);
      if (last && same(last, s)) last.text += s.text;
      else merged.push({ ...s });
    }
    const node = (s) => {
      let n = s.code ? { type: 'code', value: s.text } : { type: 'text', value: s.text };
      for (const [k, type] of [['strike', 'strikethrough'], ['italic', 'em'], ['bold', 'strong']]) if (s[k]) n = { type, children: [n] };
      return n;
    };
    const out = [];
    for (const s of merged) {
      const last = out.at(-1);
      if (s.href && last?.type === 'link' && last.href === s.href) last.children.push(node(s));
      else out.push(s.href ? { type: 'link', href: s.href, children: [node(s)] } : node(s));
    }
    return out;
  }
  const textOf = (segs) => segs.map((s) => s.text).join('');

  function picture(drawing) {
    const blip = deep(drawing, 'a:blip')[0];
    if (!blip) {
      const boxes = deep(drawing, 'w:txbxContent');
      if (boxes.length) boxes.forEach((b) => body(b));
      else drop('docx_drawing_left_out', 'save the chart or shape as a picture to keep it');
      return;
    }
    const docPr = deep(drawing, 'wp:docPr')[0]?.attrs ?? {};
    const alt = String(docPr.descr || docPr.title || '').trim();
    const rel = rels.get(blip.attrs['r:embed']);
    const type = path.posix.extname(rel?.target ?? '').slice(1).toLowerCase();
    if (!rel || rel.external) return drop('docx_image_left_out', 'embed the picture in the file rather than link it');
    if (!IMAGE_TYPES.has(type)) return drop('docx_image_left_out', `a .${type} picture: save it as PNG or JPEG`);
    if (prefix === undefined) return void leftOut++;
    let name = written.get(rel.target);
    if (!name) {
      try {
        name = `${prefix}-image-${written.size + 1}.${type === 'jpeg' ? 'jpg' : type}`;
        files.push({ name, data: pkg.read(rel.target) });
        written.set(rel.target, name);
      } catch (error) {
        return drop('docx_image_left_out', `the picture cannot be read: ${error.message}`);
      }
    }
    push({ type: 'image', src: name, ...(alt ? { alt } : {}) });
  }

  function listItem(numId, level, content) {
    const key = (l) => `${numId}:${l}`;
    const fmt = numbering(numId, level);
    if (lists.length && lists[0].numId !== numId) lists = [];
    level = Math.min(level, lists.length);
    lists.length = Math.min(lists.length, level + 1);
    for (const k of counts.keys()) if (k.startsWith(`${numId}:`) && Number(k.split(':')[1]) > level) counts.delete(k);
    if (lists.length === level) {
      const block = { type: 'list', ordered: fmt.ordered, items: [] };
      const start = fmt.start + (counts.get(key(level)) ?? 0);
      if (fmt.ordered && start !== 1) block.start = start;
      if (level === 0) blocks.push(block);
      else {
        const parent = lists[level - 1].block.items;
        const last = parent.at(-1);
        if (Array.isArray(last)) parent[parent.length - 1] = { content: last, children: [block] };
        else (last.children ??= []).push(block);
      }
      lists.push({ numId, block });
    }
    lists[level].block.items.push(content);
    counts.set(key(level), (counts.get(key(level)) ?? 0) + 1);
  }

  function paragraph(p) {
    const pPr = kid(p, 'w:pPr');
    const style = styles.get(val(pPr, 'w:pStyle')) ?? styles.get(styles.normal) ?? {};
    const outline = val(pPr, 'w:outlineLvl');
    const level = outline === undefined ? style.level : Number(outline) < 9 ? Math.min(Number(outline) + 1, 6) : 0;
    const drawings = [];
    const segs = segments(p, level || style.title ? PLAIN : style.marks ?? PLAIN, drawings);
    const text = textOf(segs).trim();
    const numPr = kid(pPr, 'w:numPr') ?? style.numPr;
    const numId = val(numPr, 'w:numId');
    if (style.title && title === undefined && text) title = text;
    else if (level && text) push({ type: 'heading', level, content: inline(segs) });
    else if (numId && numId !== '0' && !level) listItem(numId, Math.min(Number(val(numPr, 'w:ilvl') ?? 0) || 0, 8), inline(segs));
    else if (text) push({ type: style.title ? 'heading' : 'paragraph', ...(style.title ? { level: 1 } : {}), content: inline(segs) });
    drawings.forEach(picture);
  }

  function cell(tc) {
    const segs = [];
    for (const k of els(tc)) {
      const drawings = [];
      if (segs.length && (k.name === 'w:p' || k.name === 'w:tbl')) segs.push({ text: '\n' });
      if (k.name === 'w:p') segs.push(...segments(k, PLAIN, drawings));
      else if (k.name === 'w:tbl') {
        drop('docx_table_kept_as_text', 'a table inside a table keeps its text');
        segs.push({ text: deep(k, 'w:t').map((t) => t.kids.join('')).join(' ') });
      }
      if (drawings.length) drop('docx_image_left_out', 'a picture inside a table: move it out of the table');
    }
    while (segs.at(-1)?.text === '\n') segs.pop();
    return inline(segs);
  }

  function table(tbl) {
    const grid = els(tbl, 'w:tr').map((tr) => ({
      head: on(kid(kid(tr, 'w:trPr'), 'w:tblHeader')),
      cells: els(tr, 'w:tc').flatMap((tc) => [cell(tc), ...Array.from({ length: Math.max(0, Math.min(Number(val(kid(tc, 'w:tcPr'), 'w:gridSpan')) || 1, 64) - 1) }, () => [])]),
    }));
    if (!grid.length) return;
    const width = Math.max(...grid.map((r) => r.cells.length));
    const row = (r) => [...r.cells, ...Array.from({ length: width - r.cells.length }, () => [])];
    const rows = (grid[0].head ? grid.slice(1) : grid).map(row);
    push(grid[0].head ? { type: 'table', head: row(grid[0]), rows } : { type: 'table', rows });
  }

  function body(el) {
    for (const k of els(el)) {
      if (k.name === 'w:p') paragraph(k);
      else if (k.name === 'w:tbl') table(k);
      else if (k.name === 'w:sdt') body(kid(k, 'w:sdtContent'));
      else if (['w:customXml', 'w:ins', 'w:moveTo'].includes(k.name)) body(k);
    }
  }

  const root = kid(kid(part, 'w:document'), 'w:body');
  if (!root) return fail(`${main} has no w:body`);
  try {
    body(root);
  } catch (error) {
    return fail(error.message); // nesting past the stack, in a damaged file
  }
  if (leftOut) notices.push({ code: 'docx_images_left_out', path: '/blocks', count: leftOut, fix: 'give -o so each picture is written beside the doc' });
  const doc = { ...(title ? { title } : {}), blocks };
  return { ...(ids ? withIds(doc, notices) : { doc, notices }), images: files };
}

// A part's relationships, Id → { type, target (a path in the package, or the address), external }.
function relations(pkg, name, dir) {
  const map = new Map();
  for (const r of els(kid(parseXml(pkg.read(name).toString('utf8')), 'Relationships'), 'Relationship')) {
    const external = r.attrs.TargetMode === 'External';
    const target = String(r.attrs.Target ?? '');
    map.set(r.attrs.Id, { type: String(r.attrs.Type ?? ''), external, target: external ? target : target.startsWith('/') ? target.slice(1) : path.posix.normalize(path.posix.join(dir, target)) });
  }
  return map;
}
function relationsOr(pkg, name, dir) {
  try {
    return pkg.has(name) ? relations(pkg, name, dir) : new Map();
  } catch {
    return new Map();
  }
}

// Paragraph and character styles by id: { level, title, numPr, marks }, each style's basedOn chain followed.
function readStyles(xml) {
  const raw = new Map(els(kid(xml, 'w:styles'), 'w:style').map((s) => [s.attrs['w:styleId'], s]));
  const out = new Map();
  const info = (id, depth = 0) => {
    if (out.has(id)) return out.get(id);
    const s = raw.get(id);
    if (!s || depth > 20) return undefined;
    const base = info(val(s, 'w:basedOn'), depth + 1) ?? { level: 0, title: false, numPr: undefined, marks: PLAIN };
    const name = String(val(s, 'w:name') ?? '').toLowerCase();
    const heading = /^heading ([1-9])$/.exec(name);
    const outline = val(kid(s, 'w:pPr'), 'w:outlineLvl');
    const level = heading ? Math.min(Number(heading[1]), 6) : outline !== undefined ? (Number(outline) < 9 ? Math.min(Number(outline) + 1, 6) : 0) : base.level;
    const style = { level, title: name === 'title' || (base.title && !heading), numPr: kid(kid(s, 'w:pPr'), 'w:numPr') ?? base.numPr, marks: over(base.marks, runMarks(kid(s, 'w:rPr'))) };
    out.set(id, style);
    return style;
  };
  for (const id of raw.keys()) info(id);
  out.normal = [...raw.values()].find((s) => s.attrs['w:type'] === 'paragraph' && on({ attrs: { 'w:val': s.attrs['w:default'] ?? '0' } }))?.attrs['w:styleId'];
  return out;
}

// numId and level → { ordered, start }, from numbering.xml's num and abstractNum (a startOverride kept).
function readNumbering(xml) {
  const root = kid(xml, 'w:numbering');
  const abstract = new Map(els(root, 'w:abstractNum').map((a) => [a.attrs['w:abstractNumId'], a]));
  const nums = new Map(els(root, 'w:num').map((n) => [n.attrs['w:numId'], n]));
  return (numId, level) => {
    const num = nums.get(numId);
    const lvl = els(abstract.get(val(num, 'w:abstractNumId')), 'w:lvl').find((l) => Number(l.attrs['w:ilvl']) === level);
    const override = els(num, 'w:lvlOverride').find((o) => Number(o.attrs['w:ilvl']) === level);
    const start = Number(val(override, 'w:startOverride') ?? val(lvl, 'w:start') ?? 1);
    const fmt = val(lvl, 'w:numFmt') ?? 'decimal';
    return { ordered: fmt !== 'bullet' && fmt !== 'none', start: Number.isSafeInteger(start) ? start : 1 };
  };
}
