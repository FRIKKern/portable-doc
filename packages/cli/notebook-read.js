// SPDX-License-Identifier: Apache-2.0
// A Jupyter notebook (.ipynb, nbformat 4) read as a doc: Markdown cells as blocks, code cells as code,
// their text, error and image outputs kept. No Node built-ins, so the playground bundles it too.

import { readMarkdown } from '@portable-doc/text';

/** Whether `file` names a notebook. */
export const isNotebook = (file) => typeof file === 'string' && file.toLowerCase().endsWith('.ipynb');

// ANSI escapes: CSI (colours, cursor moves), OSC (titles, links) and any other lone ESC pair.
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-_]/g;
const plainText = (s) => s.replace(ANSI, '');
// A JSON value as text: a string as is, a number or boolean written out, else nothing. Never String() or
// join() on what the file holds: {"toString": 1} makes either throw.
const textOf = (v) => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? `${v}` : '');
const source = (s) => (Array.isArray(s) ? s.map(textOf).join('') : typeof s === 'string' ? s : '');
const trimEnd = (s) => s.replace(/\n+$/, '');
const inlineText = (nodes) => (Array.isArray(nodes) ? nodes.map((n) => (typeof n?.value === 'string' ? n.value : typeof n?.text === 'string' ? n.text : inlineText(n?.content ?? n?.children))).join('') : '');
const shell = (title, text) => ({ type: 'terminal', ...(title ? { title } : {}), children: [{ type: 'code', lang: 'text', value: text }] });

const IMAGES = [['image/png', 'png'], ['image/jpeg', 'jpg']];
const fail = (message) => ({ failure: { kind: 'read', message } });

/** Take off each block id in `blocks`, at any depth, that `used` holds (an earlier cell's), and add the rest to `used`; the ids taken off. */
function dropUsedIds(blocks, used) {
  const dropped = [];
  const fresh = [];
  const stack = [blocks];
  while (stack.length) {
    const v = stack.pop();
    if (Array.isArray(v)) for (const c of v) stack.push(c);
    else if (v && typeof v === 'object') {
      if (typeof v.type === 'string' && typeof v.id === 'string' && v.id !== '') {
        if (!used.has(v.id)) fresh.push(v.id);
        else if (Reflect.deleteProperty(v, 'id')) dropped.push(v.id);
      }
      for (const c of Object.values(v)) stack.push(c);
    }
  }
  for (const id of fresh) used.add(id);
  return dropped;
}

/** How many bytes a base64 text decodes to. */
const decodedBytes = (b64) => Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);

/**
 * A notebook's text as { doc, notices, images }, or { failure: { kind: 'read', message } } when it is not
 * JSON or not nbformat 4 or later. `images` is the file name start for image outputs ('report' gives
 * report-cell-3.png): each is an image block and an entry { name, base64 } in images to write beside the
 * doc. `inline` (a byte cap) keeps each image in its block as a data:image URL instead, one over the cap
 * left out with a notebook_image_too_big notice. Neither (a doc on stdout): images are left out with one notice.
 */
export function readNotebook(text, { images: stem, inline } = {}) {
  let nb;
  try {
    nb = JSON.parse(text);
  } catch {
    return fail('not a Jupyter notebook: the file is not JSON');
  }
  if (!nb || typeof nb !== 'object' || Array.isArray(nb)) return fail('not a Jupyter notebook: the JSON is not an object');
  if (!(Number(textOf(nb.nbformat)) >= 4)) return fail(`not a Jupyter notebook import reads: nbformat ${nb.nbformat === undefined ? 'missing' : JSON.stringify(nb.nbformat)}, needs 4 or later (nbconvert --to notebook upgrades it)`);
  if (!Array.isArray(nb.cells)) return fail('not a Jupyter notebook: it has no cells list');
  const lang = [nb.metadata?.kernelspec?.language, nb.metadata?.language_info?.name].find((l) => typeof l === 'string' && l);
  const blocks = [];
  const notices = [];
  const files = [];
  const ids = new Set();
  let imagesLeftOut = 0;
  nb.cells.forEach((c, i) => {
    const cell = i + 1;
    const at = () => `/blocks/${blocks.length}`;
    if (c?.cell_type === 'markdown') {
      const md = source(c.source);
      let read = readMarkdown(md);
      // Front matter means nothing inside a cell: read it as Markdown, a blank line first, lines counted back.
      const shift = read.front?.keys ? 1 : 0;
      if (shift) read = readMarkdown(`\n${md}`);
      for (const n of read.notices) notices.push({ ...n, cell, ...(typeof n.line === 'number' ? { line: n.line - shift } : {}), path: String(n.path ?? '/blocks').replace(/^\/blocks\/(\d+)/, (_, k) => `/blocks/${blocks.length + Number(k)}`) });
      // Each cell keeps its ids unique (readMarkdown); one an earlier cell has is taken off, so the doc's stay unique too.
      for (const id of dropUsedIds(read.blocks, ids)) notices.push({ code: 'block_id_used', cell, path: `/blocks/${blocks.length}`, id, fix: 'give the block an id no other cell uses' });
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
    if (value) blocks.push(lang ? { type: 'code', lang, value } : { type: 'code', value });
    let shot = 0;
    for (const out of Array.isArray(c.outputs) ? c.outputs : []) {
      if (out?.output_type === 'stream') {
        const said = trimEnd(plainText(source(out.text)));
        if (said) blocks.push(shell(out.name === 'stderr' ? 'stderr' : '', said));
      } else if (out?.output_type === 'error') {
        const head = `${plainText(textOf(out.ename ?? 'Error'))}: ${plainText(textOf(out.evalue))}`;
        const trace = trimEnd(plainText((Array.isArray(out.traceback) ? out.traceback : []).map(textOf).join('\n')));
        blocks.push(shell(plainText(textOf(out.ename ?? 'Error')), trace.includes(head) ? trace : trace ? `${trace}\n${head}` : head));
      } else if (out?.output_type === 'execute_result' || out?.output_type === 'display_data') {
        const data = out.data ?? {};
        const image = IMAGES.find(([type]) => data[type]);
        if (image) {
          const base64 = source(data[image[0]]).replace(/\s+/g, '');
          if (inline !== undefined) {
            const bytes = decodedBytes(base64);
            if (bytes > inline) notices.push({ code: 'notebook_image_too_big', cell, path: at(), bytes, max: inline, fix: 'import with the command line, which writes each image beside the doc' });
            else blocks.push({ type: 'image', src: `data:${image[0]};base64,${base64}`, alt: `Output of cell ${cell}` });
          } else if (stem === undefined) imagesLeftOut++;
          else {
            shot++;
            const name = `${stem}-cell-${cell}${shot > 1 ? `-${shot}` : ''}.${image[1]}`;
            files.push({ name, base64 });
            blocks.push({ type: 'image', src: name, alt: `Output of cell ${cell}` });
          }
        } else if (data['text/plain'] !== undefined) {
          const said = trimEnd(plainText(source(data['text/plain'])));
          if (said) blocks.push(shell('', said));
        }
        if (data['text/html'] !== undefined) notices.push({ code: 'notebook_html_left_out', cell, path: at(), fix: 'export the HTML output as an image or text to keep it' });
      }
    }
  });
  if (imagesLeftOut) notices.push({ code: 'notebook_images_left_out', path: '/blocks', count: imagesLeftOut, fix: 'give -o so each image is written beside the doc' });
  const given = typeof nb.metadata?.title === 'string' && nb.metadata.title.trim() ? nb.metadata.title.trim() : undefined;
  const title = given ?? inlineText(blocks.find((b) => b.type === 'heading' && b.level === 1)?.content).trim();
  const doc = { ...(title ? { title } : {}), blocks };
  return { doc, notices, images: files };
}
