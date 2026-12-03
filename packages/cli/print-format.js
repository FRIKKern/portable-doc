// SPDX-License-Identifier: Apache-2.0
// One block or one cut section as a doc of its own, in any format of formats.js's table that prints as
// text, for `get --format` and `section --format`; the binary ones are refused, pointing at render -o.
import { FORMATS, formatRow } from './formats.js';
import { htmlMissing, renderHtml, stylesheet } from './shared.js';

/** The table's formats that print as text, in the table's order: every row but the binary ones. */
export const textFormats = () => FORMATS.filter((row) => !row.binary).map((row) => row.name);

/** A usage error's words when `format` is a binary row of the table, else null. */
export function binaryRefusal(format, command) {
  const row = formatRow(format);
  if (!row?.binary) return null;
  return `--format ${format} writes a file, so ${command} cannot print it; render writes it: render <file> --format ${format}${command === 'section' ? ' --section <name>' : ''} -o out.${row.ending}`;
}

/** `doc` as render --format `format` writes it with no other flag: { text }, or { missing }, why html or slides cannot load. `base` is the doc file's folder. */
export async function printAs(doc, format, { base = '.' } = {}) {
  if (format === 'html') {
    const r = await renderHtml(doc);
    return r.missing ? { missing: r.missing } : { text: r.html };
  }
  if (format === 'slides') {
    const missing = htmlMissing();
    if (missing) return { missing: missing.replace(/^html/, 'slides') };
    const css = stylesheet();
    if (css === null) return { missing: 'slides needs @portable-doc/react built; run "npm run react:build" in the repo' };
    const [{ deck }, fields, embeds] = await Promise.all([import('./slides.js'), import('@portable-doc/react/field-blocks'), import('@portable-doc/react/embed')]);
    return { text: deck(doc, { css, blocks: { ...fields.fieldBlocks, ...embeds.embedBlocks() } }).html };
  }
  const row = formatRow(format);
  const value = row.write(doc, { base });
  return { text: row.print ? row.print(value) : value };
}

/** `words` as "a, b or c", wrapped to 76 cells, each line after the first `indent` cells in. */
export function wrappedList(words, indent) {
  const lines = [''];
  words.forEach((w, i) => {
    const word = i === words.length - 1 ? w : i === words.length - 2 ? `${w} or` : `${w},`;
    const last = lines[lines.length - 1];
    if (last && indent + last.length + 1 + word.length > 76) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  });
  return lines.join(`\n${' '.repeat(indent)}`);
}
