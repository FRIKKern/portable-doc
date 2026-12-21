// toZim: a web address a run's words end in, right before a bold, italic, strike, highlight, sup or sub,
// goes in [[ ]], as Zim and fromZim read every address character on, so the mark's ** // ~~ __ ^{ _{
// would be the address's. https://a.b then italic x reads back as the link and the italic.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toZim } from './zim.js';
import { fromZim } from './zim-import.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const write = (...content) => toZim([para(...content)], { body: true });
const read = (...content) => fromZim(write(...content)).doc.blocks[0].content;
const link = (href) => ({ type: 'link', href, children: [{ type: 'text', value: href }] });

test('an address right before a mark is written in [[ ]] and reads back as the link and the mark', () => {
  assert.equal(write(t('see https://a.b/c'), t('x', 'em')), 'see [[https://a.b/c]]//x//\n');
  assert.equal(write(t('https://a.b/c'), t('x', 'strong')), '[[https://a.b/c]]**x**\n');
  assert.equal(write(t('https://a.b/c'), t('x', 'strike')), '[[https://a.b/c]]~~x~~\n');
  assert.equal(write(t('https://a.b/c'), t('x', 'highlight')), '[[https://a.b/c]]__x__\n');
  assert.equal(write(t('ftp://a.b/c'), t('2', 'sup')), '[[ftp://a.b/c]]^{2}\n');
  assert.equal(write(t('https://a.b/c'), t('i', 'sub')), '[[https://a.b/c]]_{i}\n');
  assert.deepEqual(read(t('see https://a.b/c'), t('x', 'em')), [{ type: 'text', value: 'see ' }, link('https://a.b/c'), { type: 'em', children: [{ type: 'text', value: 'x' }] }]);
  for (const [mark, type] of [['strong', 'strong'], ['strike', 'strike']]) {
    assert.deepEqual(read(t('https://a.b/c'), t('x', mark)), [link('https://a.b/c'), { type, children: [{ type: 'text', value: 'x' }] }]);
  }
  // An address of non-BMP characters, and one in a mark of its own, before another.
  assert.deepEqual(read(t('https://a.b/😀'), t('x', 'em')), [link('https://a.b/😀'), { type: 'em', children: [{ type: 'text', value: 'x' }] }]);
  assert.deepEqual(read({ type: 'em', children: [t('https://a.b/c'), t('x', 'strong')] }), [{ type: 'em', children: [link('https://a.b/c'), { type: 'strong', children: [{ type: 'text', value: 'x' }] }] }]);
  // An address whose words are two runs.
  assert.equal(write(t('go https://a.b/'), t('c'), t('x', 'em')), 'go [[https://a.b/c]]//x//\n');
  // A [ just before the address is parted from its [[ by a zero-width space, so [[[ opens no link early.
  // That is the separator toZim already writes between a [ and any link after it ([ then a link to
  // https://a.b/c is [\u200b[[https://a.b/c]]), and fromZim keeps it in the words, as it keeps every
  // zero-width space toZim parts runs with: the [ comes back, then the link and the italic.
  assert.equal(write(t('[https://a.b/c'), t('x', 'em')), '[\u200b[[https://a.b/c]]//x//\n');
  assert.equal(write(t('['), t('https://a.b/c', { type: 'link', href: 'https://a.b/c' })), '[\u200b[[https://a.b/c]]\n');
  assert.deepEqual(read(t('[https://a.b/c'), t('x', 'em')), [{ type: 'text', value: '[\u200b' }, link('https://a.b/c'), { type: 'em', children: [{ type: 'text', value: 'x' }] }]);
  assert.deepEqual(read(t('[https://a.b/c'), t('x', 'em')).slice(1), read(t('https://a.b/c'), t('x', 'em')));
});

test('a scheme split over two runs, which glue() parts with a zero-width space, is no bare address', () => {
  // Written as before: the words, glue()'s zero-width space between the two /, then the italic.
  assert.equal(write(t('https:/'), t('/a.b'), t('x', 'em')), 'https:/\u200b/a.b//x//\n');
  assert.deepEqual(read(t('https:/'), t('/a.b'), t('x', 'em')), [{ type: 'text', value: 'https:/\u200b/a.b' }, { type: 'em', children: [{ type: 'text', value: 'x' }] }]);
});

test('words that end in no bare address are written as before', () => {
  // A space, a closer or code ends the address already; a run of plain words joins it, as one run would.
  assert.equal(write(t('https://a.b/c '), t('x', 'em')), 'https://a.b/c //x//\n');
  assert.equal(write(t('https://a.b/c', 'strong'), t('x', 'em')), '**https://a.b/c**//x//\n');
  assert.equal(write(t('https://a.b/c'), t('x', 'code')), "https://a.b/c''x''\n");
  assert.equal(write(t('https://a.b/c'), t('y')), 'https://a.b/cy\n');
  assert.equal(write(t('a.b/c'), t('x', 'em')), 'a.b/c//x//\n');
  // The address's // is the scheme's only: a//b, or an address holding ** of its own, is escaped words.
  assert.equal(write(t('x://a'), t('y', 'em')), "x:''//''a//y//\n");
  assert.equal(write(t('https://a.b/c**d'), t('y', 'em')), "https:''//''a.b/c''**''d//y//\n");
});

test('a long run of address characters before many marks writes in linear time', () => {
  const run = 'a'.repeat(200_000);
  const many = Array.from({ length: 20_000 }, (_, i) => (i % 2 ? t('x', 'em') : t('a')));
  underBudget(500, () => write(t(run), ...many));
  const out = underBudget(500, () => write(t(`https://${run}`), t('x', 'em')));
  assert.equal(out, `[[https://${run}]]//x//\n`);
  const urls = Array.from({ length: 20_000 }, (_, i) => (i % 2 ? t('x', 'em') : t(`https://a.b/${i}`)));
  assert.ok(underBudget(500, () => write(...urls)).startsWith('[[https://a.b/0]]//x//[[https://a.b/2]]//x//'));
});
