// SPDX-License-Identifier: Apache-2.0
// A Jupyter notebook (.ipynb, nbformat 4) read as a doc: Markdown cells as blocks, code cells as code,
// their text, error and image outputs kept. No Node built-ins, so the playground bundles it too.

import { readMarkdown } from '@portable-doc/text';

/** Whether `file` names a notebook. */
export const isNotebook = (file) => typeof file === 'string' && file.toLowerCase().endsWith('.ipynb');

// ANSI escapes: CSI (colours, cursor moves), OSC (titles, links) and any other lone ESC pair.
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-_]/g;
const plainText = (s) => s.replace(ANSI, '');
const source = (s) => (Array.isArray(s) ? s.join('') : typeof s === 'string' ? s : '');
const trimEnd = (s) => s.replace(/\n+$/, '');
const inlineText = (nodes) => (Array.isArray(nodes) ? nodes.map((n) => (typeof n?.value === 'string' ? n.value : typeof n?.text === 'string' ? n.text : inlineText(n?.content ?? n?.children))).join('') : '');
const shell = (title, text) => ({ type: 'terminal', ...(title ? { title } : {}), children: [{ type: 'code', lang: 'text', value: text }] });

const IMAGES = [['image/png', 'png'], ['image/jpeg', 'jpg']];
const fail = (message) => ({ failure: { kind: 'read', message } });

/** How many bytes a base64 text decodes to. */
const decodedBytes = (b64) => Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
// The largest Markdown-cell attachment kept in a doc on stdout as a data:image URL, as import keeps data: images.
const ATTACHMENT_BYTES = 10 * 1024 * 1024;
// Jupyter Book and nbconvert cell tags, and the older metadata.jupyter flags, as what import leaves out or folds.
const TAGS = ['remove-cell', 'remove-input', 'remove-output', 'hide-cell', 'hide-input', 'hide-output'];
function cellTags(c) {
  const tags = new Set((Array.isArray(c?.metadata?.tags) ? c.metadata.tags : []).filter((t) => TAGS.includes(t)));
  if (c?.metadata?.jupyter?.source_hidden === true) tags.add('hide-input');
  if (c?.metadata?.jupyter?.outputs_hidden === true) tags.add('hide-output');
  return tags;
}
const decoded = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
const fold = (summary, blocks) => ({ type: 'expandable', summary, open: false, blocks });
// Each image src in `node` (a block or inline, nested) that is a key of `to` set to its value.
function relinkSrc(node, to) {
  if (Array.isArray(node)) return node.forEach((n) => relinkSrc(n, to));
  if (!node || typeof node !== 'object') return;
  if (typeof node.src === 'string' && Object.hasOwn(to, node.src)) node.src = to[node.src];
  for (const v of Object.values(node)) if (v && typeof v === 'object') relinkSrc(v, to);
}

/**
 * A notebook's text as { doc, notices, images }, or { failure: { kind: 'read', message } } when it is not
 * JSON or not nbformat 4 or later. `images` is the file name start for image outputs ('report' gives
 * report-cell-3.png): each is an image block and an entry { name, base64 } in images to write beside the
 * doc. `inline` (a byte cap) keeps each image in its block as a data:image URL instead, one over the cap
 * left out with a notebook_image_too_big notice. Neither (a doc on stdout): images are left out with one notice.
 * A Markdown cell's attachment images (![x](attachment:plot.png)) are written the same way, as
 * report-cell-3-plot.png, or kept as data:image URLs (on stdout up to 10 MB). Cell tags are followed:
 * remove-cell, remove-input and remove-output leave that part out; hide-input and hide-cell fold the
 * code into an expandable "Show code", hide-output the outputs into "Show output"; one
 * notebook_tags_followed notice counts each. `allCells` reads every cell as if untagged.
 */
export function readNotebook(text, { images: stem, inline, allCells = false } = {}) {
  let nb;
  try {
    nb = JSON.parse(text);
  } catch {
    return fail('not a Jupyter notebook: the file is not JSON');
  }
  if (!nb || typeof nb !== 'object' || Array.isArray(nb)) return fail('not a Jupyter notebook: the JSON is not an object');
  if (!(Number(nb.nbformat) >= 4)) return fail(`not a Jupyter notebook import reads: nbformat ${nb.nbformat === undefined ? 'missing' : JSON.stringify(nb.nbformat)}, needs 4 or later (nbconvert --to notebook upgrades it)`);
  if (!Array.isArray(nb.cells)) return fail('not a Jupyter notebook: it has no cells list');
  const lang = [nb.metadata?.kernelspec?.language, nb.metadata?.language_info?.name].find((l) => typeof l === 'string' && l);
  const blocks = [];
  const notices = [];
  const files = [];
  let imagesLeftOut = 0;
  const followed = { 'remove-cell': 0, 'remove-input': 0, 'remove-output': 0, 'hide-input': 0, 'hide-output': 0 };
  nb.cells.forEach((c, i) => {
    const cell = i + 1;
    const tags = allCells ? new Set() : cellTags(c);
    if (tags.has('remove-cell')) return void followed['remove-cell']++;
    if (c?.cell_type === 'markdown') {
      let md = source(c.source);
      // Each attachment image read through a stand-in address, then pointed at its file or data:image URL.
      const to = {};
      md = md.replace(/(\]\(\s*<?)attachment:([^\s)>]+)/g, (whole, before, written) => {
        const name = decoded(written);
        const data = c.attachments?.[name];
        const image = data && typeof data === 'object' && IMAGES.find(([type]) => data[type]);
        if (!image) return whole;
        const base64 = source(data[image[0]]).replace(/\s+/g, '');
        const stand = `./attachment-${cell}-${Object.keys(to).length}`;
        const cap = inline ?? ATTACHMENT_BYTES;
        if (stem !== undefined) {
          const file = `${stem}-cell-${cell}-${name.replace(/[^\w.-]+/g, '-')}`;
          if (!files.some((f) => f.name === file)) files.push({ name: file, base64 });
          to[stand] = file;
        } else if (decodedBytes(base64) > cap) {
          notices.push({ code: 'notebook_image_too_big', cell, path: `/blocks/${blocks.length}`, bytes: decodedBytes(base64), max: cap, fix: 'import with -o, which writes each image beside the doc' });
          return whole;
        } else to[stand] = `data:${image[0]};base64,${base64}`;
        return `${before}${stand}`;
      });
      let read = readMarkdown(md);
      // Front matter means nothing inside a cell: read it as Markdown, a blank line first, lines counted back.
      const shift = read.front?.keys ? 1 : 0;
      if (shift) read = readMarkdown(`\n${md}`);
      relinkSrc(read.blocks, to);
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
    if (value && tags.has('remove-input')) followed['remove-input']++;
    else if (value && (tags.has('hide-input') || tags.has('hide-cell'))) {
      followed['hide-input']++;
      blocks.push(fold('Show code', [code]));
    } else if (value) blocks.push(code);
    const outputs = Array.isArray(c.outputs) ? c.outputs : [];
    if (outputs.length && tags.has('remove-output')) return void followed['remove-output']++;
    // Hidden outputs go into one expandable at the next block; a notice's path points inside it.
    const hidden = outputs.length > 0 && tags.has('hide-output');
    const into = hidden ? [] : blocks;
    const at = () => (hidden ? `/blocks/${blocks.length}/blocks/${into.length}` : `/blocks/${blocks.length}`);
    let shot = 0;
    for (const out of outputs) {
      if (out?.output_type === 'stream') {
        const said = trimEnd(plainText(source(out.text)));
        if (said) into.push(shell(out.name === 'stderr' ? 'stderr' : '', said));
      } else if (out?.output_type === 'error') {
        const head = `${plainText(String(out.ename ?? 'Error'))}: ${plainText(String(out.evalue ?? ''))}`;
        const trace = trimEnd(plainText((Array.isArray(out.traceback) ? out.traceback : []).join('\n')));
        into.push(shell(plainText(String(out.ename ?? 'Error')), trace.includes(head) ? trace : trace ? `${trace}\n${head}` : head));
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
    if (hidden && into.length) {
      followed['hide-output']++;
      blocks.push(fold('Show output', into));
    }
  });
  const counts = Object.fromEntries(Object.entries(followed).filter(([, n]) => n));
  if (Object.keys(counts).length) notices.push({ code: 'notebook_tags_followed', path: '/blocks', ...counts, fix: 'import with --all-cells to read every cell as written' });
  if (imagesLeftOut) notices.push({ code: 'notebook_images_left_out', path: '/blocks', count: imagesLeftOut, fix: 'give -o so each image is written beside the doc' });
  const given = typeof nb.metadata?.title === 'string' && nb.metadata.title.trim() ? nb.metadata.title.trim() : undefined;
  const title = given ?? inlineText(blocks.find((b) => b.type === 'heading' && b.level === 1)?.content).trim();
  const doc = { ...(title ? { title } : {}), blocks };
  return { doc, notices, images: files };
}
