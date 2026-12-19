// fromDokuWiki: a ~~macro~~ or a \\ line break inside a %%…%% or <nowiki>…</nowiki> run is words, as DokuWiki
// shows it. toDokuWiki writes every code run as ''%%…%%'', so code holding ~~NOTOC~~ or "\\ " lost those words
// on the way back (the macro dropped with a notice, the \\ read as a break).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDokuWiki } from './dokuwiki-import.js';
import { toDokuWiki } from './dokuwiki.js';

const p = (...content) => ({ type: 'paragraph', content });
const round = (node) => fromDokuWiki(toDokuWiki({ blocks: [p(node)] }));

test('code holding a ~~macro~~ comes back whole, with no macro notice', () => {
  for (const value of ['x ~~NOTOC~~ y', '~~NOCACHE~~', 'set ~~META:date=1~~ here']) {
    const { doc, notices } = round({ type: 'code', value });
    assert.deepEqual(doc.blocks, [p({ type: 'code', value })]);
    assert.deepEqual(notices, []);
  }
});

test('code holding a \\\\ before a space comes back whole', () => {
  for (const value of ['a \\\\ b', 'C:\\\\ share', 'end \\\\']) {
    const { doc } = round({ type: 'code', value });
    assert.deepEqual(doc.blocks, [p({ type: 'code', value })]);
  }
});

test('in %% %% and <nowiki> a macro and a \\\\ are words; outside them still a page setting and a break', () => {
  const { doc, notices } = fromDokuWiki('a %%~~NOTOC~~%% <nowiki>\\\\ b</nowiki> ~~NOTOC~~ c\\\\ d\n');
  assert.deepEqual(doc.blocks, [p({ type: 'text', value: 'a ~~NOTOC~~ \\\\ b c d' })]);
  assert.deepEqual(notices.map((n) => n.code), ['dokuwiki_macro_dropped']);
});

test('an opener with no closer leaves the macro after it dropped', () => {
  const { doc, notices } = fromDokuWiki('a %% ~~NOTOC~~ b\n');
  assert.deepEqual(doc.blocks, [p({ type: 'text', value: 'a %% b' })]);
  assert.equal(notices.length, 1);
});

test('many %% runs and unclosed openers on one line are read in linear time', () => {
  const runs = '%%~~NOTOC~~%% '.repeat(20000);
  const { doc } = underBudget(1000, () => fromDokuWiki(`${runs}\n`));
  assert.equal(doc.blocks[0].content[0].value, '~~NOTOC~~ '.repeat(20000).trim());
  const open = `${'%% <nowiki> '.repeat(20000)}~~NOTOC~~\n`;
  const { notices } = underBudget(1000, () => fromDokuWiki(open));
  assert.equal(notices.length, 1);
});
