// toCreole: a mark's words whose last character is the closer's own, with spaces after it in the doc
// (italic "a/ ", bold "a* ", underline "a_ "), end in that character's ~ escape once the spaces are moved
// outside the mark, so // ** __ is read where this writer closes the mark, not one character early.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromCreole } from './creole-import.js';
import { toCreole } from './creole.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const write = (...content) => toCreole({ blocks: [p(...content)] });
const read = (s) => fromCreole(s).doc.blocks[0].content;
const strong = (value) => ({ type: 'strong', children: [{ type: 'text', value }] });
const em = (value) => ({ type: 'em', children: [{ type: 'text', value }] });
const u = (value) => ({ type: 'underline', children: [{ type: 'text', value }] });
const text = (value) => ({ type: 'text', value });

test('italic words ending in / then a space end in ~/, and read back italic and whole', () => {
  const out = write(t('see '), t('a/ ', ['italic']), t('b'));
  assert.equal(out, 'see //a~/// b\n');
  assert.deepEqual(read(out), [text('see '), em('a/'), text(' b')]);
});

test('bold words ending in * then a space end in ~*, and read back bold and whole', () => {
  const out = write(t('x'), t('"* ', ['bold']), t('=<'));
  assert.equal(out, 'x**"~*** =<\n');
  assert.deepEqual(read(out), [text('x'), strong('"*'), text(' =<')]);
});

test('underline words ending in _ then a space end in ~_, and read back underlined and whole', () => {
  const out = write(t('%|_ ', ['underline']), t('z'));
  assert.equal(out, '__%~|~___ z\n');
  assert.deepEqual(read(out), [u('%|_'), text(' z')]);
});

test('italic words ending in :/ then a space keep the : as written and escape the /', () => {
  const out = write(t('a:/ ', ['italic']), t('b'));
  assert.equal(out, '//a:~/// b\n');
  assert.deepEqual(read(out), [em('a:/'), text(' b')]);
});

test('a mark node holding words that end in its closer character, then a space, reads back whole', () => {
  const out = toCreole({ blocks: [p({ type: 'strong', children: [t('a* ')] }, t('c')), p({ type: 'em', children: [t('b/ ')] }, t('d'))] });
  assert.equal(out, '**a~*** c\n\n//b~/// d\n');
  const blocks = fromCreole(out).doc.blocks;
  assert.deepEqual(blocks[0].content[0], strong('a*'));
  assert.deepEqual(blocks[1].content[0], em('b/'));
});

test('bold italic words ending in / then a space read back bold italic and whole', () => {
  const out = write(t('x'), t('+/ ', ['bold', 'italic']), t('y'));
  const back = read(out);
  assert.deepEqual(back[0], text('x'));
  assert.equal(back[1].type, 'strong');
  assert.deepEqual(back[1].children, [em('+/')]);
  assert.deepEqual(back.at(-1), text(' y'));
});

test('words already ending in an escaped closer character, or a mark the writer put inside, are left alone', () => {
  // esc already escapes a / that ends the leaf; no second ~ is added.
  assert.equal(write(t('a/', ['italic'])), '//a~///\n');
  // A doc ~ is written ~~, so the / after it is not escaped by it and gets its own ~.
  assert.equal(write(t('a~/ ', ['italic']), t('b')), '//a~~~/// b\n');
  assert.deepEqual(read('//a~~~/// b\n'), [em('a~/'), text(' b')]);
  // Italic inside bold ends in the writer's own //, which bold leaves as it is.
  assert.equal(write(t('a', ['bold', 'italic'])), '**//a//**\n');
  // A doc run of // is escaped whole, and its last / is not escaped twice.
  assert.equal(write(t('a// ', ['italic']), t('b')), '//a~/~/// b\n');
  assert.deepEqual(read('//a~/~/// b\n'), [em('a//'), text(' b')]);
});

test('a mark whose words end in a closer character after a long run of ~ is written in linear time', () => {
  const run = '~'.repeat(200_000);
  const out = underBudget(250, () => write(t(`${run}/ `, ['italic']), t('b')));
  assert.equal(out, `//${'~~'.repeat(200_000)}~/// b\n`);
});

test('a long run of italic words that each end in / then a space is written in linear time', () => {
  const content = [];
  for (let i = 0; i < 20_000; i++) content.push(t('a/ ', ['italic']), t('b '));
  const out = underBudget(500, () => write(...content));
  assert.equal(out.match(/\/\/a~\/\/\/ b/g).length, 20_000);
});
