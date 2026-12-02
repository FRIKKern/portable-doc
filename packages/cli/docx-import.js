// SPDX-License-Identifier: Apache-2.0
// `portable-doc import` of a Word file (.docx): unzip.js opens it, word/document.xml is read with its
// styles, numbering and relationships. Title and heading styles (or outline levels) become the title and
// headings, numbered and bulleted paragraphs nested lists, tables tables, hyperlinks links, bold, italic,
// strike and monospace runs marks, pictures image blocks written beside the doc. Anything else keeps its words.

import fs from 'node:fs';
import path from 'node:path';
import { withIds } from './import-ids.js';
import { read, readWords } from './shared.js';
import { unzip } from './unzip.js';
import { shown } from './words.js';

export const isDocx = (file) => typeof file === 'string' && /\.docx$/i.test(file);

/** One input as read() gives it, but a .docx file's `text` is its bytes. */
export async function readInput(file, io) {
  if (!isDocx(file)) return read(file, io);
  try {
    return { name: shown(file), text: fs.readFileSync(file) };
  } catch (error) {
    return { name: shown(file), failure: { kind: 'read', message: readWords(error) } };
  }
}

// ── XML: elements as { name, attrs, children }, text as strings ──────────────────────────────
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = (n) => (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '');
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e) => (e[0] !== '#' ? ENTITIES[e] ?? m : point(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))));
const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<(\/?)([^\s>/]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;

function parseXml(s) {
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  for (const [, cdata, close, name, rest, selfClose, chars] of s.matchAll(TOKEN)) {
    if (chars !== undefined || cdata !== undefined) stack.at(-1).children.push(cdata ?? decode(chars));
    else if (!name) continue;
    else if (close) {
      const at = stack.findLastIndex((el) => el.name === name);
      if (at > 0) stack.length = at;
    } else {
      const attrs = {};
      for (const [, key, a, b] of rest.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[key] = decode(a ?? b);
      const el = { name, attrs, children: [] };
      stack.at(-1).children.push(el);
      if (!selfClose) stack.push(el);
    }
  }
  return root;
}
const els = (el, name) => (el?.children ?? []).filter((c) => typeof c !== 'string' && (!name || c.name === name));
const one = (el, name) => els(el, name)[0];
const val = (el, key = 'w:val') => el?.attrs[key];
const on = (el) => !!el && !['0', 'false', 'off', 'none'].includes(val(el) ?? '');
// The first element named `name` under `el`, at any depth.
function deep(el, name) {
  for (const c of els(el)) {
    const hit = c.name === name ? c : deep(c, name);
    if (hit) return hit;
  }
}

// ── parts ────────────────────────────────────────────────────────────────────────────────────
const MONO = /^(?:consolas|courier(?: new)?|menlo|monaco|lucida console|source code pro|fira (?:code|mono)|dejavu sans mono|liberation mono|cascadia (?:code|mono)|sf mono|roboto mono|jetbrains mono)$/i;
const resolve = (from, target) => (target.startsWith('/') ? target.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(from), target)));

// A part's relationships, Id -> { type, target, external }; `file` the .rels part itself.
function relsOf(zipped, file) {
  const out = new Map();
  const xml = zipped.read(file);
  if (!xml) return out;
  for (const r of els(parseXml(xml.toString('utf8')).children.find((c) => typeof c !== 'string'), 'Relationship')) {
    out.set(r.attrs.Id, { type: (r.attrs.Type ?? '').split('/').pop(), target: r.attrs.Target ?? '', external: r.attrs.TargetMode === 'External' });
  }
  return out;
}

// Each paragraph style as { level } (0 the title, 1 to 6 a heading), { code }, { quote }, and its numbering.
function stylesOf(xml) {
  const styles = new Map();
  for (const s of els(one(xml, 'w:styles'), 'w:style')) {
    const id = s.attrs['w:styleId'];
    const name = (val(one(s, 'w:name')) ?? '').toLowerCase();
    const ppr = one(s, 'w:pPr');
    const outline = Number(val(one(ppr, 'w:outlineLvl')));
    const heading = /^heading ?([1-6])$/i.exec(id) ?? /^heading ([1-6])$/.exec(name);
    styles.set(id, {
      basedOn: val(one(s, 'w:basedOn')),
      level: id === 'Title' || name === 'title' ? 0 : heading ? Number(heading[1]) : outline >= 0 && outline <= 5 ? outline + 1 : undefined,
      code: /^(?:code|source ?code|html ?preformatted|preformatted ?text)$/i.test(id) || /^(?:code|source code|html preformatted)$/.test(name),
      quote: /^(?:intense)?quote$/i.test(id),
      numPr: one(ppr, 'w:numPr'),
    });
  }
  // A style's heading level from the style it is based on, when it has none of its own.
  const levelOf = (id, seen = new Set()) => {
    const s = styles.get(id);
    if (!s || seen.has(id)) return undefined;
    seen.add(id);
    return s.level ?? levelOf(s.basedOn, seen);
  };
  for (const [id, s] of styles) s.level = levelOf(id);
  return styles;
}

// Each numbering as numId -> ilvl -> { ordered, start }.
function numberingOf(xml) {
  const root = one(xml, 'w:numbering');
  const levels = (el) => new Map(els(el, 'w:lvl').map((l) => [l.attrs['w:ilvl'], { ordered: !['bullet', 'none'].includes(val(one(l, 'w:numFmt')) ?? 'decimal'), start: Number(val(one(l, 'w:start')) ?? 1) }]));
  const abstracts = new Map(els(root, 'w:abstractNum').map((a) => [a.attrs['w:abstractNumId'], levels(a)]));
  const nums = new Map();
  for (const n of els(root, 'w:num')) {
    const lv = new Map(abstracts.get(val(one(n, 'w:abstractNumId'))) ?? []);
    for (const o of els(n, 'w:lvlOverride')) {
      const start = val(one(o, 'w:startOverride'));
      const own = one(o, 'w:lvl') ? levels({ children: [one(o, 'w:lvl')] }).get(one(o, 'w:lvl').attrs['w:ilvl']) : undefined;
      const base = own ?? lv.get(o.attrs['w:ilvl']) ?? { ordered: true, start: 1 };
      lv.set(o.attrs['w:ilvl'], start === undefined ? base : { ...base, start: Number(start) });
    }
    nums.set(n.attrs['w:numId'], lv);
  }
  return nums;
}

// ── inline ───────────────────────────────────────────────────────────────────────────────────
const sameMarks = (a, b) => a.bold === b.bold && a.italic === b.italic && a.strike === b.strike && a.code === b.code && a.href === b.href;

/** Runs [{ text, bold, italic, strike, code, href }] as inline nodes: text or code, in marks, in links. */
function nodesOf(runs) {
  const merged = [];
  for (const r of runs) {
    if (r.text === '') continue;
    if (merged.length && sameMarks(merged.at(-1), r)) merged.at(-1).text += r.text;
    else merged.push({ ...r });
  }
  const out = [];
  for (const r of merged) {
    let node = r.code ? { type: 'code', value: r.text } : { type: 'text', value: r.text };
    if (r.strike) node = { type: 'strikethrough', children: [node] };
    if (r.italic) node = { type: 'em', children: [node] };
    if (r.bold) node = { type: 'strong', children: [node] };
    const last = out.at(-1);
    if (r.href && last?.type === 'link' && last.href === r.href) last.children.push(node);
    else out.push(r.href ? { type: 'link', href: r.href, children: [node] } : node);
  }
  return out;
}
const plainOf = (runs) => runs.map((r) => r.text).join('');

/**
 * A .docx file's bytes as { doc, notices, images }, or { failure: { kind: 'read', message } } when it is
 * not a Word file import reads. `images` is the file name start for pictures ('report' gives
 * report-image-1.png): each is an image block and an entry { name, data } in images to write beside the
 * doc; left undefined (a doc on stdout), pictures are left out with one notice. With `ids`, withIds.
 */
export function readDocx(bytes, { ids = false, images: stem } = {}) {
  try {
    return convert(bytes, stem, ids);
  } catch (error) {
    return { failure: { kind: 'read', message: `not a Word file import reads: ${error?.code === 'ZIP' ? error.message : error instanceof RangeError ? 'it nests too deeply' : 'its document cannot be read'}` } };
  }
}

function convert(bytes, stem, ids) {
  const zipped = unzip(bytes);
  const office = [...relsOf(zipped, '_rels/.rels').values()].find((r) => r.type === 'officeDocument');
  const part = office ? resolve('', office.target) : 'word/document.xml';
  const main = zipped.read(part);
  if (!main) throw Object.assign(new Error(`it has no ${part}`), { code: 'ZIP' });
  const rels = relsOf(zipped, `${path.posix.dirname(part)}/_rels/${path.posix.basename(part)}.rels`.replace(/^\.\//, ''));
  const partOf = (type) => [...rels.values()].find((r) => r.type === type && !r.external);
  const xmlOf = (type) => (partOf(type) ? zipped.read(resolve(part, partOf(type).target)) : undefined);
  const styles = stylesOf(parseXml(xmlOf('styles')?.toString('utf8') ?? ''));
  const numbering = numberingOf(parseXml(xmlOf('numbering')?.toString('utf8') ?? ''));
  const body = one(one(parseXml(main.toString('utf8')), 'w:document'), 'w:body');

  const blocks = [];
  const notices = [];
  const files = [];
  const pictures = new Map(); // zip path -> file name
  let title;
  let leftOut = 0;
  const at = () => `/blocks/${blocks.length}`;
  const drop = (code, fix) => notices.push({ code, path: at(), fix });

  // A picture's zip path, file name and alt text, or a notice when it cannot be had.
  function picture(drawing) {
    const blip = deep(drawing, 'a:blip');
    const rel = rels.get(blip?.attrs['r:embed']);
    if (!rel || rel.external) return drop('docx_image_left_out', 'a linked picture is not in the file; embed it in Word'), null;
    const from = resolve(part, rel.target);
    if (!zipped.has(from)) return drop('docx_image_left_out', `the picture ${shown(from)} is not in the file`), null;
    if (stem === undefined) return leftOut++, null;
    let name = pictures.get(from);
    if (!name) {
      const ext = (/\.([a-z0-9]{1,5})$/i.exec(from)?.[1] ?? 'bin').toLowerCase();
      name = `${stem}-image-${pictures.size + 1}.${ext}`;
      pictures.set(from, name);
      files.push({ name, data: zipped.read(from) });
    }
    const props = deep(drawing, 'wp:docPr') ?? deep(drawing, 'pic:cNvPr');
    const alt = (props?.attrs.descr || props?.attrs.title || '').replace(/\s+/g, ' ').trim();
    return { type: 'image', src: name, ...(alt ? { alt } : {}) };
  }

  // A paragraph's runs and pictures. Footnote and comment marks are left out, one notice each.
  function inline(el, marks = {}, out = { runs: [], images: [] }) {
    for (const c of els(el)) {
      switch (c.name) {
        case 'w:pPr': case 'w:rPr': case 'w:del': case 'w:moveFrom': case 'w:instrText': case 'w:fldChar': break;
        // Word writes a shape twice, a new form and an old one: the first only.
        case 'mc:AlternateContent': inline(one(c, 'mc:Choice') ?? one(c, 'mc:Fallback'), marks, out); break;
        case 'w:r': {
          const rpr = one(c, 'w:rPr');
          const font = one(rpr, 'w:rFonts');
          const runStyle = val(one(rpr, 'w:rStyle')) ?? '';
          const own = {
            bold: marks.bold || on(one(rpr, 'w:b')) || /^strong$/i.test(runStyle),
            italic: marks.italic || on(one(rpr, 'w:i')) || /^emphasis$/i.test(runStyle),
            strike: marks.strike || on(one(rpr, 'w:strike')) || on(one(rpr, 'w:dstrike')),
            code: marks.code || MONO.test(font?.attrs['w:ascii'] ?? font?.attrs['w:hAnsi'] ?? '') || /code|verbatim/i.test(runStyle),
            href: marks.href,
          };
          inline(c, own, out);
          break;
        }
        case 'w:t': case 'm:t': out.runs.push({ ...marks, text: c.children.filter((t) => typeof t === 'string').join('') }); break;
        case 'w:tab': out.runs.push({ ...marks, text: '\t' }); break;
        case 'w:br': case 'w:cr': if (val(c, 'w:type') !== 'page') out.runs.push({ ...marks, text: '\n' }); break;
        case 'w:noBreakHyphen': out.runs.push({ ...marks, text: '‑' }); break;
        case 'w:footnoteReference': case 'w:endnoteReference': case 'w:commentReference':
          drop('docx_note_left_out', `a ${c.name.slice(2).replace('Reference', '')} is left out; move its words into the text`);
          break;
        case 'w:drawing': case 'w:pict': case 'w:object': {
          if (out.cell && deep(c, 'a:blip')) drop('docx_image_left_out', 'a picture in a table cell is left out; move it out of the table');
          else if (deep(c, 'a:blip')) {
            const image = picture(c);
            if (image) out.images.push(image);
          } else inline(c, marks, out); // a text box keeps its words
          break;
        }
        case 'w:hyperlink': {
          const rel = rels.get(c.attrs['r:id']);
          // A web or mail address only; a link to a bookmark keeps its words, as the doc has no such anchor.
          const href = rel?.external && /^(?:https?|mailto|tel):/i.test(rel.target.trim()) ? rel.target.trim() : undefined;
          inline(c, { ...marks, href: marks.href ?? href }, out);
          break;
        }
        default: inline(c, marks, out);
      }
    }
    return out;
  }

  // Lists: open lists by level, counters per numbering and level so a list carries on its numbers.
  let open = []; // [{ level, key, block }]
  const counts = new Map();
  const closeLists = () => (open = []);
  function listItem(num, level, content, images) {
    const kind = numbering.get(num)?.get(String(level)) ?? { ordered: false, start: 1 };
    const key = `${num}:${level}:${kind.ordered}`;
    for (const k of [...counts.keys()]) if (k.startsWith(`${num}:`) && Number(k.split(':')[1]) > level) counts.delete(k);
    const n = counts.get(key) ?? kind.start;
    counts.set(key, n + 1);
    while (open.length && open.at(-1).level > level) open.pop();
    if (open.length && open.at(-1).level === level && open.at(-1).key !== key) open.pop();
    if (!open.length || open.at(-1).level < level) {
      const block = { type: 'list', ordered: kind.ordered, ...(kind.ordered && n !== 1 ? { start: n } : {}), items: [] };
      if (open.length) {
        const items = open.at(-1).block.items;
        const last = items.at(-1);
        (last.children ??= []).push(block);
      } else blocks.push(block);
      open.push({ level, key, block });
    }
    open.at(-1).block.items.push({ content, ...(images.length ? { children: images } : {}) });
  }

  function paragraph(p) {
    const ppr = one(p, 'w:pPr');
    const style = styles.get(val(one(ppr, 'w:pStyle'))) ?? {};
    const outline = Number(val(one(ppr, 'w:outlineLvl')));
    const level = outline >= 0 && outline <= 5 ? outline + 1 : style.level;
    const { runs, images } = inline(p);
    const words = plainOf(runs);
    const content = nodesOf(runs);
    const numPr = one(ppr, 'w:numPr') ?? (level === undefined ? style.numPr : undefined);
    const num = val(one(numPr, 'w:numId'));
    if (num && num !== '0' && level === undefined && (words.trim() || images.length)) {
      listItem(num, Number(val(one(numPr, 'w:ilvl')) ?? 0), content, images);
      return;
    }
    if (!words.trim()) {
      blocks.push(...images); // an empty paragraph between list items does not end the list
      if (images.length) closeLists();
      return;
    }
    closeLists();
    const last = blocks.at(-1);
    if (level === 0 && title === undefined) title = words.replace(/\s+/g, ' ').trim();
    else if (level !== undefined) blocks.push({ type: 'heading', level: Math.max(1, level), content });
    else if (style.code && last?.type === 'code' && last.docx) last.value += `\n${words}`;
    else if (style.code) blocks.push({ type: 'code', value: words, docx: true });
    else blocks.push({ type: style.quote ? 'blockquote' : 'paragraph', content });
    blocks.push(...images);
  }

  // A table: its first row the head when Word marks it a header row; a cell's paragraphs joined by line breaks.
  function table(tbl) {
    closeLists();
    const rows = els(tbl, 'w:tr').map((tr) => ({
      head: on(one(one(tr, 'w:trPr'), 'w:tblHeader')),
      cells: els(tr, 'w:tc').map((tc) => {
        const runs = [];
        const paras = [];
        const walk = (el) => els(el).forEach((c) => (c.name === 'w:p' ? paras.push(c) : walk(c)));
        walk(tc);
        paras.forEach((p, i) => {
          const got = inline(p, {}, { runs: [], images: [], cell: true });
          if (i && plainOf(got.runs)) runs.push({ text: '\n' });
          runs.push(...got.runs);
        });
        return nodesOf(runs);
      }),
    }));
    if (!rows.length) return;
    const width = Math.max(...rows.map((r) => r.cells.length));
    const pad = (cells) => Array.from({ length: width }, (_, i) => cells[i] ?? []);
    const head = rows[0].head ? pad(rows.shift().cells) : undefined;
    blocks.push({ type: 'table', ...(head ? { head } : {}), rows: rows.map((r) => pad(r.cells)) });
  }

  const walk = (el) => {
    for (const c of els(el)) {
      if (c.name === 'w:p') paragraph(c);
      else if (c.name === 'w:tbl') table(c);
      else if (c.name !== 'w:sectPr') walk(c); // content controls, custom XML: their paragraphs
    }
  };
  walk(body);
  for (const b of blocks) delete b.docx;
  if (leftOut) notices.push({ code: 'docx_images_left_out', path: '/blocks', count: leftOut, fix: 'give -o so each picture is written beside the doc' });
  const doc = { ...(title ? { title } : {}), blocks };
  return { ...(ids ? withIds(doc, notices) : { doc, notices }), images: files };
}
