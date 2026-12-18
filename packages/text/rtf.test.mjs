// toRtf writes a doc as Rich Text Format: a header of fonts, colours and styles (heading 1 to 6 with
// outline levels), {\info}, then each block. Every character of the doc's text is escaped, so no
// text opens a control word or a group: each output below is read token by token, its groups
// balanced, and read back by the RTF import (fromRtf) with its words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rtfText } from '../../scripts/lib/writers.mjs';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromRtf, toPlainText, toRtf } from './index.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks && { marks }) });
const p = (...content) => ({ type: 'paragraph', content });

// The doc the Would-test names: two heading levels, marks, a link, a nested list, a table with a head row, code, a callout and a footnote.
const GUIDE = {
  title: 'Field guide',
  meta: { author: 'Ada Byron', date: '2026-12-04' },
  blocks: [
    { type: 'heading', level: 1, content: [t('Getting started')] },
    p(t('Some '), t('bold', ['strong']), t(', '), t('slanted', ['em']), t(', '), t('gone', ['strike']), t(', '), t('under', ['underline']), t(' and '), t('run()', ['code']), t(' with '), t('the site', [{ type: 'link', href: 'https://example.com/a?b=1' }]), t(' to read[1].')),
    { type: 'heading', level: 2, content: [t('Packing')] },
    { type: 'list', items: [{ content: [t('Tent')], children: [{ type: 'list', ordered: true, start: 4, items: [[t('Poles')], [t('Pegs')]] }] }, [t('Stove')]] },
    { type: 'list', task: true, items: [{ content: [t('Water')], checked: true }, { content: [t('Map')] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'mkdir camp\ncd camp' },
    { type: 'callout', tone: 'warning', title: 'Back up first', content: [t('Copy the folder')], slots: { body: [p(t('Then pack'))] } },
    { type: 'footnote', notes: [{ text: 'Read it twice.' }] },
  ],
};

/** The RTF's tokens checked: ASCII only, every backslash a control word, symbol, \' byte or \uN?, every group closed. */
function wellFormed(rtf) {
  assert.match(rtf, /^[\x0a\x20-\x7e]*$/, 'ASCII only');
  let depth = 0;
  for (const [tok] of rtf.matchAll(/\\[a-z]+(?:-?\d+)? ?|\\'[0-9a-f]{2}|\\[\\{}*~_-]|\\|[{}]/g)) {
    assert.notEqual(tok, '\\', 'a backslash opens no control word');
    if (tok === '{') depth++;
    if (tok === '}') depth--;
    assert.ok(depth >= 0, 'a group closes before it opens');
  }
  assert.equal(depth, 0, 'every group closes');
  return rtf;
}

test('a doc writes the header, styles with outline levels, marks, a link field, nested list, table, code, callout and footnote', () => {
  const rtf = wellFormed(toRtf(GUIDE));
  assert.ok(rtf.startsWith('{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1\n{\\fonttbl{\\f0\\froman'), rtf.slice(0, 80));
  assert.match(rtf, /\{\\f1\\fswiss\\fcharset0 Arial;\}\{\\f2\\fmodern\\fcharset0 Courier New;\}/);
  for (const n of [1, 2, 3, 4, 5, 6]) assert.match(rtf, new RegExp(`\\{\\\\s${n}\\\\outlinelevel${n - 1}\\\\[^}]* heading ${n};\\}`));
  assert.match(rtf, /\{\\s7\\[^}]* Quote;\}\{\\s8\\[^}]* Code;\}/);
  assert.ok(rtf.includes('{\\info{\\title Field guide}{\\author Ada Byron}{\\creatim\\yr2026\\mo12\\dy4}}'));
  assert.ok(rtf.includes('\\pard\\plain\\s1\\outlinelevel0\\keepn\\sb240\\sa120\\f1\\fs32 Getting started\\par'));
  assert.ok(rtf.includes('\\pard\\plain\\s2\\outlinelevel1\\keepn\\sb240\\sa120\\f1\\fs28 Packing\\par'));
  for (const mark of ['{\\b bold}', '{\\i slanted}', '{\\strike gone}', '{\\ul under}', '{\\f2 run()}']) assert.ok(rtf.includes(mark), mark);
  assert.ok(rtf.includes('{\\field{\\*\\fldinst HYPERLINK "https://example.com/a?b=1"}{\\fldrslt {\\ul\\cf1 the site}}}'));
  assert.ok(rtf.includes('to read{\\super\\chftn}{\\footnote\\plain\\f0\\fs20 {\\super\\chftn} Read it twice.}.\\par'));
  // Bullets, numbers from the list's start and boxes as \pntext, a nested list indented a step further.
  assert.ok(rtf.includes('\\fi-360\\li360\\f0\\fs24 {\\pntext \\u8226?\\tab}Tent\\par'));
  assert.ok(rtf.includes('\\fi-360\\li720\\f0\\fs24 {\\pntext 5.\\tab}Pegs\\par'));
  assert.ok(rtf.includes('{\\pntext \\u9746?\\tab}Water') && rtf.includes('{\\pntext \\u9744?\\tab}Map'));
  assert.ok(rtf.includes('\\trowd\\trgaph108\\trhdr\\cellx4680\\cellx9360\n\\pard\\intbl\\plain\\f0\\fs24 {\\b Item}\\cell{\\b Weight}\\cell\\row'));
  assert.ok(rtf.includes('\\trowd\\trgaph108\\cellx4680\\cellx9360\n\\pard\\intbl\\plain\\f0\\fs24 {Tent}\\cell{2 kg}\\cell\\row'));
  assert.ok(rtf.includes('\\pard\\plain\\s8\\sa120\\f2\\fs20 mkdir camp\\line cd camp\\par'));
  assert.ok(rtf.includes('\\box\\brdrs\\brdrw10\\brsp100\\f0\\fs24 {\\b Warning \\u8212? Back up first}\\line Copy the folder\\par'));
  // Every note was placed at its marker: the footnote block writes nothing more.
  assert.equal(rtf.split('Read it twice.').length, 2);
  assert.ok(rtf.endsWith('\\par\n}\n'));
});

test('the RTF import reads it back with its words, headings by level, the link, the table and the title', () => {
  const { doc, notices } = fromRtf(toRtf(GUIDE));
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Field guide');
  assert.equal(doc.meta.author, 'Ada Byron');
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map((b) => [b.level, toPlainText([b]).trim()]), [[1, 'Getting started'], [2, 'Packing']]);
  const text = toPlainText(doc.blocks);
  for (const words of ['Some bold, slanted, gone, under and run() with the site', 'Read it twice.', 'Poles', 'Stove', 'mkdir camp\ncd camp', 'Copy the folder', 'Then pack']) assert.ok(text.includes(words), words);
  assert.ok(JSON.stringify(doc.blocks).includes('"href":"https://example.com/a?b=1"'));
  const table = doc.blocks.find((b) => b.type === 'table');
  assert.equal(toPlainText([{ type: 'paragraph', content: table.head[1] }]).trim(), 'Weight');
  assert.equal(table.rows.length, 2);
});

test('text holding { } \\ and an emoji is escaped as \\{ \\} \\\\ and a \\u pair, a letter past ASCII as \\uN?', () => {
  const rtf = wellFormed(toRtf([p(t('Set {a} to C:\\temp \\par now 😀 café'))]));
  assert.ok(rtf.includes('Set \\{a\\} to C:\\\\temp \\\\par now \\u-10179?\\u-8704? caf\\u233?\\par'), rtf);
  assert.equal(rtfText(rtf).trim(), 'Set {a} to C:\\temp \\par now 😀 café');
  assert.equal(toPlainText(fromRtf(rtf).doc.blocks).trim(), 'Set {a} to C:\\temp \\par now 😀 café');
});

test('only a safe address is a field, and a " in it is refused: the words stay', () => {
  const link = (href) => p(t('words', [{ type: 'link', href }]));
  const rtf = wellFormed(toRtf([link('javascript:alert(1)'), link('https://example.com/a"b'), link('#top'), link('./next.rtf')]));
  assert.equal(rtf.split('\\field').length, 2, 'one field, to ./next.rtf');
  assert.ok(rtf.includes('HYPERLINK "./next.rtf"'));
  assert.ok(!rtf.includes('javascript') && !rtf.includes('a"b'));
  assert.equal(rtf.split('words').length, 5);
});

test('the same doc gives the same bytes twice, with no clock in it', () => {
  assert.equal(toRtf(GUIDE), toRtf(structuredClone(GUIDE)));
  assert.doesNotMatch(toRtf({ blocks: [p(t('x'))] }), /\\(?:creatim|revtim|yr)/);
});

test('a hostile doc of braces, backslashes, control words and wide text is escaped whole in under a second', () => {
  const hostile = '}{\\rtf1 \\par {\\field{\\*\\fldinst HYPERLINK "javascript:x"}} \\u-1? \u0000\u0007 😀é\n';
  const doc = {
    title: hostile,
    meta: { author: hostile },
    blocks: [
      ...Array.from({ length: 300 }, () => p(t(hostile.repeat(20), ['strong', 'code']))),
      { type: 'table', head: [[t(hostile)]], rows: Array.from({ length: 200 }, () => [[t(hostile)]]) },
      { type: 'code', value: hostile.repeat(500) },
      { type: 'list', items: Array.from({ length: 300 }, () => [t(hostile, [{ type: 'link', href: `https://x.test/${hostile.replaceAll('"', '')}` }])]) },
    ],
  };
  const rtf = underBudget(1000, () => toRtf(doc));
  wellFormed(rtf);
  // Read token by token, an escaped backslash a token of its own: the header's \rtf1 is the one, each link a field, and none points at javascript:.
  const words = [...rtf.matchAll(/\\\\|\\[a-z]+-?\d*/g)].map((m) => m[0]);
  assert.deepEqual([words.filter((w) => w === '\\rtf1').length, words.filter((w) => w === '\\fldinst').length], [1, 300], 'no text became a control word');
  assert.ok([...rtf.matchAll(/\{\\\*\\fldinst HYPERLINK "([^"]*)"\}/g)].every((m) => m[1].startsWith('https://x.test/')), 'each field the link\'s own address');
  assert.ok(rtfText(rtf).includes('}{\\rtf1 \\par {\\field'), 'the words are there as text');
});

test('a title, author, alt, caption, cite, step, note or code holding 100,000 spaces or line ends is written in linear time', () => {
  // Each run of white space is matched once: a one-line field read a run of spaces again from each of its characters,
  // and code its line ends again from each one, which took seconds here.
  const n = 100_000;
  const spaces = ' '.repeat(n);
  const doc = {
    title: `T${spaces}itle`,
    meta: { author: `A${spaces}da` },
    blocks: [
      { type: 'figure', caption: `ca${spaces}p`, child: { type: 'image', src: 'https://x.test/a.png', alt: `a${spaces}lt` } },
      { type: 'quote', content: [t('q')], cite: `c${spaces}ite` },
      { type: 'steps', steps: [{ title: `st${spaces}ep`, blocks: [p(t('s'))] }] },
      p(t('see[1]')),
      { type: 'code', code: `co${'\n'.repeat(n)}de${'\n'.repeat(n)}` },
      { type: 'footnote', notes: [{ text: `no${spaces}te` }] },
    ],
  };
  const rtf = underBudget(150, () => toRtf(doc));
  wellFormed(rtf);
  // A run of spaces with no line end is kept as written, a run holding one is one space, and the code keeps its inner line ends.
  for (const words of [`T${spaces}itle`, `A${spaces}da`, `a${spaces}lt`, `ca${spaces}p`, `c${spaces}ite`, `st${spaces}ep`, `no${spaces}te`]) assert.ok(rtf.includes(words), words.replace(/ +/, ' … '));
  assert.ok(rtf.includes(`co${'\\line '.repeat(n)}de\\par`));
  assert.equal(toRtf({ title: ` a \n\t b  \n `, blocks: [] }).match(/\{\\title ([^}]*)\}/)[1], 'a b');
});
