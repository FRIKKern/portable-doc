// The playground's paste way in: HTML copied from Google Docs or a web page goes in as blocks,
// read by the HTML import, each with a fresh id; a text-only clipboard pastes as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { blocksFromClipboard, marksByStyle, pastedHtml, plainPasteKey } from './playground/paste-html.js';
import { enter } from './playground/ways-in.js';

// As Google Docs puts a copy on the clipboard: one <b> wrapper of normal weight, marks said by span styles.
const span = (style, words) => `<span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;${style}white-space:pre-wrap;">${words}</span>`;
const DOCS = [
  '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1a2b3c4d-7fff-0000-1111-222233334444">',
  `<h2 dir="ltr" style="line-height:1.38;margin-top:18pt;margin-bottom:6pt;">${span('font-weight:400;font-style:normal;', 'Trip plan')}</h2>`,
  '<p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;">',
  span('font-weight:400;font-style:normal;', 'Pack the '),
  span('font-weight:700;font-style:normal;', 'tent'),
  span('font-weight:400;font-style:normal;', ' and read the '),
  span('font-weight:400;font-style:italic;', 'route notes'),
  span('font-weight:400;', ' at '),
  `<a href="https://example.com/route" style="text-decoration:none;">${span('font-weight:400;text-decoration:underline;', 'the route page')}</a>`,
  span('font-weight:400;', '.'),
  '</p><ul style="margin-top:0;margin-bottom:0;padding-inline-start:48px;">',
  `<li dir="ltr" style="list-style-type:disc;" aria-level="1"><p dir="ltr" role="presentation">${span('font-weight:400;', 'Water')}</p></li>`,
  `<li dir="ltr" style="list-style-type:disc;" aria-level="1"><p dir="ltr" role="presentation">${span('font-weight:400;', 'Map')}</p></li>`,
  '</ul></b><br class="Apple-interchange-newline">',
].join('');

const PAGE = '<html><body><!--StartFragment--><h3>Prices</h3><table><thead><tr><th>Item</th><th>Cost</th></tr></thead><tbody><tr><td>Tent</td><td>120</td></tr></tbody></table><!--EndFragment--></body></html>';

/** Every node under `value` of type `type`, inline nodes too. */
function all(value, type, out = []) {
  if (Array.isArray(value)) value.forEach((v) => all(v, type, out));
  else if (value && typeof value === 'object') {
    if (value.type === type) out.push(value);
    Object.values(value).forEach((v) => all(v, type, out));
  }
  return out;
}
const words = (value) => all(value, 'text').map((t) => t.value).join('');

test('a Google Docs copy gives an h2, a list, bold, italic and a link, each top block with a fresh id', () => {
  const { blocks, notices } = blocksFromClipboard(DOCS);
  assert.deepEqual(blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(notices, []);
  const [heading, paragraph, list] = blocks;
  assert.equal(heading.level, 2);
  assert.equal(words(heading.content), 'Trip plan');
  assert.deepEqual(all(blocks, 'strong').map(words), ['tent'], "only the 700 weight is bold, not the wrapper's normal one");
  assert.deepEqual(all(blocks, 'em').map(words), ['route notes']);
  const [link] = all(paragraph, 'link');
  assert.equal(link.href, 'https://example.com/route');
  assert.equal(words(link), 'the route page');
  assert.equal(words(paragraph.content), 'Pack the tent and read the route notes at the route page.');
  assert.equal(list.ordered, false);
  assert.deepEqual(list.items.map(words), ['Water', 'Map']);
  assert.deepEqual(blocks.map((b) => b.id), ['pasted-1', 'pasted-2', 'pasted-3']);
  const taken = new Set(['pasted-1', 'pasted-3']);
  assert.deepEqual(blocksFromClipboard(DOCS, taken).blocks.map((b) => b.id), ['pasted-2', 'pasted-4', 'pasted-5'], 'ids already in the doc are skipped');
});

test('style marks: weight, slant and line-through become tags; a tag that says no mark is dropped, its words kept', () => {
  assert.equal(marksByStyle('<span style="font-weight:bold">a</span><span style="font-weight:600;font-style:italic">b</span>'), '<strong>a</strong><strong><em>b</em></strong>');
  assert.equal(marksByStyle('<b>a</b><i style="font-style:normal">b</i><span style="text-decoration:line-through">c</span>'), '<strong>a</strong>b<s>c</s>');
  assert.equal(marksByStyle('<b style="font-weight:normal" id="docs-internal-guid-x"><p>a</p></b>'), '<p>a</p>');
  assert.equal(marksByStyle('<span>a</span></span><p class="x">b</p>'), 'a</span><p class="x">b</p>', 'a stray close and other tags stay as written');
});

test('a web page with a table gives a table block', () => {
  const { blocks } = blocksFromClipboard(PAGE);
  assert.deepEqual(blocks.map((b) => b.type), ['heading', 'table']);
  const table = blocks[1];
  assert.ok(table.head, 'the <thead> row is its head');
  assert.equal(words(table.rows), 'Tent120');
});

test('a text-only clipboard falls through to the plain paste, as does Shift+paste', () => {
  const doc = JSON.stringify({ blocks: [{ type: 'paragraph', text: 'a' }] }, null, 2);
  assert.equal(pastedHtml('', doc, 5), null);
  assert.equal(pastedHtml(undefined, doc, 5), null);
  assert.equal(pastedHtml('just words, no tags', doc, 5), null);
  assert.equal(pastedHtml('<meta charset="utf-8"><span> </span>', doc, 5), null, 'HTML that makes no block pastes its text');
  assert.equal(pastedHtml(DOCS, '{"blocks": [', 5), null, 'JSON that does not parse takes the text');
  assert.equal(plainPasteKey({ key: 'V', shiftKey: true, ctrlKey: true }), true);
  assert.equal(plainPasteKey({ key: 'v', shiftKey: true, metaKey: true }), true);
  assert.equal(plainPasteKey({ key: 'v', ctrlKey: true }), false);
  assert.equal(plainPasteKey({ key: 'V', shiftKey: true }), false);
});

test('JSON copied from a code editor, or a paste inside a JSON string, pastes as text; a Docs copy between blocks still gives blocks', () => {
  const copied = '{"blocks": []}';
  const editorHtml = `<meta charset="utf-8"><div style="color:#d4d4d4;font-family:Menlo;white-space:pre;"><div><span>${copied}</span></div></div>`;
  assert.equal(pastedHtml(editorHtml, '', 0, undefined, copied), null, 'an empty editor takes the JSON as text, not as a doc of its words');
  assert.equal(pastedHtml(editorHtml, '', 0, undefined, `  ${copied}\n`), null);
  assert.equal(pastedHtml(editorHtml, '', 0, undefined, '[{"type": "paragraph"}]'), null, 'a list of blocks is JSON too');
  assert.equal(pastedHtml(editorHtml, '', 0, undefined, '{\n  "type": "paragraph",'), null, 'a piece of an object is JSON too');
  const text = `${JSON.stringify({ blocks: [{ type: 'paragraph', id: 'p', text: 'Pack the "tent" now' }] }, null, 2)}\n`;
  assert.equal(pastedHtml(editorHtml, text, text.indexOf('Pack'), undefined, copied), null);
  const word = '<meta charset="utf-8"><span style="color:#222;">tent</span>';
  assert.equal(pastedHtml(word, text, text.indexOf('Pack') + 4, undefined, 'tent'), null, 'a word from a web page goes in at the caret inside a string');
  assert.equal(pastedHtml(word, text, text.indexOf('now'), undefined, 'tent'), null, 'after an escaped quote the caret is still inside the string');
  assert.equal(pastedHtml(word, text, text.indexOf('"type"') + 2, undefined, 'tent'), null, 'inside a key too');
  assert.deepEqual(pastedHtml(DOCS, '', 0, undefined, 'Trip plan\nPack the tent'), { newDoc: true }, 'a Docs copy still makes a new doc');
  const between = pastedHtml(DOCS, text, text.indexOf('}\n  ]'), undefined, 'Trip plan\nPack the tent');
  assert.equal(between.at, '/blocks/1', 'a Docs copy with the caret between blocks still adds its blocks');
  assert.equal(pastedHtml(PAGE, text, text.lastIndexOf(']'), undefined, '[1] Prices').at, '/blocks/1', 'words that open with [ but are not JSON still give blocks');
});

test('in the editor the blocks go after the top block the caret is in, with ids the doc does not hold', () => {
  const doc = { blocks: [{ type: 'heading', id: 'pasted-1', level: 1, text: 'Top' }, { type: 'paragraph', id: 'p', text: 'Second' }] };
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  const pasted = pastedHtml(DOCS, text, text.indexOf('"Top"'));
  assert.equal(pasted.at, '/blocks/1');
  assert.equal(pasted.status, 'Pasted 3 blocks from the clipboard at /blocks/1. Shift+paste pastes plain text.');
  assert.ok(pasted.text.endsWith('}\n'), 'laid out as the text was');
  const after = JSON.parse(pasted.text);
  assert.deepEqual(after.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'list', 'paragraph']);
  assert.deepEqual(after.blocks.map((b) => b.id), ['pasted-1', 'pasted-2', 'pasted-3', 'pasted-4', 'p']);
  assert.equal(new Set(after.blocks.map((b) => b.id)).size, 5);
  assert.equal(JSON.parse(pastedHtml(PAGE, text, 0).text).blocks[0].type, 'heading', 'a caret before every block puts them first');
  assert.equal(JSON.parse(pastedHtml(PAGE, text, null).text).blocks.at(-1).type, 'table', 'no caret: at the end');
  const tight = pastedHtml(PAGE, JSON.stringify(doc), null, 100);
  assert.match(tight.error, /too big for the editor/);
});

test('an empty editor or the Markdown box starts a new doc through the html way, its notices said as the Markdown way says them', () => {
  assert.deepEqual(pastedHtml(DOCS, '  \n', 0), { newDoc: true });
  const made = enter('html', DOCS, '');
  assert.equal(made.entered, true);
  assert.equal(made.status, 'Made a doc of 3 blocks from the pasted page.');
  const doc = JSON.parse(made.text);
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(doc.blocks.map((b) => b.id), ['pasted-1', 'pasted-2', 'pasted-3']);
  const spread = enter('html', '<table><tr><td colspan="2">wide</td></tr><tr><td>a</td><td>b</td></tr></table>', '');
  assert.match(spread.status, /^Made a doc of 1 block from the pasted page\. 1 notice, the first \S+ at line 1\.$/);
});
