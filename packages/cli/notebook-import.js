// SPDX-License-Identifier: Apache-2.0
// `portable-doc import` of a Jupyter notebook (.ipynb, nbformat 4): notebook-read.js reads it, this
// adds ids and writes its images.

import fs from 'node:fs';
import path from 'node:path';
import { withIds } from './import-ids.js';
import { readNotebook as read } from './notebook-read.js';
import { writeWords } from './shared.js';

export { isNotebook } from './notebook-read.js';

/**
 * A notebook's text as { doc, notices, images }, or { failure: { kind: 'read', message } } when it is not
 * JSON or not nbformat 4 or later. `images` is the file name start for image outputs ('report' gives
 * report-cell-3.png): each is an image block and an entry { name, data } in images to write beside the
 * doc; left undefined (a doc on stdout), images are left out with one notice. With `ids`, withIds; with
 * `allCells`, cell tags (remove-cell, hide-input and the rest) are not followed.
 */
export function readNotebook(text, { ids = false, images, allCells = false } = {}) {
  const out = read(text, { images, allCells });
  if (out.failure) return out;
  const { doc, notices } = out;
  return { ...(ids ? withIds(doc, notices) : { doc, notices }), images: out.images.map(({ name, base64 }) => ({ name, data: Buffer.from(base64, 'base64') })) };
}

/** Write each { name, data } of `images` into `folder`; a failure as { kind: 'write', message }. */
export function writeImages(images = [], folder) {
  for (const { name, data } of images) {
    try {
      fs.writeFileSync(path.join(folder, name), data);
    } catch (error) {
      return { kind: 'write', message: `cannot write ${name}: ${writeWords(error)}` };
    }
  }
}
