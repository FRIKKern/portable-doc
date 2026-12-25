// SPDX-License-Identifier: Apache-2.0
// `import file.docx -o doc.json`: a Word file (Office Open XML) as a doc. word/document.xml is read with
// styles.xml (Title, heading and code styles, outline levels), numbering.xml (bullets, numbers and their start)
// and document.xml.rels (links, images), footnotes.xml and endnotes.xml (a [n] marker at each reference, the
// notes in one footnote block at the end); zip.js unzips it, with its inflate caps, and xml-read.js parses it.
// Consecutive code-styled or all-monospace paragraphs join into one code block.
// A numbered list that goes on after other words goes on with its next number, counted as Word does. An equation alone
// in its paragraph is an equation block, one among words is words (omml.js); lines with a checkbox are a checklist.
// A link to a bookmark in a heading (a table of contents entry, a cross-reference) is a #link to that heading's anchor.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, toPlainText } from '@portable-doc/text';
import { MAX_DEPTH } from '@portable-doc/validate';
import { anchors } from './anchors.js';
import { eachBlock, isHeading } from './block-walk.js';
import { writeDataImages } from './data-images.js';
import { withIds } from './import-ids.js';
import { boxBullet, boxed, makeChecklists, plainWords, QUOTE_STYLE } from './office-words.js';
import { readMath } from './omml.js';
import { UsageError, jsonText, readWords, sameFile, writeWords } from './shared.js';
import { symbolSign } from './symbol-fonts.js';
import { shown } from './words.js';
import { elements, localName, parseXml } from './xml-read.js';
import { unzip } from './zip.js';

export const isDocx = (file) => typeof file === 'string' && /\.docx$/i.test(file);

// Monospace font families: whole-word mono/monospace (never proportional names like "Monotype Corsiva") plus known fixed-width faces.
const MONO = /\b(?:consolas|courier(?:\s*new)?|menlo|monaco|lucida\s+console|source\s*code|fira\s*code|cascadia|inconsolata|anonymous\s+pro|cousine|fixedsys|mono(?:space)?)\b|(?:sf|jetbrains|dejavu\s*sans|liberation|fira|roboto|ubuntu|noto\s*sans|droid\s*sans|ibm\s*plex|andale|pt)mono\b/i;
// Paragraph styles that hold code: Word's HTML Preformatted and Macro Text, Pandoc's Source Code, our own Code,
// and language-named styles such as "Code Python" (generic suffixes like "Code Block" keep no language).
const CODE_WORD = '(?:block|listing|snippet|sample|example|paragraph|text|style|char|inline)';
const CODE_STYLE = new RegExp(`^(?:(?:source\\s*)?code(?:[\\s:_-]*${CODE_WORD})?|html\\s*preformatted|preformatted(?:\\s*text)?|macro(?:\\s*text)?|verbatim)$`, 'i');
const CODE_LANG = /^(?:code|source\s*code)[\s:_-]+([a-z][a-z0-9+#._/-]*)$/i;
// Character styles explicitly marking inline code (never promoted to a code block by monospace font inference).
const INLINE_CODE_STYLE = /^(?:inline\s*code|code\s*char|verbatim\s*char)$/i;
const IMAGE = /\.(?:png|jpe?g|gif|webp)$/i;
const EMU_PER_PX = 9525;
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�');
// parseXml keeps an element's text as written; its five entities and character references read here.
const decode = (s) => s.replace(/&(?:#[xX]([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g, (m, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name]));
const kids = (node, name) => (node?.children ?? []).filter((c) => localName(c.name) === name);
const child = (node, name) => kids(node, name)[0];
// An attribute by its name without a prefix (w:val, r:id, r:embed).
const attr = (node, name) => (node ? Object.entries(node.attrs).find(([k]) => localName(k) === name)?.[1] : undefined);
// A toggle such as <w:b/> is on unless its val says 0, false, off or none.
const on = (node) => !!node && !/^(?:0|false|off|none)$/i.test(attr(node, 'val') ?? '');
const INSIDE = 'a link to a place within the document (its words kept)';
// A link to bookmark `name` until the heading anchors are known: no address import keeps (only http, https, mailto) starts so.
const BOOKMARK = 'bookmark:';
const safeHref = (href) => (/^(?:https?:|mailto:)/i.test(href ?? '') ? href.trim() : null);
const find = (node, name) => [...elements(node)].filter((e) => localName(e.name) === name);
// The elements named `name` under `node`, not those inside one found or inside a text box (w:txbxContent)
// below it: a drawing's own picture and its own text boxes, never a nested box's. Read without recursion.
function nearest(node, name) {
  const found = [];
  const stack = [...node.children].reverse();
  while (stack.length) {
    const n = stack.pop();
    const local = localName(n.name);
    if (local === name) found.push(n);
    else if (local !== 'txbxContent') for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
  }
  return found;
}

// The file's own properties (docProps/core.xml): title, creator, language, created and keywords; none when it has none or cannot be read.
function readCore(xml) {
  let root;
  try {
    root = parseXml(xml ?? '');
  } catch {
    return {};
  }
  const said = (name) => decode(find(root, name)[0]?.text ?? '').trim() || undefined;
  return Object.fromEntries(Object.entries({ title: said('title'), lang: said('language'), author: said('creator'), date: said('created'), tags: said('keywords') }).filter(([, v]) => v));
}

function readStyles(xml) {
  const styles = new Map();
  for (const s of xml ? kids(parseXml(xml), 'style') : []) {
    const pPr = child(s, 'pPr');
    styles.set(attr(s, 'styleId'), { name: attr(child(s, 'name'), 'val') ?? '', based: attr(child(s, 'basedOn'), 'val'), outline: attr(child(pPr, 'outlineLvl'), 'val'), numPr: child(pPr, 'numPr'), rPr: child(s, 'rPr') });
  }
  return styles;
}

// 'title', a heading level 1 to 6, or undefined: by the style's name or id (Word names them in English
// whatever the language of its ids), else its outline level, following basedOn; the paragraph's own outline level first.
function headingOf(styles, id, outline) {
  const level = (o) => (/^[0-5]$/.test(o ?? '') ? Number(o) + 1 : undefined);
  if (level(outline)) return level(outline);
  for (let n = 0; id !== undefined && n < 10; n++) {
    const s = styles.get(id);
    for (const said of [s?.name ?? '', id]) {
      if (/^title$/i.test(said)) return 'title';
      const m = /^heading\s*([1-6])$/i.exec(said);
      if (m) return Number(m[1]);
    }
    if (level(s?.outline)) return level(s.outline);
    id = s?.based;
  }
}

// Font name set on an rPr's rFonts element (ascii, hAnsi or cs).
const rFont = (rPr) => {
  const f = child(rPr, 'rFonts');
  return attr(f, 'ascii') ?? attr(f, 'hAnsi') ?? attr(f, 'cs');
};

// `{}` or `{ lang }` when the style (or one it is based on) is a code style, else null.
function codeStyleOf(styles, id) {
  for (let n = 0; id !== undefined && n < 10; n++) {
    const s = styles.get(id);
    if (/^CodeLang_/.test(id) && s?.name) {
      const m = /^code\s+([\s\S]+)$/i.exec(s.name.trim());
      if (m) return { lang: m[1].trim().toLowerCase() };
    }
    for (const said of [s?.name ?? '', id]) {
      const t = said.trim();
      if (!t) continue;
      if (CODE_STYLE.test(t)) return {};
      const m = CODE_LANG.exec(t);
      if (m) return { lang: m[1].toLowerCase() };
    }
    id = s?.based;
  }
  return null;
}

// Whether the style (or one it is based on) is a quote's: Quote, Intense Quote, Pandoc's Block Text.
function quoteStyleOf(styles, id) {
  for (let n = 0; id !== undefined && n < 10; n++) {
    const s = styles.get(id);
    if (QUOTE_STYLE.test((s?.name ?? '').trim()) || QUOTE_STYLE.test(id)) return true;
    id = s?.based;
  }
  return false;
}

// Whether the style (or one it is based on) sets a monospace font.
function monoStyleOf(styles, id) {
  for (let n = 0; id !== undefined && n < 10; n++) {
    const s = styles.get(id);
    const font = rFont(s?.rPr);
    if (font) return MONO.test(font);
    id = s?.based;
  }
  return false;
}

// Whether every non-empty text piece in the paragraph is in a monospace font (its own, or its paragraph style's
// when the run sets none) with no inline-code character style or inline emphasis marks (bold, italic, strike).
function allMono(pieces, paraMono) {
  let seen = false;
  for (const p of pieces) {
    if (p.ref || !p.text.trim()) continue;
    seen = true;
    if (p.inlineCode || p.bold || p.italic || p.strike) return false;
    if (!(p.mono === true || (p.mono === undefined && paraMono))) return false;
  }
  return seen;
}

// Whether a whitespace-only or empty paragraph carries monospace formatting (monospace runs, including empty ones,
// or an empty paragraph with a monospace paragraph mark/style font).
function isBlankMono(pieces, pPr, paraMono) {
  const textRuns = pieces.filter((p) => !p.ref && p.text !== undefined);
  const nonEmpty = textRuns.filter((p) => p.text);
  if (nonEmpty.length) return nonEmpty.every((p) => !p.inlineCode && (p.mono === true || (p.mono === undefined && paraMono)));
  const styledRuns = textRuns.filter((p) => p.mono !== undefined || p.inlineCode);
  if (styledRuns.length) return styledRuns.every((p) => !p.inlineCode && p.mono === true);
  const pFont = rFont(child(pPr, 'rPr'));
  return pFont ? MONO.test(pFont) : paraMono;
}

// Each numId's levels, ilvl -> { ordered, start, box, restart }: its abstractNum's, with the num's startOverride. `box` a
// bullet that is a checkbox; `restart` the level (counted from 1) that starts it again, 0 for none, undefined for any above it.
function readNumbering(xml) {
  const nums = new Map();
  if (!xml) return nums;
  const root = parseXml(xml);
  const abstract = new Map(kids(root, 'abstractNum').map((a) => [attr(a, 'abstractNumId'), kids(a, 'lvl').map((l) => [attr(l, 'ilvl'), { ordered: !/^(?:bullet|none)$/.test(attr(child(l, 'numFmt'), 'val') ?? 'decimal'), start: Number(attr(child(l, 'start'), 'val') ?? 1), box: attr(child(l, 'numFmt'), 'val') === 'bullet' ? boxBullet(attr(child(l, 'lvlText'), 'val')) : null, restart: child(l, 'lvlRestart') && Number(attr(child(l, 'lvlRestart'), 'val')) }])]));
  for (const n of kids(root, 'num')) {
    const levels = new Map(abstract.get(attr(child(n, 'abstractNumId'), 'val')) ?? []);
    for (const o of kids(n, 'lvlOverride')) {
      const start = attr(child(o, 'startOverride'), 'val');
      if (start !== undefined && levels.has(attr(o, 'ilvl'))) levels.set(attr(o, 'ilvl'), { ...levels.get(attr(o, 'ilvl')), start: Number(start) });
    }
    nums.set(attr(n, 'numId'), levels);
  }
  return nums;
}

// A paragraph's place in a list, { numId, level }, its own or its style's; undefined when it is in none.
function numbered(pPr, styles) {
  let numPr = child(pPr, 'numPr');
  for (let id = attr(child(pPr, 'pStyle'), 'val'), n = 0; !numPr && id !== undefined && n < 10; n++, id = styles.get(id)?.based) numPr = styles.get(id)?.numPr;
  const numId = attr(child(numPr, 'numId'), 'val');
  return numId === undefined || numId === '0' ? undefined : { numId, level: Number(attr(child(numPr, 'ilvl'), 'val')) || 0 };
}

// The number Word shows at paragraph `pPr`, `at` its place in a list: the next one of its numId and level, whatever
// stands between; a level starts again after one above it. Counted for empty paragraphs and headings too, as Word
// does, but not for a paragraph whose deletion is tracked. undefined for a bullet, or a level the file does not define.
function nextNumber(pPr, at, ctx) {
  const levels = at && ctx.nums.get(at.numId);
  const own = levels?.get(String(at.level));
  const mark = child(pPr, 'rPr');
  if (!own || at.level > 8 || child(mark, 'del') || child(mark, 'moveFrom')) return undefined;
  if (!ctx.counts.has(at.numId)) ctx.counts.set(at.numId, new Map());
  const counts = ctx.counts.get(at.numId);
  for (const deep of [...counts.keys()]) if (deep > at.level && at.level < (levels.get(String(deep)).restart ?? deep)) counts.delete(deep);
  counts.set(at.level, counts.has(at.level) ? counts.get(at.level) + 1 : Number.isInteger(own.start) ? own.start : 1);
  return own.ordered ? counts.get(at.level) : undefined;
}

// Where a field's instruction `HYPERLINK "address" \l "bookmark"` points, as a link's href; null, with a notice, for
// one no link is kept for; undefined when the field is another one.
function fieldLink(instr, ctx) {
  const m = /^\s*HYPERLINK\b/i.exec(instr);
  if (!m) return undefined;
  let to;
  let anchor;
  let flag = '';
  for (const [, letter, quoted, bare] of instr.slice(m[0].length).matchAll(/\\([a-z])|"([^"]*)"|([^\s"\\]+)/gi)) {
    if (letter) {
      flag = letter.toLowerCase();
      continue;
    }
    const said = quoted ?? bare;
    if (flag === 'l') anchor = said;
    else if (said && flag !== 'o' && flag !== 't') to ??= said;
    flag = '';
  }
  if (to !== undefined && anchor !== undefined && !to.includes('#')) to += `#${anchor}`;
  const href = to !== undefined ? safeHref(to) : anchor !== undefined && ctx.inHeadings?.has(anchor) ? BOOKMARK + anchor : null;
  if (!href) ctx.drop(to === undefined && anchor !== undefined ? INSIDE : 'a link that is not http, https or mailto (its words kept)');
  return href;
}

const RAISED = new Map([['superscript', 'sup'], ['subscript', 'sub']]);

// A run's marks: its character style's, then its own; a monospace font or a code style is code.
function runMarks(rPr, styles) {
  const styleId = attr(child(rPr, 'rStyle'), 'val');
  const style = styles.get(styleId);
  const marks = {};
  for (const p of [style?.rPr, rPr].filter(Boolean)) {
    for (const [mark, names] of [['bold', ['b']], ['italic', ['i']], ['strike', ['strike', 'dstrike']]]) {
      const set = names.map((n) => child(p, n)).filter(Boolean);
      if (set.length) marks[mark] = set.some(on);
    }
    const raised = attr(child(p, 'vertAlign'), 'val');
    if (raised) marks.raised = RAISED.get(raised);
    const font = rFont(p);
    if (font) marks.mono = marks.code = MONO.test(font);
  }
  if (/code|verbatim/i.test(style?.name ?? '')) marks.code = true;
  if (INLINE_CODE_STYLE.test(style?.name ?? '') || INLINE_CODE_STYLE.test(styleId ?? '')) {
    marks.code = true;
    marks.inlineCode = true;
  }
  return marks;
}

// A paragraph's (or cell's) inline parts: text pieces with their marks and link, pictures and text boxes.
function inlineOf(nodes, ctx, outer = {}, out = { pieces: [], pictures: [], boxes: [], bookmarks: [] }) {
  // Depth first, in document order, with a stack of [node, marks around it] instead of recursion, so wrappers nested deep cost no call stack.
  const stack = [];
  const push = (children, around) => {
    for (let i = children.length - 1; i >= 0; i--) stack.push([children[i], around]);
  };
  push(nodes, outer);
  // The fields open here (w:fldChar), each { instr, href }: the words between its separate and its end are its link's.
  const fields = [];
  while (stack.length) {
    const [n, around] = stack.pop();
    const name = localName(n.name);
    if (name === 'r') {
      const own = { ...around, ...runMarks(child(n, 'rPr'), ctx.styles) };
      if (n.children.every((c) => localName(c.name) === 'rPr')) out.pieces.push({ ...own, text: '' });
      for (const c of n.children) {
        const k = localName(c.name);
        if (k === 'fldChar') {
          const kind = attr(c, 'fldCharType');
          const field = fields.at(-1);
          if (kind === 'begin') fields.push({ instr: '', href: field?.href });
          else if (kind === 'end') fields.pop();
          else if (field) {
            // Its instruction is read once, however many separators a broken file has.
            field.href = fieldLink(field.instr, ctx) ?? field.href;
            field.instr = '';
          }
          continue;
        }
        if (k === 'instrText') {
          if (fields.length) fields.at(-1).instr += decode(c.text);
          continue;
        }
        const piece = k === 't' ? decode(c.text) : k === 'tab' ? '\t' : k === 'noBreakHyphen' ? '-' : k === 'cr' || (k === 'br' && !/^(?:page|column)$/.test(attr(c, 'type') ?? '')) ? '\n' : k === 'sym' ? symbolSign(attr(c, 'font'), attr(c, 'char')) : null;
        const href = own.href ?? fields.at(-1)?.href;
        if (piece !== null) out.pieces.push({ ...own, ...(href ? { href } : {}), text: piece, raised: piece.trim() ? own.raised : undefined });
        else if (k === 'sym') ctx.drop('a sign from a symbol font');
        else if (['drawing', 'pict', 'object', 'AlternateContent'].includes(k)) media(k === 'AlternateContent' ? c.children[0] ?? c : c, out);
        else if (k === 'footnoteReference' || k === 'endnoteReference') {
          noteRef(c, around, out.pieces, ctx);
        } else if (k === 'commentReference') ctx.drop('a comment');
      }
    } else if (name === 'hyperlink') {
      const rel = ctx.rels.get(attr(n, 'id'));
      const anchor = attr(n, 'anchor');
      const href = rel?.external ? safeHref(rel.target) : anchor !== undefined && ctx.inHeadings?.has(anchor) ? BOOKMARK + anchor : null;
      if (!href) ctx.drop(anchor !== undefined ? INSIDE : 'a link that is not http, https or mailto (its words kept)');
      push(n.children, href ? { ...around, href } : around);
    } else if (name === 'fldSimple') {
      const href = fieldLink(attr(n, 'instr') ?? '', ctx);
      push(n.children, href ? { ...around, href } : around);
    } else if (name === 'oMathPara') {
      // Word sets it on a line of its own, so its words stand apart from those around it.
      push(n.children, { ...around, apart: true });
    } else if (name === 'oMath') mathWords(n, around, out.pieces, ctx);
    else if (name === 'sdt' && !around.boxed && child(child(n, 'sdtPr'), 'checkbox')) {
      // A checkbox control is its box, by its state when its own sign is another one.
      const own = find(child(n, 'sdtContent') ?? n, 't').map((c) => decode(c.text)).join('').trim();
      if (own.length > 2) push(n.children, { ...around, boxed: true });
      else out.pieces.push({ ...around, text: boxBullet(own) ? own : on(child(child(child(n, 'sdtPr'), 'checkbox'), 'checked')) ? '☒' : '☐' });
    } else if (name === 'bookmarkStart') out.bookmarks.push(attr(n, 'name'));
    else if (name === 'AlternateContent') push(n.children.slice(0, 1), around);
    else if (!['pPr', 'rPr', 'del', 'moveFrom'].includes(name)) push(n.children, around);
  }
  out.pieces = settled(out.pieces);
  return out;
}

// A footnote or endnote reference into `pieces`; one inside a note has no marker, and a notice.
function noteRef(node, around, pieces, ctx) {
  if (ctx.ref) pieces.push({ ...around, ref: ctx.ref(localName(node.name) === 'footnoteReference' ? 'footnote' : 'endnote', attr(node, 'id')) });
  else ctx.drop('a note reference inside a footnote or endnote');
}

// An equation's words into `pieces`, { math } the equation itself, and the notes it refers to after it. A space keeps its
// numbers from running into the text's (2 1/2, not 21/2), and stands where white space stood first or last in it; the one
// after it is `owed` until the next words are read.
function mathWords(math, around, pieces, ctx) {
  const { text, lead, trail, lost, notes, comments } = readMath(math, 'words');
  for (let i = 0; i < comments; i++) ctx.drop('a comment');
  if (text) equationText(text, lead, math, lost, around, pieces);
  else if (lost) ctx.drop(LOST);
  for (const note of notes) noteRef(note, around, pieces, ctx);
  if (trail) pieces.push({ ...around, text: ' ', owed: true });
}

function equationText(text, lead, math, lost, around, pieces) {
  const before = pieces.findLast((x) => x.ref || x.text);
  const apart = before && (before.ref || !/\s$/.test(before.text));
  const near = apart && !before.ref && (around.apart || before.math || (/[\p{L}\p{N}]$/u.test(before.text) && /^\p{N}/u.test(text)));
  if (near || (apart && lead)) pieces.push({ ...around, text: ' ' });
  pieces.push({ ...around, text, math, lost });
}

// `pieces` with an owed space only where there are words on both sides of it and none of them has white space there.
function settled(pieces) {
  const out = [];
  let owed = null;
  let last = null;
  for (const x of pieces) {
    if (x.owed) {
      owed ??= x;
      continue;
    }
    if (x.ref || x.text) {
      if (owed && last && (last.ref || !/\s$/.test(last.text)) && (x.ref || !/^\s/.test(x.text))) out.push(owed);
      owed = null;
      last = x;
    }
    out.push(x);
  }
  return out;
}

// The blocks of a paragraph that holds equations and nothing else, or null when it has other words, or an equation TeX has no reading for.
function equations({ pieces, pictures, boxes }) {
  if (pictures.length || boxes.length || !pieces.some((x) => x.math) || pieces.some((x) => x.ref || x.href || (!x.math && x.text.trim()))) return null;
  const read = pieces.filter((x) => x.math).map((x) => readMath(x.math, 'tex'));
  return read.some((x) => x.lost || !x.text) ? null : read.map((x) => ({ type: 'equation', tex: x.text, display: true }));
}

const LOST = 'part of an equation (its words kept)';
const sayLost = (pieces, ctx) => {
  for (const x of pieces) if (x.lost) ctx.drop(LOST);
};

// A drawing's picture (its r:embed, alt from the description, size from its extent) and its text boxes.
// Only its nearest text boxes: one nested in them is theirs, read when they are, so each box is read once.
function media(node, out) {
  for (const box of nearest(node, 'txbxContent')) out.boxes.push(box);
  const blip = nearest(node, 'blip')[0] ?? nearest(node, 'imagedata')[0];
  if (!blip) return;
  const docPr = nearest(node, 'docPr')[0];
  const extent = nearest(node, 'extent')[0];
  const px = (v) => Math.round(Number(v) / EMU_PER_PX);
  const size = px(attr(extent, 'cx')) > 0 && px(attr(extent, 'cy')) > 0 ? { width: px(attr(extent, 'cx')), height: px(attr(extent, 'cy')) } : {};
  out.pictures.push({ id: attr(blip, 'embed') ?? attr(blip, 'id'), alt: (attr(docPr, 'descr') || attr(docPr, 'title') || '').trim(), size });
}

// Text pieces as inline nodes: neighbours with the same marks joined, marks as strong, em, strikethrough and code, raised and lowered text marked sup and sub, links around them.
function inline(pieces, refTargets) {
  const same = (a, b) => ['bold', 'italic', 'strike', 'code', 'href', 'raised'].every((k) => (a[k] || false) === (b[k] || false));
  const joined = [];
  for (const p of pieces) {
    const part = p.ref ?? p.text;
    if (!part) continue;
    if (joined.length && same(joined.at(-1), p)) {
      joined.at(-1).parts.push(part);
      if (p.ref) joined.at(-1).hasRef = true;
    } else joined.push({ ...p, parts: [part], hasRef: Boolean(p.ref) });
  }
  const out = [];
  for (const p of joined) {
    const value = p.hasRef ? '' : p.parts.join('');
    let node = p.code ? { type: 'code', value } : { type: 'text', value };
    if (p.raised) node = { type: 'text', value, marks: p.code ? ['code', p.raised] : [p.raised] };
    if (p.hasRef && refTargets) refTargets.set(node, p.parts);
    for (const [mark, type] of [['strike', 'strikethrough'], ['italic', 'em'], ['bold', 'strong']]) if (p[mark]) node = { type, children: [node] };
    const last = out.at(-1);
    if (p.href && last?.type === 'link' && last.href === p.href) last.children.push(node);
    else out.push(p.href ? { type: 'link', href: p.href, children: [node] } : node);
  }
  return out;
}

// A cell's words into `content`, one line per paragraph: its own paragraphs (a nested table's too), not one
// inside another, which that one's inlineOf already reads; then each one's nearest text boxes, read the same
// way. So every paragraph is read once, however deep the wrappers around it.
function cellWords(node, ctx, content, depth = 0) {
  for (const p of nearest(node, 'p')) {
    const got = inlineOf(p.children, ctx);
    if (got.pictures.length) ctx.drop('an image in a table cell');
    const pPr = child(p, 'pPr');
    if (nextNumber(pPr, numbered(pPr, ctx.styles), ctx) !== undefined) ctx.drop('a list number in a table cell');
    sayLost(got.pieces, ctx);
    const words = inline(got.pieces, ctx.refTargets);
    if (content.length && words.length) content.push({ type: 'text', value: '\n' });
    for (const w of words) content.push(w);
    for (const box of got.boxes) {
      if (depth >= MAX_DEPTH) ctx.drop(`a text box nested more than ${MAX_DEPTH} deep`);
      else cellWords(box, ctx, content, depth + 1);
    }
  }
}

// Direct `target` children (`tr` in `tbl`, `tc` in `tr`) plus those wrapped in content controls (w:sdt/w:sdtContent,
// w:customXml), in document order with a stack so deep wrappers cost no call stack and nested tables are never entered.
function tableChildren(parent, target) {
  const found = [];
  const stack = [...(parent?.children ?? [])].reverse();
  const push = (children) => {
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  };
  while (stack.length) {
    const n = stack.pop();
    const name = localName(n.name);
    if (name === target) found.push(n);
    else if (name === 'sdt') push(kids(n, 'sdtContent'));
    else if (name === 'sdtContent' || name === 'customXml') push(n.children);
    else if (name === 'AlternateContent') push(n.children.slice(0, 1));
  }
  return found;
}

// A table keeps horizontal (w:gridSpan) and vertical (w:vMerge) merges as spans over body rows and grid
// columns. Any content in absorbed continuations moves to the anchor cell because covered cells are hidden.
function table(tbl, ctx) {
  const MAX_SPAN = 64;
  const MAX_TABLE_COLS = 1_000;
  const MAX_TABLE_CELLS = 100_000;
  const trNodes = tableChildren(tbl, 'tr');
  if (!trNodes.length) return null;
  const parseDecimal = (node, min) => {
    const raw = (attr(node, 'val') ?? '').trim();
    if (!/^\+?\d+$/.test(raw)) return BigInt(min);
    const n = BigInt(raw.startsWith('+') ? raw.slice(1) : raw);
    return n >= BigInt(min) ? n : BigInt(min);
  };
  const gridCols = BigInt(kids(child(tbl, 'tblGrid'), 'gridCol').length);
  const gridVal = (tr, trPr, name) => parseDecimal(child(trPr, name) ?? child(child(tr, 'tblPrEx'), name), 0);
  const gridCount = (n) => (gridCols > 0n ? Number(n) : n > BigInt(MAX_SPAN) ? MAX_SPAN : Number(n));
  // Check projected table width and expanded cell budget before allocating or padding any cell arrays.
  let width = 0;
  const specs = trNodes.map((tr) => {
    const trPr = child(tr, 'trPr');
    const beforeVal = gridVal(tr, trPr, 'gridBefore');
    const rawBefore = gridCols > 0n && beforeVal >= gridCols ? 0n : beforeVal;
    const before = gridCount(rawBefore);
    let rowWidth = before;
    if (rowWidth > MAX_TABLE_COLS) throw new Error(`table is too wide (over ${MAX_TABLE_COLS} columns)`);
    let srcCol = rawBefore;
    const tcSpecs = [];
    for (const tc of tableChildren(tr, 'tc')) {
      const tcPr = child(tc, 'tcPr');
      const srcSpan = parseDecimal(child(tcPr, 'gridSpan'), 1);
      const span = srcSpan > BigInt(MAX_SPAN) ? MAX_SPAN : Number(srcSpan);
      rowWidth += span;
      if (rowWidth > MAX_TABLE_COLS) throw new Error(`table is too wide (over ${MAX_TABLE_COLS} columns)`);
      tcSpecs.push([tc, tcPr, span, srcCol, srcSpan]);
      srcCol += srcSpan;
    }
    const afterVal = gridVal(tr, trPr, 'gridAfter');
    const rawAfter = gridCols > 0n && (afterVal >= gridCols || srcCol + afterVal > gridCols) ? 0n : afterVal;
    const after = gridCount(rawAfter);
    rowWidth += after;
    if (rowWidth > MAX_TABLE_COLS) throw new Error(`table is too wide (over ${MAX_TABLE_COLS} columns)`);
    if (rowWidth > width) {
      width = rowWidth;
      const projected = trNodes.length * width;
      if (projected > MAX_TABLE_CELLS || ctx.tableCells + projected > MAX_TABLE_CELLS) {
        throw new Error(`table has too many cells (over ${MAX_TABLE_CELLS} expanded cells)`);
      }
    }
    return { trPr, before, after, tcSpecs };
  });
  if (!width) return null;
  ctx.tableCells += specs.length * width;
  const rows = specs.map(({ trPr, before, after, tcSpecs }) => {
    const merges = []; // [col, colspan, srcCol, srcSpan, vMerge: 'restart' | 'continue' | undefined]
    const cells = Array.from({ length: before }, () => []);
    for (const [tc, tcPr, span, srcCol, srcSpan] of tcSpecs) {
      const content = [];
      cellWords(tc, ctx, content);
      const vNode = child(tcPr, 'vMerge');
      const vVal = attr(vNode, 'val');
      const vMerge = !vNode ? undefined : vVal === 'restart' ? 'restart' : vVal === undefined || vVal === 'continue' ? 'continue' : undefined;
      merges.push([cells.length, span, srcCol, srcSpan, vMerge]);
      cells.push(content);
      for (let i = 1; i < span; i++) cells.push([]);
    }
    for (let i = 0; i < after; i++) cells.push([]);
    return { head: on(child(trPr, 'tblHeader')), cells, merges };
  });
  const pad = (r) => [...r.cells, ...Array.from({ length: width - r.cells.length }, () => [])];
  const body = rows[0].head ? rows.slice(1) : rows;
  const continues = body.map((r) => new Map(r.merges.filter((m) => m[4] === 'continue').map((m) => [m[2], [m[0], m[1], m[3]]])));
  const absorbed = body.map(() => new Set());
  const spans = [];
  body.forEach((r, row) => {
    for (const [col, colspan, srcCol, srcSpan, v] of r.merges) {
      if (v === 'continue') {
        if (!absorbed[row].has(srcCol) && colspan > 1) spans.push({ row, col, colspan });
        continue;
      }
      let rowspan = 1;
      if (v === 'restart') {
        const end = col + colspan;
        const srcEnd = srcCol + srcSpan;
        const anchor = r.cells[col];
        while (row + rowspan < body.length) {
          const nextRow = row + rowspan;
          const next = continues[nextRow];
          const covered = absorbed[nextRow];
          const cells = body[nextRow].cells;
          const matched = [];
          let cur = col;
          let curSrc = srcCol;
          while (curSrc < srcEnd) {
            const hit = next.get(curSrc);
            if (!hit || covered.has(curSrc)) break;
            const [cCol, cSpan, cSrcSpan] = hit;
            if (cCol !== cur || cur + cSpan > end || curSrc + cSrcSpan > srcEnd) break;
            matched.push([curSrc, cCol]);
            cur += cSpan;
            curSrc += cSrcSpan;
          }
          if (cur !== end || curSrc !== srcEnd) break;
          for (const [sourceCol, cellCol] of matched) {
            covered.add(sourceCol);
            const content = cells[cellCol];
            if (!content.length) continue;
            if (anchor.length) anchor.push({ type: 'text', value: '\n' });
            for (const node of content) anchor.push(node);
            cells[cellCol] = [];
          }
          rowspan++;
        }
      }
      if (rowspan > 1 || colspan > 1) spans.push({ row, col, ...(rowspan > 1 ? { rowspan } : {}), ...(colspan > 1 ? { colspan } : {}) });
    }
  });
  const block = rows[0].head ? { type: 'table', head: pad(rows[0]), rows: body.map(pad) } : { type: 'table', rows: body.map(pad) };
  return spans.length ? { ...block, spans } : block;
}

// A list paragraph at `level` of list `numId`, its number `n` when it has one: an item of the open list there when it
// has the number after the last one, else a new list (nested in the last item above it). `check` is its checkbox, as boxed gives it.
function item(ctx, { level, numId }, n, content, check) {
  const open = ctx.lists;
  while (open.length && open.at(-1).level > level) open.pop();
  let top = open.at(-1);
  const own = ctx.nums.get(numId)?.get(String(level)) ?? { ordered: false, start: 1 };
  if (!top || top.level < level || top.numId !== numId || (n !== undefined && n !== top.last + 1)) {
    const container = top && top.level < level ? (top.list.items.at(-1).children ??= []) : top ? top.container : ctx.blocks;
    if (top && top.level === level) open.pop();
    const { ordered } = own;
    const start = n ?? own.start;
    const list = { type: 'list', ...(ordered ? { ordered: true } : {}), ...(ordered && Number.isInteger(start) && start !== 1 ? { start } : {}), items: [] };
    container.push(list);
    open.push((top = { level, numId, list, container }));
  }
  top.last = n;
  const made = { content };
  top.list.items.push(made);
  check ??= own.box && { checked: own.box.checked, content };
  if (!check) return;
  if (!ctx.checks.has(top.list)) ctx.checks.set(top.list, []);
  ctx.checks.get(top.list).push({ item: made, ...check });
}

function paragraph(p, ctx) {
  const pPr = child(p, 'pPr');
  const style = attr(child(pPr, 'pStyle'), 'val');
  const heading = headingOf(ctx.styles, style, attr(child(pPr, 'outlineLvl'), 'val'));
  const at = numbered(pPr, ctx.styles);
  const number = nextNumber(pPr, at, ctx);
  const got = inlineOf(p.children, ctx);
  const parts = got.pieces.map((x) => x.ref ?? plainWords(x)).filter(Boolean);
  const hasRef = got.pieces.some((x) => x.ref);
  const hasLink = got.pieces.some((x) => x.href);
  const raw = got.pieces.map((x) => (x.ref ? '' : plainWords(x))).join('');
  const words = raw.trim();
  const isList = at !== undefined;
  const codeStyle = !heading && !isList ? codeStyleOf(ctx.styles, style) : null;
  const paraMono = !heading && !isList ? monoStyleOf(ctx.styles, style) : false;
  const add = (block) => {
    ctx.lists = [];
    ctx.code = null;
    ctx.monoLead = [];
    if (block) ctx.blocks.push(block);
  };
  const maths = !heading && !isList && !codeStyle ? equations(got) : null;
  if (!maths) sayLost(got.pieces, ctx);
  const check = !heading && !codeStyle && (isList || !allMono(got.pieces, paraMono)) ? boxed(got.pieces) : null;
  if (check) check.content = inline(check.pieces, ctx.refTargets);
  const isEmptyStyledCode = !words && !hasRef && !hasLink && Boolean(codeStyle) && !got.pictures.length && !got.boxes.length;
  if (!words && !hasRef && !isEmptyStyledCode) {
    // An empty paragraph adds nothing and leaves an open list open; a blank monospace one extends an open
    // unstyled monospace listing, holds a gap inside a styled code block, or buffers leading lines for a monospace listing.
    const blankMono = !heading && !isList && !hasLink && !got.pictures.length && !got.boxes.length && isBlankMono(got.pieces, pPr, paraMono);
    if (blankMono) {
      if (ctx.code) {
        if (!ctx.code.styled) {
          ctx.code.parts.push(`\n${raw}`);
          ctx.code.block.value += `\n${raw}`;
        } else {
          ctx.code.gap.push(raw);
          ctx.monoLead.push(raw);
        }
      } else {
        ctx.monoLead.push(raw);
      }
    } else {
      ctx.code = null;
      ctx.monoLead = [];
    }
  } else if (heading === 'title' && ctx.title === undefined) {
    add();
    ctx.title = parts;
  } else if (heading) {
    const block = { type: 'heading', level: heading === 'title' ? 1 : heading, content: inline(got.pieces, ctx.refTargets) };
    for (const name of got.bookmarks) if (!ctx.bookmarks.has(name)) ctx.bookmarks.set(name, block);
    add(block);
  } else if (maths) {
    for (const block of maths) add(block);
  } else if (isList || check) {
    ctx.code = null;
    ctx.monoLead = [];
    // Lines that start with a checkbox, in no list of their own, are one.
    item(ctx, at ?? { numId: 'checkbox', level: 0 }, number, inline(got.pieces, ctx.refTargets), check);
  } else if (!hasLink && (codeStyle || allMono(got.pieces, paraMono))) {
    ctx.lists = [];
    const lang = codeStyle?.lang;
    const styled = Boolean(codeStyle);
    if (ctx.code && ctx.code.styled === styled && ctx.code.block.lang === lang) {
      ctx.monoLead = [];
      for (const blank of ctx.code.gap) {
        ctx.code.parts.push(`\n${blank}`);
        ctx.code.block.value += `\n${blank}`;
      }
      ctx.code.gap.length = 0;
      ctx.code.parts.push('\n');
      for (const part of parts) ctx.code.parts.push(part);
      ctx.code.block.value += `\n${raw}`;
      if (hasRef) ctx.refTargets.set(ctx.code.block, ctx.code.parts);
    } else {
      const lead = !styled && ctx.monoLead.length ? ctx.monoLead : [];
      ctx.monoLead = [];
      const prefix = lead.map((line) => `${line}\n`).join('');
      const block = { type: 'code', ...(lang ? { lang } : {}), value: `${prefix}${raw}` };
      const codeParts = [...lead.map((line) => `${line}\n`), ...parts];
      ctx.blocks.push(block);
      ctx.code = { block, parts: codeParts, gap: [], styled };
      if (hasRef) ctx.refTargets.set(block, codeParts);
    }
  } else add({ type: quoteStyleOf(ctx.styles, style) ? 'blockquote' : 'paragraph', content: inline(got.pieces, ctx.refTargets) });
  for (const pic of got.pictures) {
    const rel = ctx.rels.get(pic.id);
    const data = rel && !rel.external ? ctx.files.get(rel.file) : undefined;
    if (!data || !IMAGE.test(rel.file)) {
      ctx.drop(rel?.external ? 'a linked (not embedded) image' : 'an image that is not png, jpeg, gif or webp');
      continue;
    }
    if (!ctx.images.has(rel.file)) {
      const taken = new Set([...ctx.images.values()].map((i) => i.name));
      let name = `${ctx.stem}-images/${path.posix.basename(rel.file)}`;
      for (let n = 2; taken.has(name); n++) name = `${ctx.stem}-images/${n}-${path.posix.basename(rel.file)}`;
      ctx.images.set(rel.file, { name, data });
    }
    add({ type: 'image', src: `./${ctx.images.get(rel.file).name}`, ...(pic.alt ? { alt: pic.alt } : {}), ...pic.size });
  }
  for (const box of got.boxes) {
    ctx.code = null;
    ctx.monoLead = [];
    // A box inside a box inside a box: one nested deeper than a doc's blocks may is left out, with a notice.
    if (ctx.boxDepth >= MAX_DEPTH) {
      ctx.drop(`a text box nested more than ${MAX_DEPTH} deep`);
      continue;
    }
    ctx.boxDepth++;
    body(box.children, ctx);
    ctx.boxDepth--;
    ctx.code = null;
    ctx.monoLead = [];
  }
}

function body(nodes, ctx) {
  // In document order with a stack, not recursion, so wrappers (w:sdt, w:ins) nested deep cost no call stack.
  const stack = [...nodes].reverse();
  const push = (children) => {
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  };
  while (stack.length) {
    const n = stack.pop();
    const name = localName(n.name);
    if (name === 'p') paragraph(n, ctx);
    else if (name === 'tbl') {
      ctx.lists = [];
      ctx.code = null;
      ctx.monoLead = [];
      const t = table(n, ctx);
      if (t) ctx.blocks.push(t);
    } else if (name === 'altChunk') ctx.drop('an embedded file (altChunk)');
    else if (name === 'AlternateContent') push(n.children.slice(0, 1));
    else if (!['sectPr', 'del', 'moveFrom'].includes(name)) push(n.children);
  }
}

// Literal strings and { k, i } note references joined once footnote and endnote numbers are known.
const resolveParts = (parts, numbers) => parts.map((p) => (typeof p === 'string' ? p : numbers[p.k][p.i] ? `[${numbers[p.k][p.i]}]` : '')).join('');

// Pieces with the whitespace at their start and end taken off (a note's text starts after its own number and a space).
// The blank pieces at each end are counted, then cut in one slice: shifting them off one by one moved every piece left each time.
function trimmed(pieces) {
  let start = 0;
  let end = pieces.length;
  while (start < end && !pieces[start].text.trimStart()) start++;
  while (end > start && !pieces[end - 1].text.trimEnd()) end--;
  const out = pieces.slice(start, end).map((x) => ({ ...x }));
  if (out.length) {
    out[0].text = out[0].text.trimStart();
    out.at(-1).text = out.at(-1).text.trimEnd();
  }
  return out;
}

// The referenced notes of `kind` (footnote or endnote) in reading order, each { text, content }: its paragraphs'
// words with their marks and links, the part's own rels for its links. null for a reference whose note is missing.
function readNotes(kind, ids, ctx, text) {
  const xml = text(`word/${kind}s.xml`);
  const byId = new Map();
  // Word's separator and continuation notes are the line above the notes, no note of the doc's.
  for (const n of xml === undefined ? [] : kids(parseXml(xml), kind)) if (!/separator|continuation/i.test(attr(n, 'type') ?? '')) byId.set(attr(n, 'id'), n);
  const nctx = { ...ctx, rels: readRels(text(`word/_rels/${kind}s.xml.rels`)), ref: null };
  return ids.map((id) => {
    const note = byId.get(id);
    if (!note) return null;
    const content = [];
    const words = [];
    for (const p of nearest(note, 'p')) {
      const got = inlineOf(p.children, nctx);
      if (got.pictures.length) ctx.drop('an image in a footnote or endnote');
      if (got.boxes.length) ctx.drop('a text box in a footnote or endnote');
      sayLost(got.pieces, ctx);
      const pieces = trimmed(got.pieces);
      if (!pieces.length) continue;
      if (content.length) content.push({ type: 'text', value: '\n' });
      for (const node of inline(pieces)) content.push(node);
      words.push(pieces.map(plainWords).join('').replace(/\s+/g, ' '));
    }
    return { text: words.join(' '), content };
  });
}

// The names of the bookmarks in heading paragraphs (a text box's own paragraphs too): a link to one is read as a link.
function headingMarks(root, styles) {
  const names = new Set();
  for (const p of find(root, 'p')) {
    const pPr = child(p, 'pPr');
    if (typeof headingOf(styles, attr(child(pPr, 'pStyle'), 'val'), attr(child(pPr, 'outlineLvl'), 'val')) !== 'number') continue;
    for (const b of nearest(p, 'bookmarkStart')) names.add(attr(b, 'name'));
  }
  return names;
}

// Each link to a bookmark as a #link to the anchor of the heading block the bookmark is in, as anchorsOf names it; a
// bookmark that made no heading block (an empty heading, one in a table cell) leaves the link's words, with a notice.
function resolveBookmarks(blocks, ctx) {
  const heads = [];
  eachBlock(blocks, (b) => {
    if (isHeading(b)) heads.push(b);
  });
  const ids = anchors(heads.map((b) => ({ id: b.id, text: toPlainText([b]).trim() })));
  const anchorOf = new Map(heads.map((b, i) => [b, ids[i]]));
  const stack = [blocks];
  while (stack.length) {
    const v = stack.pop();
    if (Array.isArray(v)) {
      const kept = [];
      for (const x of v) {
        const id = x?.type === 'link' && typeof x.href === 'string' && x.href.startsWith(BOOKMARK) ? anchorOf.get(ctx.bookmarks.get(x.href.slice(BOOKMARK.length))) ?? null : undefined;
        if (id === null) {
          ctx.drop(INSIDE);
          for (const c of x.children) kept.push(c);
          continue;
        }
        if (id !== undefined) x.href = `#${id}`;
        kept.push(x);
      }
      v.length = 0;
      for (const x of kept) {
        v.push(x);
        stack.push(x);
      }
    } else if (v && typeof v === 'object') for (const x of Object.values(v)) stack.push(x);
  }
}

function readRels(xml) {
  const rels = new Map();
  for (const r of find(parseXml(xml ?? '<Relationships/>'), 'Relationship')) {
    const external = attr(r, 'TargetMode') === 'External';
    const target = attr(r, 'Target') ?? '';
    rels.set(attr(r, 'Id'), { external, target, file: external ? undefined : target.startsWith('/') ? target.slice(1) : path.posix.normalize(`word/${target}`) });
  }
  return rels;
}

/**
 * Word file `bytes` as { doc, notices, pictures } or { error }: pictures [{ name, data }] the embedded images,
 * each named `<stem>-images/<file>` and pointed at by its image block. Notices name, by kind and count, what was left out.
 */
export function readDocx(bytes, { stem = 'doc' } = {}) {
  let files;
  try {
    files = new Map(unzip(bytes).map((e) => [e.name, e.data]));
  } catch (error) {
    return { error: error.message };
  }
  const text = (name) => files.get(name)?.toString('utf8').replace(/^﻿/, '');
  if (text('word/document.xml') === undefined) return { error: 'not a Word file: it has no word/document.xml' };
  const dropped = new Map();
  // Each kind's referenced note ids in reading order; tracked as { k, i } objects (never sentinel text) until numbers are known.
  const refs = { footnote: new Map(), endnote: new Map() };
  const ref = (kind, id) => {
    if (!refs[kind].has(id)) refs[kind].set(id, refs[kind].size);
    return { k: kind[0], i: refs[kind].get(id) };
  };
  const ctx = { files, stem, blocks: [], lists: [], counts: new Map(), checks: new Map(), code: null, monoLead: [], refTargets: new Map(), images: new Map(), bookmarks: new Map(), title: undefined, boxDepth: 0, tableCells: 0, ref, drop: (what) => dropped.set(what, (dropped.get(what) ?? 0) + 1) };
  let part = 'word/_rels/document.xml.rels';
  const notes = [];
  const numbers = { f: [], e: [] };
  try {
    ctx.rels = readRels(text(part));
    part = 'word/styles.xml';
    ctx.styles = readStyles(text(part));
    part = 'word/numbering.xml';
    ctx.nums = readNumbering(text(part));
    part = 'word/document.xml';
    const root = parseXml(text(part));
    ctx.inHeadings = headingMarks(root, ctx.styles);
    body(child(root, 'body')?.children ?? [], ctx);
    // Footnotes first, then endnotes, each in reading order; a reference whose note is missing is left out.
    for (const kind of ['footnote', 'endnote']) {
      part = `word/${kind}s.xml`;
      for (const note of refs[kind].size ? readNotes(kind, [...refs[kind].keys()], ctx, text) : []) {
        if (note) notes.push(note);
        else ctx.drop(`a ${kind} reference whose note is missing`);
        numbers[kind[0]].push(note ? notes.length : null);
      }
    }
  } catch (error) {
    return { error: `${part}: ${error.message}` };
  }
  for (const [node, parts] of ctx.refTargets) node.value = resolveParts(parts, numbers);
  makeChecklists(ctx.checks);
  if (notes.length) ctx.blocks.push({ type: 'footnote', notes });
  resolveBookmarks(ctx.blocks, ctx);
  if (ctx.title !== undefined) ctx.title = resolveParts(ctx.title, numbers).replace(/\s+/g, ' ').trim();
  const notices = [...dropped].map(([what, count]) => ({ code: 'docx_left_out', path: '/blocks', count, fix: `${count} × ${what} left out` }));
  const { title, ...meta } = readCore(text('docProps/core.xml'));
  const named = ctx.title ?? title;
  const doc = importMeta({ ...(named ? { title: named } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: ctx.blocks });
  return { doc, notices, pictures: [...ctx.images.values()] };
}

/** `import file.docx -o doc.json`: write the doc and its images beside it; 0, or 2 when the file cannot be read or written. */
export function runDocx(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Word file needs -o naming the doc to write');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a Word file`);
  if (sameFile(file, output)) throw new UsageError('-o would overwrite the input file');
  const fail = (said, error, extra = {}) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...extra, error }));
    else io.stderr(`${said}: ${error.message}\n`);
    return 2;
  };
  let got;
  try {
    got = readDocx(fs.readFileSync(file), { stem: path.basename(output, path.extname(output)) });
  } catch (error) {
    return fail(shown(file), { kind: 'read', message: readWords(error) });
  }
  if (got.error) return fail(shown(file), { kind: 'read', message: got.error });
  const { doc, notices } = opts.ids ? withIds(got.doc, got.notices) : got;
  try {
    fs.writeFileSync(output, jsonText(doc));
  } catch (error) {
    return fail(shown(output), { kind: 'write', message: `cannot write: ${writeWords(error)}` }, { output: shown(output) });
  }
  const error = writeDataImages(got.pictures, path.dirname(output));
  if (error) return fail(shown(output), error, { output: shown(output) });
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), output: shown(output), notices }));
  else if (notices.length) io.stderr(notices.map((n) => `${shown(file)}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`).join(''));
  return 0;
}
