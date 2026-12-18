import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readNotebook } from './notebook-read.js';

const notebook = (cells) => JSON.stringify({ nbformat: 4, cells });
const png = (b64) => ({ 'image/png': b64 });

test('closing line ends are cut from raw, code, stream, error and text output, and nothing else is', () => {
  const ends = (s) => [
    { cell_type: 'raw', source: s },
    { cell_type: 'code', source: s, outputs: [{ output_type: 'stream', name: 'stdout', text: s }, { output_type: 'execute_result', data: { 'text/plain': s } }] },
  ];
  const blocks = (s) => readNotebook(notebook(ends(s))).doc.blocks;
  const shell = (value) => ({ type: 'terminal', children: [{ type: 'code', lang: 'text', value }] });
  assert.deepEqual(blocks('a\n\n\n'), [{ type: 'code', value: 'a' }, { type: 'code', value: 'a' }, shell('a'), shell('a')]);
  // Only \n goes: a \r, a U+2028 or U+2029 before the last \n stays, as does an astral or lone surrogate character.
  for (const s of ['a\r\n', 'a \n\n', 'b ', '😀\n', '\ud800\n\n', '\n\r']) {
    const kept = s.replace(/\n+$/, '');
    assert.deepEqual(blocks(s), [{ type: 'code', value: kept }, { type: 'code', value: kept }, shell(kept), shell(kept)]);
  }
  // A cell of nothing but line ends gives no block.
  assert.deepEqual(blocks('\n\n\n'), []);
  assert.deepEqual(blocks(''), []);
  // Line ends with text after them are kept whole.
  const run = `${'\n'.repeat(5000)}x`;
  assert.deepEqual(blocks(run), [{ type: 'code', value: run }, { type: 'code', value: run }, shell(run), shell(run)]);
  const error = readNotebook(notebook([{ cell_type: 'code', source: 'x', outputs: [{ output_type: 'error', ename: 'E', evalue: 'v', traceback: ['t\n\n', '\n'] }] }])).doc.blocks;
  assert.deepEqual(error, [{ type: 'code', value: 'x' }, { type: 'terminal', title: 'E', children: [{ type: 'code', lang: 'text', value: 't\nE: v' }] }]);
});

test('an attachment named many times, or under names like __proto__, is read and written once', () => {
  const cell = {
    cell_type: 'markdown',
    source: '![a](attachment:p.png)\n\n![b](<attachment:p.png>)\n\n![c](attachment:__proto__)\n\n![d](attachment:constructor)',
    attachments: JSON.parse('{"p.png":{"image/png":"QU\\nFB"},"__proto__":{"image/png":["QQ","=="]}}'),
  };
  const out = readNotebook(notebook([cell, { cell_type: 'code', source: '', outputs: [{ output_type: 'display_data', data: png('QQ==') }] }]), { images: 'r' });
  assert.deepEqual(out.doc.blocks, [
    { type: 'image', src: './r-cell-1-p.png', alt: 'a' },
    { type: 'image', src: './r-cell-1-p.png', alt: 'b' },
    { type: 'image', src: './r-cell-1-__proto__', alt: 'c' },
    { type: 'paragraph', content: [{ type: 'text', value: 'd' }] },
    { type: 'image', src: 'r-cell-2.png', alt: 'Output of cell 2' },
  ]);
  assert.deepEqual(out.images, [
    { name: 'r-cell-1-p.png', base64: 'QUFB' },
    { name: 'r-cell-1-__proto__', base64: 'QQ==' },
    { name: 'r-cell-2.png', base64: 'QQ==' },
  ]);
  // On stdout each use gets the data:image URL, and each one over the cap its own notice.
  const inline = readNotebook(notebook([cell]), { inline: 3 });
  assert.deepEqual(inline.doc.blocks.slice(0, 3), [
    { type: 'image', src: 'data:image/png;base64,QUFB', alt: 'a' },
    { type: 'image', src: 'data:image/png;base64,QUFB', alt: 'b' },
    { type: 'image', src: 'data:image/png;base64,QQ==', alt: 'c' },
  ]);
  const small = readNotebook(notebook([cell]), { inline: 1 });
  assert.deepEqual(small.notices.map((n) => [n.code, n.bytes, n.max]), [['notebook_image_too_big', 3, 1], ['notebook_image_too_big', 3, 1]]);
  // A $ in an attachment name is written as given, not read as a replacement pattern.
  const dollar = readNotebook(notebook([{ cell_type: 'markdown', source: "![x](attachment:$&$'.png)", attachments: { "$&$'.png": png('QQ==') } }]), { images: 'r' });
  assert.deepEqual(dollar.images, [{ name: 'r-cell-1--.png', base64: 'QQ==' }]);
  assert.deepEqual(dollar.doc.blocks, [{ type: 'image', src: './r-cell-1--.png', alt: 'x' }]);
});

test('a long run of line ends with text after it is read in linear time in each place the end is cut', () => {
  const run = `${'\n'.repeat(80_000)}x`;
  const places = [
    { cell_type: 'raw', source: run },
    { cell_type: 'code', source: run },
    { cell_type: 'code', source: '', outputs: [{ output_type: 'stream', name: 'stdout', text: run }] },
    { cell_type: 'code', source: '', outputs: [{ output_type: 'error', ename: 'E', evalue: 'v', traceback: [run] }] },
    { cell_type: 'code', source: '', outputs: [{ output_type: 'execute_result', data: { 'text/plain': run } }] },
  ];
  for (const cell of places) {
    const text = notebook([cell]);
    const out = underBudget(250, () => readNotebook(text));
    assert.equal(out.doc.blocks.length, 1);
  }
});

test('many attachments beside many output images are written in linear time', () => {
  const outputs = Array.from({ length: 80_000 }, () => ({ output_type: 'display_data', data: png('QQ==') }));
  const attachments = {};
  let source = '';
  for (let i = 0; i < 6000; i++) {
    attachments[`p${i}.png`] = png('QQ==');
    source += `![i](attachment:p${i}.png)\n\n`;
  }
  const text = notebook([{ cell_type: 'code', source: '', outputs }, { cell_type: 'markdown', source, attachments }]);
  const out = underBudget(250, () => readNotebook(text, { images: 'r' }));
  assert.equal(out.images.length, 86_000);
  assert.deepEqual(out.images.at(-1), { name: 'r-cell-2-p5999.png', base64: 'QQ==' });
});

test('one big attachment named many times is read once, in linear time', () => {
  const line = `${'QUFB'.repeat(19)}\n`;
  const text = notebook([{ cell_type: 'markdown', source: '![i](attachment:b.png)\n\n'.repeat(8000), attachments: { 'b.png': png(line.repeat(8000)) } }]);
  const out = underBudget(250, () => readNotebook(text, { images: 'r' }));
  assert.equal(out.doc.blocks.length, 8000);
  assert.deepEqual(out.images, [{ name: 'r-cell-1-b.png', base64: line.trim().repeat(8000) }]);
});

test('an error whose traceback is close to its "name: value" line is read in linear time, the line added only when missing', () => {
  const error = (ename, evalue, traceback) => readNotebook(notebook([{ cell_type: 'code', source: '', outputs: [{ output_type: 'error', ename, evalue, traceback }] }])).doc.blocks;
  const shell = (title, value) => [{ type: 'terminal', title, children: [{ type: 'code', lang: 'text', value }] }];
  assert.deepEqual(error('E', 'v', ['x', 'E: v']), shell('E', 'x\nE: v'));
  assert.deepEqual(error('aa', 'a', ['aaa: aa: aaa']), shell('aa', 'aaa: aa: aaa'));
  assert.deepEqual(error('aa', 'aa', ['aaa: a']), shell('aa', 'aaa: a\naa: aa'));
  assert.deepEqual(error('😀', '\ud800', ['😀: \ud800']), shell('😀', '😀: \ud800'));
  assert.deepEqual(error('E', '\ude00', ['E: 😀']), shell('E', 'E: 😀\nE: \ude00'));
  const n = 80_000;
  const text = notebook([{ cell_type: 'code', source: '', outputs: [{ output_type: 'error', ename: 'a'.repeat(n), evalue: 'a'.repeat(n), traceback: ['a'.repeat(4 * n)] }] }]);
  const out = underBudget(250, () => readNotebook(text));
  assert.deepEqual(out.doc.blocks, shell('a'.repeat(n), `${'a'.repeat(4 * n)}\n${'a'.repeat(n)}: ${'a'.repeat(n)}`));
});
