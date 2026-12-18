// SPDX-License-Identifier: Apache-2.0
// fromFountain: a Fountain screenplay reads as a structured doc, its words stay words, and hostile inputs
// end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromFountain } from './fountain-import.js';
import { format } from './formats/fountain.js';
import { toFountain } from './writers/fountain.js';

const t = (value) => ({ type: 'text', value });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const SCRIPT = `Title: **Night Ride**
Credit: Written by
Author: Mia Hart
Draft date: 2 December 2026
Contact:
    Example Films
    Main Street 1

# Act One

= Mia gets a ride she did not ask for.

EXT. ROAD - NIGHT #1#

A car waits. The engine *ticks*, **loud**, ***very*** and _low_.

MIA (V.O.)
(quietly)
I should have walked.

DRIVER (CONT'D) ^
Get in. [[Is this line too blunt?]]

CUT TO:

## The car

.INSIDE THE CAR

/* An old scene
that never worked. */
!SHE WAITS.

===

int./ext. car - moving

> SMASH CUT TO:
`;

test('a Fountain script reads as a title page, sections, a synopsis, scenes, dialogue, transitions, marks and a page break', () => {
  const { doc, notices } = fromFountain(SCRIPT);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Night Ride');
  assert.deepEqual(doc.meta, { credit: 'Written by', author: 'Mia Hart', date: '2026-12-02', contact: 'Example Films\nMain Street 1' });
  assert.deepEqual(doc.blocks.map((b) => [b.type, b.level]), [
    ['heading', 1], ['callout', undefined], ['heading', 2], ['paragraph', undefined], ['quote', undefined], ['quote', undefined], ['paragraph', undefined],
    ['heading', 2], ['heading', 3], ['paragraph', undefined], ['divider', undefined], ['heading', 3], ['paragraph', undefined],
  ]);
  const [act, synopsis, road, action, mia, driver, cut, , inside, waits, , moving, smash] = doc.blocks;
  assert.deepEqual(act.content, [t('Act One')]);
  assert.deepEqual(synopsis, { type: 'callout', tone: 'note', content: [t('Mia gets a ride she did not ask for.')] });
  assert.deepEqual(road.content, [t('EXT. ROAD - NIGHT')]);
  assert.deepEqual(action.content, [
    t('A car waits. The engine '), { type: 'em', children: [t('ticks')] }, t(', '), { type: 'strong', children: [t('loud')] }, t(', '),
    { type: 'strong', children: [{ type: 'em', children: [t('very')] }] }, t(' and '), { type: 'underline', children: [t('low')] }, t('.'),
  ]);
  assert.deepEqual(mia.content, [t('MIA (V.O.)\n'), { type: 'em', children: [t('(quietly)')] }, t('\nI should have walked.')]);
  assert.deepEqual(driver.content, [t("DRIVER (CONT'D)\nGet in.")]);
  assert.deepEqual(cut.content, [t('CUT TO:')]);
  assert.deepEqual(inside.content, [t('INSIDE THE CAR')]);
  assert.deepEqual(waits.content, [t('SHE WAITS.')]);
  assert.deepEqual(moving.content, [t('int./ext. car - moving')]);
  assert.deepEqual(smash.content, [t('SMASH CUT TO:')]);
  assert.equal(strings(doc).join(' ').includes('blunt'), false, 'the note is left out');
  assert.equal(strings(doc).join(' ').includes('old scene'), false, 'the boneyard is left out');
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.count]), [['fountain_boneyard_dropped', 'fountain', 1], ['fountain_notes_dropped', 'fountain', 1]]);
});

test('a forced @ cue reads mixed-case names, and a scene with no section is level 1', () => {
  const { doc } = fromFountain('EXT. BEACH - DAY\n\n@McCoy\nHello.\n\nHELLO THERE\n');
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('EXT. BEACH - DAY')] },
    { type: 'quote', content: [t('McCoy\nHello.')] },
    { type: 'paragraph', content: [t('HELLO THERE')] },
  ]);
});

test('{ } < > in the script stay text, as written', () => {
  const { doc } = fromFountain('Title: <b>{x}</b>\n\nINT. <ROOM> {1}\n\nA { brace } and <script>alert(1)</script> and **<i>**.\n\nBOB\n(<aside>)\n{hi} <there>\n');
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks[0].content, [t('INT. <ROOM> {1}')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <script>alert(1)</script> and '), { type: 'strong', children: [t('<i>')] }, t('.')]);
  assert.deepEqual(doc.blocks[2].content, [t('BOB\n'), { type: 'em', children: [t('(<aside>)')] }, t('\n{hi} <there>')]);
});

test('a \\ before a mark\'s own sign makes it no closer: the mark holds the sign, whole', () => {
  const em = (...children) => ({ type: 'em', children });
  const strong = (...children) => ({ type: 'strong', children });
  const u = (...children) => ({ type: 'underline', children });
  const read = (s) => fromFountain(`${s}\n`).doc.blocks[0].content;
  assert.deepEqual(read('*a\\*b*'), [em(t('a*b'))]);
  assert.deepEqual(read('*\\*x*'), [em(t('*x'))]);
  assert.deepEqual(read('_a\\_b_'), [u(t('a_b'))]);
  assert.deepEqual(read('_x\\__'), [u(t('x_'))]);
  assert.deepEqual(read('**x\\***'), [strong(t('x*'))]);
  assert.deepEqual(read('***x\\****'), [strong(em(t('x*')))]);
  assert.deepEqual(read('*a\\\\\\*b*'), [em(t('a\\*b'))]);
  // An escaped \ escapes nothing more: the * after it closes.
  assert.deepEqual(read('*a\\\\*b*'), [em(t('a\\')), t('b*')]);
  // An opener with only escaped signs after it stays text, read in one pass.
  for (const s of ['*' + '\\*'.repeat(150_000), '_' + '\\_'.repeat(150_000), '**' + '\\*'.repeat(150_000), '*\\*'.repeat(100_000)]) {
    const { doc } = underBudget(1000, () => fromFountain(s));
    assert.equal(validate(doc).ok, true, s.slice(0, 6));
  }
});

test('a ! toFountain puts before any action line is its force, not a word: each line reads back as written', () => {
  // toFountain forces every action line that would read as syntax, the second and later lines too.
  const cases = [
    ['He waits', 'HELLO'],
    ['A door', 'INT. HOUSE is a sign'],
    ['x', '# not a section'],
    ['x', '=== not a break'],
    ['a', '!b'],
    ['!bang', 'y'],
    ['one', 'TWO', '@three', '.four'],
  ];
  for (const words of cases) {
    const value = words.join('\n');
    const written = toFountain({ blocks: [{ type: 'paragraph', content: [t(value)] }] }, { body: true });
    const { doc } = fromFountain(written);
    assert.equal(validate(doc).ok, true, written);
    assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t(value)] }], written);
  }
  assert.equal(toFountain({ blocks: [{ type: 'paragraph', content: [t('He waits\nHELLO')] }] }, { body: true }), 'He waits\n!HELLO\n');
  // Only the one leading ! is the force; a ! later in the line stays.
  assert.deepEqual(fromFountain('Wait\n!!Now! Go!\n').doc.blocks, [{ type: 'paragraph', content: [t('Wait\n!Now! Go!')] }]);
  // Many forced lines read in one pass, every line kept.
  const many = `Start\n${'!HEY\n'.repeat(60_000)}`;
  const { doc } = underBudget(1000, () => fromFountain(many));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t(`Start\n${'HEY\n'.repeat(60_000).slice(0, -1)}`)] }]);
});

test('a dialogue\'s last line "— name", which toFountain writes for its cite, reads back as that cite', () => {
  const said = (cite) => ({ type: 'quote', content: [t('MARY\nI should have walked.')], ...(cite === undefined ? {} : { cite }) });
  // Each cite toFountain writes reads back as written: in capitals behind its !, and with its signs escaped.
  for (const cite of ['Ada Lovelace', 'NASA', '*Ada* a_b \\ c']) {
    const written = toFountain({ blocks: [said(cite), { type: 'paragraph', content: [t('Later.')] }] }, { body: true });
    const { doc, notices } = fromFountain(written);
    assert.equal(validate(doc).ok, true, written);
    assert.deepEqual(notices, [], written);
    assert.deepEqual(doc.blocks, [said(cite), { type: 'paragraph', content: [t('Later.')] }], written);
  }
  assert.equal(toFountain({ blocks: [said('NASA')] }, { body: true }), 'MARY\nI should have walked.\n\n!— NASA\n');
  // A cite's marks give its words.
  assert.deepEqual(fromFountain('MARY\nHi.\n\n— **Ada**\n').doc.blocks, [{ type: 'quote', content: [t('MARY\nHi.')], cite: 'Ada' }]);
  // Not a cite: a "— " line with more lines after it, one after action, or one after two blank lines.
  assert.deepEqual(fromFountain('MARY\nHi.\n\n— Ada\nleft.\n').doc.blocks, [{ type: 'quote', content: [t('MARY\nHi.')] }, { type: 'paragraph', content: [t('— Ada\nleft.')] }]);
  assert.deepEqual(fromFountain('She waits.\n\n— Ada\n').doc.blocks, [{ type: 'paragraph', content: [t('She waits.')] }, { type: 'paragraph', content: [t('— Ada')] }]);
  assert.deepEqual(fromFountain('MARY\nHi.\n\n\n— Ada\n').doc.blocks, [{ type: 'quote', content: [t('MARY\nHi.')] }, { type: 'paragraph', content: [t('— Ada')] }]);
  // A cite whose read passes the budget is no cite: the line is the cut's words, with the budget's notice.
  assert.deepEqual(fromFountain('BOB\nHi.\n\n— Ada\n', { budget: 42 }), {
    doc: { blocks: [{ type: 'quote', content: [t('BOB\nHi.')] }, { type: 'paragraph', content: [t('— Ada')] }] },
    notices: [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/1', line: 3, lines: 2 }],
  });
  assert.deepEqual(fromFountain('BOB\nHi.\n\n— Ada\n', { budget: 46 }), { doc: { blocks: [{ type: 'quote', content: [t('BOB\nHi.')], cite: 'Ada' }] }, notices: [] });
  // Many cited dialogues, and a cite after a long run of spaces, read in one pass.
  const many = underBudget(1000, () => fromFountain('BOB\nHi.\n\n— Ada\n\n'.repeat(40_000))).doc;
  assert.equal(validate(many).ok, true);
  assert.equal(many.blocks.length, 40_000);
  assert.ok(many.blocks.every((b) => b.cite === 'Ada'));
  const spaced = underBudget(1000, () => fromFountain(`BOB\nHi.\n\n—${' '.repeat(300_000)}Ada\n`)).doc;
  assert.deepEqual(spaced.blocks, [{ type: 'quote', content: [t('BOB\nHi.')], cite: 'Ada' }]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'The Trip');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'quote', 'paragraph']);
  assert.deepEqual(format.ends, ['fountain', 'spmd']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['100,000 uppercase cues with no dialogue', 'BOB\n\n'.repeat(100_000), { budget: 500_000 }, 'BOB'],
    ['50,000 unclosed /* boneyards', '/* word\n'.repeat(50_000), { budget: 500_000 }, 'word'],
    ['100,000 unclosed ** runs', '**word\n'.repeat(100_000), { budget: 1_500_000 }, 'word'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromFountain(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['*a ', '**a ', '***a ', '_a ', '/*a ', '[[a ', 'BOB\n', '#\n', '=\n', '.X\n', '\\*']) {
    const { doc } = underBudget(1000, () => fromFountain(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
  // A long run of spaces before a scene number or a dual-dialogue ^ is one pass, not one per space.
  const spaces = ' '.repeat(300_000);
  const { doc } = underBudget(1000, () => fromFountain(`INT. ROOM${spaces}x#\n\nBOB${spaces}x^\nHi.\n`));
  assert.equal(validate(doc).ok, true);
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', 'Title:', 'Title:\n', '#', '=', '===', '.', '..', '@', '@\nx', '>', '><', '!', '*', '**', '***', '_', '\\', '/*', '*/', '[[', ']]', 'INT.', 'A:\n  b']) {
    assert.equal(validate(fromFountain(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
