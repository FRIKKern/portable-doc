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
const ATTACHED = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
// The largest attachment kept in the doc as a data:image address (data-images.js MAX_DATA_IMAGE).
const MAX_INLINE = 10 * 1024 * 1024;
// Jupyter Book and nbconvert cell tags import honours, in the order the notice counts them.
const TAGS = ['remove-cell', 'remove-input', 'remove-output', 'hide-cell', 'hide-input', 'hide-output'];
const fail = (message) => ({ failure: { kind: 'read', message } });

/** How many bytes a base64 text decodes to. */
const decodedBytes = (b64) => Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);

/** A cell's honoured tags: metadata.tags, and the older jupyter.source_hidden / outputs_hidden as hide-input / hide-output. */
function cellTags(c) {
  const m = c?.metadata ?? {};
  const tags = new Set((Array.isArray(m.tags) ? m.tags : []).filter((t) => TAGS.includes(t)));
  if (m.jupyter?.source_hidden === true) tags.add('hide-input');
  if (m.jupyter?.outputs_hidden === true) tags.add('hide-output');
  return tags;
}

/**
 * A notebook's text as { doc, notices, images }, or { failure: { kind: 'read', message } } when it is not
 * JSON or not nbformat 4 or later. `images` is the file name start for image outputs ('report' gives
 * report-cell-3.png): each is an image block and an entry { name, base64 } in images to write beside the
 * doc. `inline` (a byte cap) keeps each image in its block as a data:image URL instead, one over the cap
 * left out with a notebook_image_too_big notice. Neither (a doc on stdout): images are left out with one notice.
 * A Markdown cell's ![x](attachment:plot.png) points at <stem>-cell-N-plot.png, written as images are; without
 * `stem` it is a data:image address up to `inline` (else 10 MB) bytes. Cell tags are honoured unless `allCells`:
 * remove-cell, remove-input and remove-output leave that part out; hide-input and hide-cell fold the code into an
 * expandable "Show code", hide-output the outputs into "Show output"; one notebook_cell_tags notice counts them.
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
  const honoured = new Map();
  const honour = (tag) => honoured.set(tag, (honoured.get(tag) ?? 0) + 1);
  // A Markdown cell's attachment: addresses pointed at their files, or data:image addresses on stdout.
  const attach = (md, c, cell) => {
    const bundle = c.attachments && typeof c.attachments === 'object' ? c.attachments : {};
    const named = new Set();
    return md.replace(/(\]\(\s*<?|src=["'])attachment:([^\s)"'>]+)/g, (whole, lead, raw) => {
      let name = raw;
      try {
        name = decodeURIComponent(raw);
      } catch {
        // A malformed %-escape: the name as written.
      }
      const data = bundle[name] ?? bundle[raw];
      const type = data && typeof data === 'object' && ATTACHED.find((t) => data[t]);
      if (!type) return whole;
      const base64 = source(data[type]).replace(/\s+/g, '');
      if (stem === undefined) {
        const max = inline ?? MAX_INLINE;
        const bytes = decodedBytes(base64);
        if (bytes <= max) return `${lead}data:${type};base64,${base64}`;
        notices.push({ code: 'notebook_image_too_big', cell, path: `/blocks/${blocks.length}`, bytes, max, fix: 'import with -o, which writes each attachment beside the doc' });
        return whole;
      }
      const file = `${stem}-cell-${cell}-${name.replace(/[^A-Za-z0-9._-]+/g, '-')}`;
      if (!named.has(file)) files.push({ name: file, base64 });
      named.add(file);
      return `${lead}./${file}`;
    });
  };
  nb.cells.forEach((c, i) => {
    const cell = i + 1;
    const tags = allCells ? new Set() : cellTags(c);
    if (tags.has('remove-cell')) return honour('remove-cell');
    let into = blocks;
    const put = (b) => into.push(b);
    const at = () => (into === blocks ? `/blocks/${blocks.length}` : `/blocks/${blocks.length - 1}/blocks/${into.length}`);
    if (c?.cell_type === 'markdown') {
      const md = attach(source(c.source), c, cell);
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
    const hide = ['hide-input', 'hide-cell'].filter((t) => tags.has(t));
    if (tags.has('remove-input')) honour('remove-input');
    else if (value && hide.length) {
      hide.forEach(honour);
      blocks.push({ type: 'expandable', summary: 'Show code', blocks: [code] });
    } else if (value) blocks.push(code);
    const outputs = Array.isArray(c.outputs) ? c.outputs : [];
    if (outputs.length && tags.has('remove-output')) return honour('remove-output');
    if (outputs.length && tags.has('hide-output')) {
      honour('hide-output');
      into = [];
      blocks.push({ type: 'expandable', summary: 'Show output', blocks: into });
    }
    let shot = 0;
    for (const out of outputs) {
      if (out?.output_type === 'stream') {
        const said = trimEnd(plainText(source(out.text)));
        if (said) put(shell(out.name === 'stderr' ? 'stderr' : '', said));
      } else if (out?.output_type === 'error') {
        const head = `${plainText(String(out.ename ?? 'Error'))}: ${plainText(String(out.evalue ?? ''))}`;
        const trace = trimEnd(plainText((Array.isArray(out.traceback) ? out.traceback : []).join('\n')));
        put(shell(plainText(String(out.ename ?? 'Error')), trace.includes(head) ? trace : trace ? `${trace}\n${head}` : head));
      } else if (out?.output_type === 'execute_result' || out?.output_type === 'display_data') {
        const data = out.data ?? {};
        const image = IMAGES.find(([type]) => data[type]);
        if (image) {
          const base64 = source(data[image[0]]).replace(/\s+/g, '');
          if (inline !== undefined) {
            const bytes = decodedBytes(base64);
            if (bytes > inline) notices.push({ code: 'notebook_image_too_big', cell, path: at(), bytes, max: inline, fix: 'import with the command line, which writes each image beside the doc' });
            else put({ type: 'image', src: `data:${image[0]};base64,${base64}`, alt: `Output of cell ${cell}` });
          } else if (stem === undefined) imagesLeftOut++;
          else {
            shot++;
            const name = `${stem}-cell-${cell}${shot > 1 ? `-${shot}` : ''}.${image[1]}`;
            files.push({ name, base64 });
            put({ type: 'image', src: name, alt: `Output of cell ${cell}` });
          }
        } else if (data['text/plain'] !== undefined) {
          const said = trimEnd(plainText(source(data['text/plain'])));
          if (said) put(shell('', said));
        }
        if (data['text/html'] !== undefined) notices.push({ code: 'notebook_html_left_out', cell, path: at(), fix: 'export the HTML output as an image or text to keep it' });
      }
    }
    if (into !== blocks && !into.length) blocks.pop();
  });
  if (honoured.size) {
    const counts = TAGS.filter((t) => honoured.has(t)).map((t) => `${t} ${honoured.get(t)}`);
    notices.push({ code: 'notebook_cell_tags', path: '/blocks', count: [...honoured.values()].reduce((a, b) => a + b, 0), fix: `${counts.join(', ')} honoured; import with --all-cells to keep every cell as written` });
  }
  if (imagesLeftOut) notices.push({ code: 'notebook_images_left_out', path: '/blocks', count: imagesLeftOut, fix: 'give -o so each image is written beside the doc' });
  const given = typeof nb.metadata?.title === 'string' && nb.metadata.title.trim() ? nb.metadata.title.trim() : undefined;
  const title = given ?? inlineText(blocks.find((b) => b.type === 'heading' && b.level === 1)?.content).trim();
  const doc = { ...(title ? { title } : {}), blocks };
  return { doc, notices, images: files };
}
