// SPDX-License-Identifier: Apache-2.0
// Pandoc's JSON AST (pandoc -t json): a .json file only when its root object has a pandoc-api-version key, so it never takes a doc or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromPandocJson, pandocRoot } from '../pandoc-json-import.js';

export const format = {
  order: 255,
  id: 'pandoc-json',
  name: 'Pandoc JSON AST',
  // Its own ending first, which convert --from pandoc-json names its input by; a .json file only by its root.
  ends: ['pandoc', 'json'],
  root: (text, end) => end === 'pandoc' || pandocRoot(text),
  browser: true,
  read: (text, { limits } = {}) => fromPandocJson(text, limits),
  help: `Pandoc's JSON AST (pandoc -t json output: a .json whose root has pandoc-api-version, api 1.22 or 1.23; convert --from
pandoc-json) imports too, so anything Pandoc reads (Word, LaTeX, EPUB, man, wikis) reaches a doc; pandoc is never run.
Meta title, author, date, lang and keywords as plain text; Header with its id as the anchor, Para, Plain and LineBlock;
marks, Link and Image (never fetched or read), Math, Code and Note as a footnote; bullet, ordered and definition lists;
BlockQuote; CodeBlock with its first class as the language; Table with caption, head and body (spans as plain cells);
Figure; a note, tip or warning Div as a callout; HorizontalRule; RawBlock and RawInline as code, never run. Any other
node keeps its words with a notice.`,
  sample: '{"pandoc-api-version":[1,23,1],"meta":{"title":{"t":"MetaInlines","c":[{"t":"Str","c":"Packing"}]}},"blocks":[{"t":"Header","c":[1,["gear",[],[]],[{"t":"Str","c":"Gear"}]]},{"t":"Para","c":[{"t":"Str","c":"Pack"},{"t":"Space"},{"t":"Emph","c":[{"t":"Str","c":"water"}]},{"t":"Str","c":"."}]},{"t":"BulletList","c":[[{"t":"Plain","c":[{"t":"Str","c":"tent"}]}]]}]}',
};
