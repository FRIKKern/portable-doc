// toDokuWiki: a mark's words whose last character is the closer's own, with spaces after it in the doc
// (bold "a* ", italic "a/ ", underline "a_ "), end in that character wrapped in %% %% once the spaces are moved
// outside the mark, so ** // __ is read where this writer closes the mark, not one character early.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDokuWiki } from './dokuwiki-import.js';
import { toDokuWiki } from './dokuwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const write = (...content) => toDokuWiki({ blocks: [p(...content)] });
const read = (s) => fromDokuWiki(s).doc.blocks[0].content;
const text = (value) => ({ type: 'text', value });
const mark = (type) => (...children) => ({ type, children: children.map((c) => (typeof c === 'string' ? text(c) : c)) });
const strong = mark('strong');
const em = mark('em');
const u = mark('underline');

test('underline words ending in _ then a space end in %%_%%, and read back underlined and whole', () => {
  const out = write(t('see '), t('h_ ', ['underline']), t('x'));
  assert.equal(out, 'see __h%%_%%__ x\n');
  assert.deepEqual(read(out), [text('see '), u('h_'), text(' x')]);
});

test('bold words ending in * then a space end in %%*%%, and read back bold and whole', () => {
  const out = write(t('a* ', ['bold']), t('x'));
  assert.equal(out, '**a%%*%%** x\n');
  assert.deepEqual(read(out), [strong('a*'), text(' x')]);
});

test('italic words ending in / then a space end in %%/%%, and read back italic and whole', () => {
  const out = write(t('a/ ', ['italic']), t('x'));
  assert.equal(out, '//a%%/%%// x\n');
  assert.deepEqual(read(out), [em('a/'), text(' x')]);
});

test('a lone closer character then a space, and one after an astral character, read back marked', () => {
  const lone = write(t('q '), t('_ ', ['underline']), t('x'));
  assert.equal(lone, 'q __%%_%%__ x\n');
  assert.deepEqual(read(lone), [text('q '), u('_'), text(' x')]);
  const astral = write(t('😀* ', ['bold']), t('x'));
  assert.equal(astral, '**😀%%*%%** x\n');
  assert.deepEqual(read(astral), [strong('😀*'), text(' x')]);
});

test('a mark node holding words that end in its closer character, then a space, reads back whole', () => {
  const out = toDokuWiki({ blocks: [p(strong('a* '), text('c')), p(u('b_ '), text('d'))] });
  assert.equal(out, '**a%%*%%** c\n\n__b%%_%%__ d\n');
  const blocks = fromDokuWiki(out).doc.blocks;
  assert.deepEqual(blocks[0].content, [strong('a*'), text(' c')]);
  assert.deepEqual(blocks[1].content, [u('b_'), text(' d')]);
});

test('words ending in another mark\'s character, or an escaped run, or an address, are left as they were', () => {
  // Bold italic: the bold's ** comes first, so the / meets no // and stays bare.
  const nested = write(t('a/ ', ['italic', 'bold']), t('x'));
  assert.equal(nested, '//**a/**// x\n');
  assert.deepEqual(read(nested), [em(strong('a/')), text(' x')]);
  // A doc run of __ is wrapped whole already; its last _ is not wrapped twice.
  const run = write(t('a__ ', ['underline']), t('x'));
  assert.equal(run, '__a%%__%%__ x\n');
  assert.deepEqual(read(run), [u('a__'), text(' x')]);
  // An address ending the words keeps its last character: import gives back the closer at its very end.
  const addr = write(t('see https://a.b/c_ ', ['underline']), t('x'));
  assert.equal(addr, '__see https://a.b/c___ x\n');
  assert.equal(read(addr)[0].children[1].href, 'https://a.b/c_');
  // Words with no mark, and words with no space after them, are written as before.
  assert.equal(write(t('a* '), t('b')), 'a* b\n');
  assert.equal(write(t('h_', ['underline']), t('x')), '__h%%_%%__x\n');
});

test('a mark whose words end in a closer character after a long run of spaces is written in linear time', () => {
  const out = underBudget(250, () => write(t(`a_${' '.repeat(200_000)}`, ['underline']), t('b')));
  assert.ok(out.startsWith('__a%%_%%__ '));
  assert.ok(out.endsWith(' b\n'));
});

test('a long run of underlined words that each end in _ then a space is written in linear time', () => {
  const content = [];
  for (let i = 0; i < 20_000; i++) content.push(t('a_ ', ['underline']), t('b '));
  const out = underBudget(500, () => write(...content));
  assert.equal(out.match(/__a%%_%%__ b/g).length, 20_000);
});
