// toFountain writes a doc as a Fountain screenplay: a title page from the title and meta, # sections
// above the scene level, scene headings in capitals or forced with ., a cue over its dialogue with
// (parentheticals), action forced with ! where it would read as a cue or other syntax, a > transition,
// a = synopsis, [[notes]], marks and === page breaks. Doc text goes through one escape, so { } < > * _
// and line-start syntax in it stay text; the Fountain reader reads the script back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromFountain } from './fountain-import.js';
import { toFountain, writer } from './writers/fountain.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });

const SCRIPT = {
  title: 'The Trip',
  meta: { author: 'Sam Lee', date: '2026-12-01' },
  blocks: [
    h(1, 'Act One'),
    h(2, 'int. kitchen - day'),
    p(t('Sam packs '), t('water', ['italic']), t(', '), t('maps', ['bold']), t(' and '), t('snacks', ['underline']), t('.')),
    { type: 'quote', content: [t('SAM (V.O.)\n'), t('quietly', ['italic']), t('\nWe leave at noon.')] },
    p(t('BANG')),
    p(t('CUT TO:')),
    h(2, 'The Station'),
    { type: 'callout', tone: 'note', content: [t('They nearly miss the train.')] },
    { type: 'callout', tone: 'warning', content: [t('Check the timetable')] },
    { type: 'list', items: [[t('Tickets')], [t('Bags')]] },
    { type: 'divider' },
  ],
};

test('a doc with meta, a section, two scene headings (one forced), a cue, action like a cue, a transition, callouts and a divider writes the expected Fountain', () => {
  const out = toFountain(SCRIPT);
  assert.equal(
    out,
    [
      'Title: The Trip\nCredit: Written by\nAuthor: Sam Lee\nDraft date: 2026-12-01',
      '# Act One',
      'INT. KITCHEN - DAY',
      'Sam packs *water*, **maps** and _snacks_.',
      'SAM (V.O.)\n(quietly)\nWe leave at noon.',
      '!BANG',
      '> CUT TO:',
      '.The Station',
      '= They nearly miss the train.',
      '[[Warning: Check the timetable]]',
      '- Tickets\n- Bags',
      '===',
    ].join('\n\n') + '\n',
  );
  // Output is the same bytes run after run.
  assert.equal(toFountain(SCRIPT), out);
  // The Fountain reader reads it back: the title page, the section, both scenes, the cue and its dialogue.
  const { doc } = fromFountain(out);
  assert.equal(doc.title, 'The Trip');
  assert.equal(doc.meta.author, 'Sam Lee');
  const headings = doc.blocks.filter((b) => b.type === 'heading').map((b) => [b.level, b.content.map((n) => n.value).join('')]);
  assert.deepEqual(headings, [[1, 'Act One'], [2, 'INT. KITCHEN - DAY'], [2, 'The Station']]);
  const quote = doc.blocks.find((b) => b.type === 'quote');
  assert.equal(quote.content[0].value, 'SAM (V.O.)\n');
  assert.ok(doc.blocks.some((b) => b.type === 'paragraph' && b.content[0].value === 'BANG'), 'the forced action is action, not a cue');
});

test('a paragraph starting with . or > and text holding { } < > * _ [[ stays text', () => {
  const out = toFountain([p(t('.not a scene')), p(t('> not a transition')), p(t('# no section')), p(t('Keep {x} <b> a*b*c snake_case [[no note]] as written'))]);
  assert.equal(out, '!.not a scene\n\n!> not a transition\n\n!# no section\n\nKeep {x} <b> a\\*b\\*c snake\\_case [\u200b[no note]\u200b] as written\n');
  const { doc } = fromFountain(out);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'paragraph', 'paragraph', 'paragraph']);
  assert.equal(doc.blocks[3].content.map((n) => n.value).join(''), 'Keep {x} <b> a*b*c snake_case [\u200b[no note]\u200b] as written');
});

test('a mark holding its own sign, escaped, reads back as written', () => {
  for (const [value, mark, type] of [['a*b', 'italic', 'em'], ['*x', 'italic', 'em'], ['a_b', 'underline', 'underline'], ['x_', 'underline', 'underline'], ['x*', 'bold', 'strong'], ['a\\*b', 'italic', 'em']]) {
    const out = toFountain([p(t(value, [mark]))]);
    assert.deepEqual(fromFountain(out).doc.blocks, [{ type: 'paragraph', content: [{ type, children: [t(value)] }] }], out);
  }
});

test('the registry writes the script alone, and an empty doc writes nothing', () => {
  const [row] = writer.registry;
  assert.equal(row.write(SCRIPT.blocks).output.startsWith('# Act One\n'), true);
  assert.equal(toFountain({ blocks: [] }), '');
  assert.equal(toFountain([{ type: 'heading', level: 2, content: [] }]), '');
  assert.equal(writer.format.write(SCRIPT), toFountain(SCRIPT));
});

test('a mark leaves the white space at its words\' ends outside it, at any depth of marks', () => {
  const out = toFountain([
    p(t('x'), t(' a ', ['bold']), t('y')),
    p(t('x'), t(' \t ', ['bold', 'italic']), t('y')),
    p(t('x'), { type: 'strong', children: [t(' '), { type: 'em', children: [t(' a ')] }, t('\u2028')] }, t('y')),
    p(t('x'), t('\u00a0b\r', ['underline', 'bold']), { type: 'u', children: [] }, { type: 'em', children: [t('\ufeff')] }, t('y')),
  ]);
  assert.equal(out, 'x **a** y\n\nx \t y\n\nx  ***a*** \u2028y\n\nx\u00a0_**b**_\r\ufeffy\n');
});

test('many marks on one text, or marks nested deep around it, write in linear time', () => {
  // Each mark cut the white space off its text again: many marks, or a mark in each of many levels,
  // around words with a long run of white space at their ends took time squared.
  const pad = ' '.repeat(100_000);
  const many = Array.from({ length: 20_000 }, (_, i) => ['italic', 'bold', 'underline'][i % 3]);
  const signs = many.map((m) => ({ italic: '*', bold: '**', underline: '_' })[m]);
  const open = signs.toReversed().join('');
  const close = signs.join('');
  assert.equal(underBudget(250, () => toFountain([p(t(`${pad}x y${pad}`, many))])), `${open}x y${close}\n`);
  assert.equal(underBudget(250, () => toFountain([p(t('a'), t(`${pad}x${pad}`, many), t('b'))])), `a${pad}${open}x${close}${pad}b\n`);
  // Marks as nodes, each holding the last, around one text: the same words, once.
  const wide = ' '.repeat(4_000_000);
  let node = t(`${wide}y${wide}`);
  for (let i = 0; i < 450; i++) node = { type: ['strong', 'em', 'u'][i % 3], children: [node] };
  const levels = Array.from({ length: 450 }, (_, i) => ['**', '*', '_'][i % 3]);
  assert.equal(underBudget(250, () => toFountain([p(t('a'), node, t('b'))])), `a${wide}${levels.toReversed().join('')}y${levels.join('')}${wide}b\n`);
});

test('a scene level written as a long run of digits, before many blocks, is read once', () => {
  // The first scene heading's level was read again for each block: a long one, before many blocks, took time squared.
  const zeros = '0'.repeat(100_000);
  const scene = { type: 'heading', level: `${zeros}2`, content: [t('INT. ROOM')] };
  assert.equal(toFountain([scene, h(2, 'Later'), { type: 'divider' }]), 'INT. ROOM\n\n.Later\n\n===\n');
  const dividers = Array.from({ length: 50_000 }, () => ({ type: 'divider' }));
  assert.equal(underBudget(250, () => toFountain([scene, ...dividers])), `INT. ROOM\n\n${dividers.map(() => '===').join('\n\n')}\n`);
});

test('a block with no Fountain form, its text holding many marks, writes its plain text in linear time', () => {
  // Plain text drops bold, italic and strike, yet read each into a list in front of the last: many took time squared.
  const link = { type: 'link', attrs: { href: 'https://a.b' } };
  const few = ['bold', 'italic', 'strike', 'bold', 'italic', 'strike'];
  assert.equal(toFountain([{ type: 'list', items: [[t('x', [...few, link, ...few])]] }]), '- x (https://a.b)\n');
  const many = Array.from({ length: 200_000 }, (_, i) => ['bold', 'italic', 'strike'][i % 3]);
  assert.equal(underBudget(250, () => toFountain([{ type: 'list', items: [[t('x', many)]] }])), '- x\n');
  assert.equal(underBudget(250, () => toFountain([{ type: 'list', items: [[t('x', [...many, link, ...many])]] }])), '- x (https://a.b)\n');
});

test('a field holding a text node with marks is written whole, its marks named as written', () => {
  // A field's value is data, not inline words: each of its keys stays, marks too.
  const field = { type: 'arrayOf', label: 'L', value: [{ type: 'text', value: 'Hi', marks: ['bold'] }] };
  assert.equal(toFountain([field]), '!L:\n1. marks: bold, type: text, value: Hi\n');
});
