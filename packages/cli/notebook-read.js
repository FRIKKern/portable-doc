// SPDX-License-Identifier: Apache-2.0
// A Jupyter notebook (.ipynb, nbformat 4) read as a doc: Markdown cells as blocks, code cells as code,
// their text, error and image outputs kept. No Node built-ins, so the playground bundles it too.

import { importMeta, readMarkdown } from '@portable-doc/text';

/** Whether `file` names a notebook. */
export const isNotebook = (file) => typeof file === 'string' && file.toLowerCase().endsWith('.ipynb');

// ANSI escapes: CSI (colours, cursor moves), OSC (titles, links) and any other lone ESC pair.
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-_]/g;
const plainText = (s) => s.replace(ANSI, '');
const source = (s) => (Array.isArray(s) ? s.join('') : typeof s === 'string' ? s : '');
// The text without its closing line ends, cut by one walk back from the end: /\n+$/ tries a run of line ends
// from each of its characters, a square on a long run that something other than a line end follows.
const trimEnd = (s) => {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return end === s.length ? s : s.slice(0, end);
};
// Whether `text` holds `part`, in UTF-16 code units as includes reads them, in one walk (Knuth-Morris-Pratt):
// includes can try a long near-match again from each place, a square on a traceback much like its last line.
function holds(text, part) {
  const m = part.length;
  if (m === 0) return true;
  if (m > text.length) return false;
  const back = new Int32Array(m);
  for (let i = 1, k = 0; i < m; i++) {
    while (k > 0 && part.charCodeAt(i) !== part.charCodeAt(k)) k = back[k - 1];
    if (part.charCodeAt(i) === part.charCodeAt(k)) k++;
    back[i] = k;
  }
  for (let i = 0, k = 0; i < text.length; i++) {
    while (k > 0 && text.charCodeAt(i) !== part.charCodeAt(k)) k = back[k - 1];
    if (text.charCodeAt(i) === part.charCodeAt(k)) k++;
    if (k === m) return true;
  }
  return false;
}
const inlineText = (nodes) => (Array.isArray(nodes) ? nodes.map((n) => (typeof n?.value === 'string' ? n.value : typeof n?.text === 'string' ? n.text : inlineText(n?.content ?? n?.children))).join('') : '');
const shell = (title, text) => ({ type: 'terminal', ...(title ? { title } : {}), children: [{ type: 'code', lang: 'text', value: text }] });

const IMAGES = [['image/png', 'png'], ['image/jpeg', 'jpg']];
const fail = (message) => ({ failure: { kind: 'read', message } });

/** How many bytes a base64 text decodes to. */
const decodedBytes = (b64) => Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);

// The cell tags Jupyter Book and nbconvert honour, and the words the notice counts each in.
const TAGS = [
  ['remove-cell', 'cells removed'],
  ['remove-input', 'inputs removed'],
  ['remove-output', 'outputs removed'],
  ['hide-input', 'inputs folded under Show code'],
  ['hide-output', 'outputs folded under Show output'],
];
// A cell's tags: metadata.tags, with the older jupyter.source_hidden and outputs_hidden as hide-*,
// and hide-cell as hide-input (its outputs still shown).
function tagsOf(c) {
  const tags = new Set(Array.isArray(c?.metadata?.tags) ? c.metadata.tags.filter((t) => typeof t === 'string') : []);
  if (c?.metadata?.jupyter?.source_hidden === true || tags.has('hide-cell')) tags.add('hide-input');
  if (c?.metadata?.jupyter?.outputs_hidden === true) tags.add('hide-output');
  return tags;
}
// Attachments a Markdown cell's images may name: png, jpeg and gif. On stdout one is kept as a
// data:image URL up to this many bytes, as the CLI keeps a data: image it cannot write out.
const ATTACHED = ['image/png', 'image/jpeg', 'image/gif'];
const MAX_ATTACHMENT = 10 * 1024 * 1024;
const unescaped = (name) => {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
};

/**
 * A notebook's text as { doc, notices, images }, or { failure: { kind: 'read', message } } when it is not
 * JSON or not nbformat 4 or later. `images` is the file name start for image outputs ('report' gives
 * report-cell-3.png): each is an image block and an entry { name, base64 } in images to write beside the
 * doc, as is a Markdown cell's attached image (![x](attachment:plot.png) gives report-cell-3-plot.png;
 * without `images` it stays a data:image URL up to `inline` or 10 MB). Cell tags are honoured: remove-cell,
 * remove-input and remove-output leave that part out, hide-input and hide-cell fold the code into an
 * expandable "Show code", hide-output the outputs into "Show output", counted in one notice; `allCells`
 * reads every cell as untagged. `inline` (a byte cap) keeps each image in its block as a data:image URL
 * instead, one over the cap left out with a notebook_image_too_big notice. Neither (a doc on stdout): images are left out with one notice.
 */
export function readNotebook(text, { images: stem, inline, allCells = false } = {}) {
  let nb;
  try {
    nb = JSON.parse(text);
  } catch {
    return fail('not a Jupyter notebook: the file is not JSON');
  }
  if (!nb || typeof nb !== 'object' || Array.isArray(nb)) return fail('not a Jupyter notebook: the JSON is not an object');
  if (!(Number(nb.nbformat) >= 4)) return fail(`not a Jupyter notebook import reads: nbformat ${typeof nb.nbformat === 'number' ? nb.nbformat : nb.nbformat === undefined ? 'missing' : 'is no number'}, needs 4 or later (nbconvert --to notebook upgrades it)`);
  if (!Array.isArray(nb.cells)) return fail('not a Jupyter notebook: it has no cells list');
  const lang = [nb.metadata?.kernelspec?.language, nb.metadata?.language_info?.name].find((l) => typeof l === 'string' && l);
  const blocks = [];
  const notices = [];
  const files = [];
  // The names in files, so a name already written is found at once, not by a walk of files for each image.
  const named = new Set();
  let imagesLeftOut = 0;
  const honoured = new Map();
  // A Markdown cell's ![x](attachment:name) pointed at its image: a file beside the doc, else a data:image URL.
  const attachments = (md, attached, cell) => {
    if (!attached || typeof attached !== 'object') return md;
    // Each attachment's type and base64, read once: a cell naming one image many times reads it once, not each time.
    const read = new Map();
    const attachment = (name) => {
      if (!read.has(name)) {
        const type = Object.hasOwn(attached, name) ? ATTACHED.find((t) => source(attached[name]?.[t])) : undefined;
        read.set(name, type ? { type, base64: source(attached[name][type]).replace(/\s+/g, '') } : null);
      }
      return read.get(name);
    };
    return md.replace(/(\]\(\s*)(<?)attachment:([^)\s>]+)(>?)/g, (whole, open, lt, raw, gt) => {
      const name = unescaped(raw);
      const found = attachment(name);
      if (!found) return whole;
      const { type, base64 } = found;
      if (stem === undefined) {
        const max = inline ?? MAX_ATTACHMENT;
        const bytes = decodedBytes(base64);
        if (bytes <= max) return `${open}${lt}data:${type};base64,${base64}${gt}`;
        notices.push({ code: 'notebook_image_too_big', cell, path: `/blocks/${blocks.length}`, bytes, max, fix: inline === undefined ? 'give -o so each image is written beside the doc' : 'import with the command line, which writes each image beside the doc' });
        return whole;
      }
      const file = `${stem}-cell-${cell}-${name.replace(/[^\w.-]+/g, '-')}`;
      if (!named.has(file)) {
        named.add(file);
        files.push({ name: file, base64 });
      }
      return `${open}${lt}./${file}${gt}`;
    });
  };
  nb.cells.forEach((c, i) => {
    const cell = i + 1;
    const tags = allCells ? new Set() : tagsOf(c);
    const count = (tag) => honoured.set(tag, (honoured.get(tag) ?? 0) + 1);
    if (tags.has('remove-cell')) return void count('remove-cell');
    let at = () => `/blocks/${blocks.length}`;
    if (c?.cell_type === 'markdown') {
      const md = attachments(source(c.source), c.attachments, cell);
      let read = readMarkdown(md);
      // Front matter means nothing inside a cell: read it as Markdown, a blank line first, lines counted back.
      const shift = read.front?.keys ? 1 : 0;
      if (shift) read = readMarkdown(`\n${md}`);
      for (const n of read.notices) notices.push({ ...n, cell, ...(typeof n.line === 'number' ? { line: n.line - shift } : {}), path: String(n.path ?? '/blocks').replace(/^\/blocks\/(\d+)/, (_, k) => `/blocks/${blocks.length + Number(k)}`) });
      for (const b of read.blocks) blocks.push(b);
      return;
    }
    if (c?.cell_type === 'raw') {
      const value = trimEnd(source(c.source));
      if (value) blocks.push({ type: 'code', value });
      return;
    }
    if (c?.cell_type !== 'code') return;
    const value = trimEnd(source(c.source));
    const code = lang ? { type: 'code', lang, value } : { type: 'code', value };
    if (value && tags.has('remove-input')) count('remove-input');
    else if (value && tags.has('hide-input')) {
      count('hide-input');
      blocks.push({ type: 'expandable', summary: 'Show code', blocks: [code] });
    } else if (value) blocks.push(code);
    const outputs = Array.isArray(c.outputs) ? c.outputs : [];
    if (outputs.length && tags.has('remove-output')) return void count('remove-output');
    // hide-output: the outputs go into one expandable "Show output", left out if they give no block.
    const fold = outputs.length && tags.has('hide-output') ? { type: 'expandable', summary: 'Show output', blocks: [] } : null;
    const into = fold ? fold.blocks : blocks;
    if (fold) at = () => `/blocks/${blocks.length}/blocks/${into.length}`;
    let shot = 0;
    for (const out of outputs) {
      if (out?.output_type === 'stream') {
        const said = trimEnd(plainText(source(out.text)));
        if (said) into.push(shell(out.name === 'stderr' ? 'stderr' : '', said));
      } else if (out?.output_type === 'error') {
        const head = `${plainText(String(out.ename ?? 'Error'))}: ${plainText(String(out.evalue ?? ''))}`;
        const trace = trimEnd(plainText((Array.isArray(out.traceback) ? out.traceback : []).join('\n')));
        into.push(shell(plainText(String(out.ename ?? 'Error')), holds(trace, head) ? trace : trace ? `${trace}\n${head}` : head));
      } else if (out?.output_type === 'execute_result' || out?.output_type === 'display_data') {
        const data = out.data ?? {};
        const image = IMAGES.find(([type]) => data[type]);
        if (image) {
          const base64 = source(data[image[0]]).replace(/\s+/g, '');
          if (inline !== undefined) {
            const bytes = decodedBytes(base64);
            if (bytes > inline) notices.push({ code: 'notebook_image_too_big', cell, path: at(), bytes, max: inline, fix: 'import with the command line, which writes each image beside the doc' });
            else into.push({ type: 'image', src: `data:${image[0]};base64,${base64}`, alt: `Output of cell ${cell}` });
          } else if (stem === undefined) imagesLeftOut++;
          else {
            shot++;
            const name = `${stem}-cell-${cell}${shot > 1 ? `-${shot}` : ''}.${image[1]}`;
            named.add(name);
            files.push({ name, base64 });
            into.push({ type: 'image', src: name, alt: `Output of cell ${cell}` });
          }
        } else if (data['text/plain'] !== undefined) {
          const said = trimEnd(plainText(source(data['text/plain'])));
          if (said) into.push(shell('', said));
        }
        if (data['text/html'] !== undefined) notices.push({ code: 'notebook_html_left_out', cell, path: at(), fix: 'export the HTML output as an image or text to keep it' });
      }
    }
    if (fold?.blocks.length) {
      count('hide-output');
      blocks.push(fold);
    }
  });
  if (honoured.size) {
    const said = TAGS.filter(([tag]) => honoured.has(tag)).map(([tag, words]) => `${honoured.get(tag)} ${words}`).join(', ');
    notices.push({ code: 'notebook_cell_tags', path: '/blocks', counts: Object.fromEntries(honoured), fix: `${said} as the cell tags ask; give --all-cells to read every cell as written` });
  }
  if (imagesLeftOut) notices.push({ code: 'notebook_images_left_out', path: '/blocks', count: imagesLeftOut, fix: 'give -o so each image is written beside the doc' });
  const given = typeof nb.metadata?.title === 'string' && nb.metadata.title.trim() ? nb.metadata.title.trim() : undefined;
  const title = given ?? inlineText(blocks.find((b) => b.type === 'heading' && b.level === 1)?.content).trim();
  // The notebook's own metadata: authors ([{ name }], as Jupyter Book and nbconvert write them), lang, date and keywords (not the kernel's language).
  const md = nb.metadata && typeof nb.metadata === 'object' ? nb.metadata : {};
  const meta = Object.fromEntries(Object.entries({ lang: md.lang, author: md.authors ?? md.author, date: md.date, tags: md.keywords }).filter(([, v]) => typeof v === 'string' || Array.isArray(v)));
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices, images: files };
}
