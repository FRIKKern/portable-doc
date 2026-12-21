// SPDX-License-Identifier: Apache-2.0
// A doc as a PowerPoint deck (PresentationML), cut into slides as the HTML deck is (slide-cut.js): each slide a
// title and a body placeholder; paragraphs and lists as bullet levels, code in a monospace box, tables as a:tbl,
// local and data: png, jpeg and gif images packed in, callouts as a shaded box, a section's notes blocks as its
// speaker notes. `render --format pptx` writes it; zip.js packs the parts, with no clock in them.

import fs from 'node:fs';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { MAX_DEPTH } from '@portable-doc/validate';
import { isRelative, target } from './commands/links.js';
import { DATA_IMAGE, MEDIA, esc } from './docx.js';
import { fileImageSize } from './image-file.js';
import { imageSize } from './image-size.js';
import { slideCut } from './slide-cut.js';
import { zip } from './zip.js';

const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const LIST_TYPES = ['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'ordered-list', 'numbered_list'];
// A 16:9 slide in EMU; the body area below the title, and the room a line of each kind takes.
const [W, H, X, TOP, BODY_W, BODY_H] = [12192000, 6858000, 609600, 1600200, 10972800, 4800600];
const [LINE, CODE_LINE, ROW, EMU_PER_PX] = [400000, 220000, 370840, 9525];

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const asList = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
// The first of a field's names that holds text, as the text writers read old names (a blank one falls to the next).
const pick = (...values) => values.map(str).find((v) => v.trim()) ?? '';
const safeHref = (href) => (/^(?:https?|mailto):/i.test(str(href).trim()) ? str(href).trim() : null);
const bodyOf = (b) => (Array.isArray(b.content) && b.content.length ? b.content : str(b.text));
const linesOf = (text) => text.split(/\r\n?|\n/);
const xfrm = (x, y, cx, cy) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`;
const GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const fill = (rgb) => `<a:solidFill><a:srgbClr val="${rgb}"/></a:solidFill>`;

/**
 * The doc as .pptx bytes. `base` is the folder a local image is read from (never a file outside it); with
 * `files: false` no file is read. A web image is never fetched: its alt text is written. Gives { data, notes }:
 * notes, one line each, name each image left out and why.
 */
export function toPptx(doc, { base = '.', files = true } = {}) {
  const notes = [];
  const media = []; // [{ name, data }]
  const mediaOf = new Map(); // a file or data: address → its media name
  let rels; // this slide's [{ id, type, target, external }]
  const rel = (type, to, external) => (rels.push({ id: `rId${rels.length + 2}`, type, target: to, external }), rels.at(-1).id);

  function run(text, m) {
    if (!text) return '';
    const props = `${m.bold ? ' b="1"' : ''}${m.italic ? ' i="1"' : ''}${m.strike ? ' strike="sngStrike"' : ''}`;
    const inner = `${m.code ? '<a:latin typeface="Consolas"/>' : ''}${m.href ? `<a:hlinkClick r:id="${rel('hyperlink', m.href, true)}"/>` : ''}`;
    return linesOf(text).map((line) => (line ? `<a:r><a:rPr${props}${inner ? `>${inner}</a:rPr>` : '/>'}<a:t>${esc(line)}</a:t></a:r>` : '')).join('<a:br/>');
  }

  function inline(nodes, m = {}, depth = 0) {
    if (depth >= MAX_DEPTH) return '';
    if (typeof nodes === 'string' || typeof nodes === 'number') return run(str(nodes), m);
    if (Array.isArray(nodes)) return nodes.map((n) => inline(n, m, depth + 1)).join('');
    if (!isMap(nodes)) return '';
    const n = nodes;
    const kids = (extra) => inline(asList(n.children).length ? n.children : asList(n.content), { ...m, ...extra }, depth + 1);
    switch (str(n.type)) {
      case 'text': {
        const own = { ...m };
        let text = pick(n.value, n.text);
        for (const mark of asList(n.marks)) {
          const name = markName(mark);
          if (name === 'bold' || name === 'strong') own.bold = true;
          else if (name === 'italic' || name === 'em') own.italic = true;
          else if (name === 'strike' || name === 's' || name === 'strikethrough') own.strike = true;
          else if (name === 'code') own.code = true;
          else if (name === 'link' && !own.href) own.href = safeHref(markAttr(mark, 'href'));
          else if (name === 'tag') text = `#${markAttr(mark, 'name')}`;
          else if (name === 'wikilink') text = markAttr(mark, 'alias') || text;
        }
        return run(text, own);
      }
      case 'strong': case 'bold': return kids({ bold: true });
      case 'em': case 'italic': return kids({ italic: true });
      case 'strike': case 's': case 'strikethrough': return kids({ strike: true });
      case 'code': return pick(n.value, n.text) || typeof n.children === 'string' ? run(pick(n.value, n.text, n.children), { ...m, code: true }) : kids({ code: true });
      case 'link': return kids(m.href ? {} : { href: safeHref(n.href) });
      case 'tag': return run(`#${str(n.name)}`, m);
      case 'hardBreak': case 'break': return '<a:br/>';
      default: return asList(n.children).length || Array.isArray(n.content) ? kids({}) : run(str(n.text ?? n.value), m);
    }
  }

  // One paragraph: no bullet, or a bullet (• or a number from `start`) at `level`.
  const para = (inner, { level = -1, start } = {}) => {
    const bullet = level < 0 ? '<a:pPr marL="0" indent="0"><a:buNone/></a:pPr>' : `<a:pPr marL="${342900 * (level + 1)}" lvl="${Math.min(level, 8)}" indent="-285750">${start === undefined ? '<a:buChar char="•"/>' : `<a:buAutoNum type="arabicPeriod" startAt="${start}"/>`}</a:pPr>`;
    return inner ? `<a:p>${bullet}${inner}</a:p>` : '';
  };
  const plain = (b) => toPlainText([b]).split(/\n{2,}/).filter((t) => t.trim() !== '').map((t) => para(run(t, {})));

  // A block as the paragraphs a text box holds.
  function flow(b, depth = 0, level = -1) {
    if (!isMap(b) || depth >= MAX_DEPTH) return [];
    const type = str(b.type);
    if (LIST_TYPES.includes(type)) {
      const ordered = b.ordered === true || type === 'ordered-list' || type === 'numbered_list';
      let n = ordered && Number.isInteger(b.start) && b.start > 0 ? b.start : 1;
      return asList(b.items).flatMap((item) => [
        para(inline(isMap(item) ? bodyOf(item) : item), { level: level + 1, start: ordered ? n++ : undefined }),
        ...(isMap(item) ? asList(item.children) : []).flatMap((c) => flow(c, depth + 1, level + 1)),
      ]);
    }
    switch (type) {
      case 'paragraph': return [para(inline(bodyOf(b)), { level })];
      case 'heading': case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': return [para(inline(bodyOf(b), { bold: true }))];
      case 'quote': case 'blockquote': case 'pullquote': return [para(inline(bodyOf(b), { italic: true }) + (pick(b.cite, b.attribution) ? run(`\n— ${pick(b.cite, b.attribution).trim()}`, {}) : ''))];
      case 'code': return [para(run(code(b), { code: true }))];
      case 'callout': return [para(run(label(b), { bold: true })), para(inline(bodyOf(b))), ...asList(b.slots?.body).flatMap((c) => flow(c, depth + 1))];
      case 'figure': return [...flow(b.child, depth + 1, level), para(run(str(b.caption), { italic: true }))];
      case 'image': return [para(run(str(b.alt), {}))];
      case 'divider': return [];
      default: return plain(b);
    }
  }
  // The code without its closing line ends, cut by a walk back from the end: /\n+$/ tries a run of line ends from
  // each of its starts, so code holding a long run of blank lines took time in the square of it.
  const code = (b) => {
    const value = pick(b.value, b.code, b.content, b.text);
    let end = value.length;
    while (end > 0 && value[end - 1] === '\n') end--;
    return value.slice(0, end);
  };
  const label = (b) => str(b.title).trim() || str(b.tone).replace(/^./, (c) => c.toUpperCase()) || 'Note';

  // A table's head and rows, read as the Word writer reads them.
  function table(b) {
    let head = asList(b.head).length ? b.head : asList(b.header);
    let rows = asList(b.rows);
    const keys = asList(b.columns).map((c) => (isMap(c) ? str(c.key) : ''));
    // A row is its cells, or a map of them by column key.
    const cellsOf = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : isMap(row) && keys.some(Boolean) ? keys.map((k) => (k ? row[k] : '')) : []);
    if (!head.length && rows.length && (b.header === true || (isMap(rows[0]) && rows[0].header === true))) [head, rows] = [cellsOf(rows[0]), rows.slice(1)];
    if (!head.length && asList(b.columns).length) head = asList(b.columns).map((c) => (isMap(c) ? pick(c.text, c.label, c.key) : c));
    return { head, rows: rows.map(cellsOf), cols: rows.reduce((n, r) => Math.max(n, cellsOf(r).length), head.length) };
  }

  // A local or data: png, jpeg or gif: { id, size }, packed in once; else null, with a note saying why.
  function picture(b) {
    const src = str(b.src).trim();
    const inData = DATA_IMAGE.exec(src);
    const left = (why) => (notes.push(`image ${inData ? 'data:' : src} ${why}; its alt text is written`), null);
    let key = src;
    let size;
    let read;
    if (inData) {
      const bytes = Buffer.from(inData[1], 'base64');
      [size, read] = [imageSize(bytes), () => bytes];
    } else if (!isRelative(src)) return left('is not a local file, and nothing is fetched');
    else if (!files) return left('is a local file, and no file is read here');
    else {
      try {
        const root = fs.realpathSync(path.resolve(base));
        key = fs.realpathSync(path.resolve(root, target(src)));
        const inside = path.relative(root, key);
        if (inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) return left("is outside the doc's folder, and is not read");
        [size, read] = [fileImageSize(key), () => fs.readFileSync(key)];
      } catch {
        return left('is not there');
      }
    }
    if (!size || !MEDIA[size.type]) return left('is not a png, jpeg or gif');
    if (!mediaOf.has(key)) mediaOf.set(key, `image${media.push({ name: `image${media.length + 1}.${size.type}`, data: read() })}.${size.type}`);
    return { id: rel('image', `../media/${mediaOf.get(key)}`), size };
  }

  // A slide's shapes, stacked down the body area: runs of text in text boxes (the first the body placeholder),
  // code and callouts in shaded boxes, tables and pictures in frames of their own.
  function shapes(blocks) {
    const out = [];
    let [y, id, text, placed] = [TOP, 2, [], false];
    const box = (paras, h, shade = '') => {
      const ph = !shade && !placed ? '<p:ph idx="1"/>' : '';
      placed ||= Boolean(ph);
      const fit = Math.min(h, Math.max(LINE, TOP + BODY_H - y));
      out.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id++}"/><p:cNvSpPr${ph ? '><a:spLocks noGrp="1"/></p:cNvSpPr>' : ' txBox="1"/>'}<p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${xfrm(X, y, BODY_W, fit)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${shade && fill(shade)}</p:spPr><p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paras.join('') || '<a:p/>'}</p:txBody></p:sp>`);
      y += fit;
    };
    const flush = () => (text.length && box(text, text.length * LINE), (text = []));
    const place = (b) => {
      if (!isMap(b) || b.type === 'notes') return;
      const pic = b.type === 'image' && str(b.src).trim() ? picture(b) : null;
      if (b.type === 'figure' && isMap(b.child)) {
        place(b.child);
        if (str(b.caption)) text.push(para(run(str(b.caption), { italic: true })));
        return;
      }
      if (b.type === 'code' && code(b)) {
        flush();
        box(linesOf(code(b)).map((line) => para(run(line, { code: true })) || '<a:p/>'), linesOf(code(b)).length * CODE_LINE + 150000, 'F2F2F2');
      } else if (b.type === 'callout') {
        flush();
        const paras = flow(b).filter(Boolean);
        box(paras, paras.length * LINE + 150000, b.tone === 'warning' || b.tone === 'danger' ? 'FDECEA' : 'EAF2FB');
      } else if (b.type === 'table' && table(b).cols) {
        flush();
        const { head, rows, cols } = table(b);
        const cell = (c, bold) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${para(inline(isMap(c) && typeof c.text === 'string' ? c.text : isMap(c) && Array.isArray(c.content) ? c.content : c, { bold })) || '<a:p/>'}</a:txBody><a:tcPr><a:lnB w="6350">${fill('A0A0A0')}</a:lnB>${bold ? fill('D9D9D9') : ''}</a:tcPr></a:tc>`;
        const tr = (cells, bold) => `<a:tr h="${ROW}">${Array.from({ length: cols }, (_, i) => cell(cells[i] ?? '', bold)).join('')}</a:tr>`;
        const h = (rows.length + (head.length ? 1 : 0)) * ROW;
        out.push(`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id++}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${X}" y="${y}"/><a:ext cx="${BODY_W}" cy="${h}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr${head.length ? ' firstRow="1"' : ''}/><a:tblGrid>${`<a:gridCol w="${Math.floor(BODY_W / cols)}"/>`.repeat(cols)}</a:tblGrid>${head.length ? tr(head, true) : ''}${rows.map((r) => tr(r, false)).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`);
        y += h;
      } else if (pic) {
        flush();
        const scale = Math.min(1, BODY_W / (pic.size.width * EMU_PER_PX), BODY_H / (pic.size.height * EMU_PER_PX));
        const [cx, cy] = [Math.round(pic.size.width * EMU_PER_PX * scale), Math.round(pic.size.height * EMU_PER_PX * scale)];
        out.push(`<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id++}" descr="${esc(b.alt)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${pic.id}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(X + Math.round((BODY_W - cx) / 2), y, cx, cy)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`);
        y += cy;
      } else for (const p of flow(b)) if (p) text.push(p);
    };
    blocks.forEach(place);
    flush();
    return out.join('');
  }

  const own = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
  const { before, sections } = slideCut(doc);
  const cuts = [...(before.length ? [{ title: own, blocks: before }] : []), ...sections.map(([head, ...rest]) => ({ title: toPlainText([head]).trim(), blocks: rest }))];
  const slides = cuts.map(({ title, blocks }, k) => {
    rels = [];
    const titleBox = `<p:sp><p:nvSpPr><p:cNvPr id="1000" name="Title"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(X, 365760, BODY_W, 1143000)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${para(run(title, {})) || '<a:p/>'}</p:txBody></p:sp>`;
    const body = shapes(blocks);
    const said = blocks.filter((b) => isMap(b) && b.type === 'notes').flatMap((b) => toPlainText([b]).split('\n').filter((t) => t.trim()).map((t) => para(run(t, {}))));
    const slide = `${XML}<p:sld ${NS}><p:cSld><p:spTree>${GROUP}${titleBox}${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    const notesXml = said.length ? `${XML}<p:notes ${NS}><p:cSld><p:spTree>${GROUP}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${said.join('')}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>` : null;
    if (notesXml) rels.push({ id: `rId${rels.length + 2}`, type: 'notesSlide', target: `../notesSlides/notesSlide${k + 1}.xml` });
    return { slide, notesXml, rels: [{ id: 'rId1', type: 'slideLayout', target: '../slideLayouts/slideLayout1.xml' }, ...rels] };
  });
  const relsXml = (list) => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((r) => `<Relationship Id="${r.id}" Type="${r.type.includes(':') ? r.type : `${REL}/${r.type}`}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
  const withNotes = slides.some((s) => s.notesXml);
  const pml = 'application/vnd.openxmlformats-officedocument.presentationml';
  const part = (name, type) => `<Override PartName="/${name}" ContentType="${type}"/>`;
  const types = [...new Set(media.map((m) => m.name.split('.').pop()))].map((ext) => `<Default Extension="${ext}" ContentType="${MEDIA[ext]}"/>`).join('');
  const overrides = [
    part('ppt/presentation.xml', `${pml}.presentation.main+xml`), part('ppt/slideMasters/slideMaster1.xml', `${pml}.slideMaster+xml`), part('ppt/slideLayouts/slideLayout1.xml', `${pml}.slideLayout+xml`),
    part('ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'), part('docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'),
    ...(withNotes ? [part('ppt/notesMasters/notesMaster1.xml', `${pml}.notesMaster+xml`), part('ppt/theme/theme2.xml', 'application/vnd.openxmlformats-officedocument.theme+xml')] : []),
    ...slides.flatMap((s, k) => [part(`ppt/slides/slide${k + 1}.xml`, `${pml}.slide+xml`), ...(s.notesXml ? [part(`ppt/notesSlides/notesSlide${k + 1}.xml`, `${pml}.notesSlide+xml`)] : [])]),
  ];
  const CLRMAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
  const entries = [
    { name: '[Content_Types].xml', data: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types}${overrides.join('')}</Types>` },
    { name: '_rels/.rels', data: relsXml([{ id: 'rId1', type: 'officeDocument', target: 'ppt/presentation.xml' }, { id: 'rId2', type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', target: 'docProps/core.xml' }]) },
    // The title only: no author and no dates, so the same doc packs to the same bytes.
    { name: 'docProps/core.xml', data: `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(own)}</dc:title></cp:coreProperties>` },
    { name: 'ppt/presentation.xml', data: `${XML}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${withNotes ? '<p:notesMasterIdLst><p:notesMasterId r:id="rId3"/></p:notesMasterIdLst>' : ''}${slides.length ? `<p:sldIdLst>${slides.map((_, k) => `<p:sldId id="${256 + k}" r:id="rId${10 + k}"/>`).join('')}</p:sldIdLst>` : ''}<p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>` },
    { name: 'ppt/_rels/presentation.xml.rels', data: relsXml([{ id: 'rId1', type: 'slideMaster', target: 'slideMasters/slideMaster1.xml' }, { id: 'rId2', type: 'theme', target: 'theme/theme1.xml' }, ...(withNotes ? [{ id: 'rId3', type: 'notesMaster', target: 'notesMasters/notesMaster1.xml' }] : []), ...slides.map((_, k) => ({ id: `rId${10 + k}`, type: 'slide', target: `slides/slide${k + 1}.xml` }))]) },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: `${XML}<p:sldMaster ${NS}><p:cSld><p:spTree>${GROUP}</p:spTree></p:cSld>${CLRMAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>` },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: relsXml([{ id: 'rId1', type: 'slideLayout', target: '../slideLayouts/slideLayout1.xml' }, { id: 'rId2', type: 'theme', target: '../theme/theme1.xml' }]) },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: `${XML}<p:sldLayout ${NS} type="obj" preserve="1"><p:cSld name="Title and Content"><p:spTree>${GROUP}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>` },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: relsXml([{ id: 'rId1', type: 'slideMaster', target: '../slideMasters/slideMaster1.xml' }]) },
    { name: 'ppt/theme/theme1.xml', data: THEME },
    ...(withNotes ? [
      { name: 'ppt/notesMasters/notesMaster1.xml', data: `${XML}<p:notesMaster ${NS}><p:cSld><p:spTree>${GROUP}</p:spTree></p:cSld>${CLRMAP}</p:notesMaster>` },
      { name: 'ppt/notesMasters/_rels/notesMaster1.xml.rels', data: relsXml([{ id: 'rId1', type: 'theme', target: '../theme/theme2.xml' }]) },
      { name: 'ppt/theme/theme2.xml', data: THEME },
    ] : []),
    ...slides.flatMap((s, k) => [
      { name: `ppt/slides/slide${k + 1}.xml`, data: s.slide },
      { name: `ppt/slides/_rels/slide${k + 1}.xml.rels`, data: relsXml(s.rels) },
      ...(s.notesXml ? [
        { name: `ppt/notesSlides/notesSlide${k + 1}.xml`, data: s.notesXml },
        { name: `ppt/notesSlides/_rels/notesSlide${k + 1}.xml.rels`, data: relsXml([{ id: 'rId1', type: 'notesMaster', target: '../notesMasters/notesMaster1.xml' }, { id: 'rId2', type: 'slide', target: `../slides/slide${k + 1}.xml` }]) },
      ] : []),
    ]),
    ...media.map((m) => ({ name: `ppt/media/${m.name}`, data: m.data })),
  ];
  return { data: zip(entries), notes };
}

// A plain theme: black on white, Calibri, flat fills and thin lines.
const three = (x) => x.repeat(3);
const scheme = (x) => `<a:solidFill><a:schemeClr val="${x}"/></a:solidFill>`;
const COLORS = [['dk1', '000000'], ['lt1', 'FFFFFF'], ['dk2', '1F2937'], ['lt2', 'F3F4F6'], ['accent1', '2563EB'], ['accent2', 'DC2626'], ['accent3', '16A34A'], ['accent4', 'CA8A04'], ['accent5', '9333EA'], ['accent6', '0891B2'], ['hlink', '0563C1'], ['folHlink', '954F72']];
const FONT = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
const THEME = `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Portable Doc"><a:themeElements><a:clrScheme name="Portable Doc">${COLORS.map(([k, v]) => `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`).join('')}</a:clrScheme><a:fontScheme name="Portable Doc"><a:majorFont>${FONT}</a:majorFont><a:minorFont>${FONT}</a:minorFont></a:fontScheme><a:fmtScheme name="Portable Doc"><a:fillStyleLst>${three(scheme('phClr'))}</a:fillStyleLst><a:lnStyleLst>${three(`<a:ln w="6350">${scheme('phClr')}</a:ln>`)}</a:lnStyleLst><a:effectStyleLst>${three('<a:effectStyle><a:effectLst/></a:effectStyle>')}</a:effectStyleLst><a:bgFillStyleLst>${three(scheme('phClr'))}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
