// fromDokuWiki: a ~~macro~~ or a \\ line break inside a %%…%% or <nowiki>…</nowiki> run is words, as DokuWiki
// shows it. toDokuWiki writes every code run as ''%%…%%'', so code holding ~~NOTOC~~ or "\\ " lost those words
// on the way back (the macro dropped with a notice, the \\ read as a break). Both are read by the inline reader in
// source order, so a run over lines, a %% inside a link and a %% inside a macro's value are read as DokuWiki does.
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

test('a %% run over lines keeps the macro inside it, in a paragraph, a quote and code', () => {
  for (const [src, block] of [
    ['%%x\n~~NOTOC~~ y%%\n', p({ type: 'text', value: 'x ~~NOTOC~~ y' })],
    ['<nowiki>x\n~~NOTOC~~ y</nowiki>\n', p({ type: 'text', value: 'x ~~NOTOC~~ y' })],
    ["''%%x\n~~NOTOC~~ y%%''\n", p({ type: 'code', value: 'x\n~~NOTOC~~ y' })],
    ['> %%x\n> ~~NOTOC~~ y%%\n', { type: 'blockquote', content: [{ type: 'text', value: 'x ~~NOTOC~~ y' }] }],
  ]) {
    const { doc, notices } = fromDokuWiki(src);
    assert.deepEqual(doc.blocks, [block], src);
    assert.deepEqual(notices, [], src);
  }
});

test('a %% inside a link\'s words pairs with nothing outside it: the macro and the break after it are read', () => {
  const { doc, notices } = fromDokuWiki('[[page|%%]] ~~NOTOC~~ a\\\\ b %%c%%\n');
  assert.deepEqual(doc.blocks[0].content.slice(1), [{ type: 'text', value: ' a b c' }]);
  assert.deepEqual(doc.blocks[0].content[0].children, [{ type: 'text', value: '%%' }]);
  assert.deepEqual(notices.map((n) => n.code), ['dokuwiki_macro_dropped']);
});

test('a macro whose value holds %% %% is one page setting, left out with its notice', () => {
  const { doc, notices } = fromDokuWiki('a ~~META:%%date%%~~ b\n');
  assert.deepEqual(doc.blocks, [p({ type: 'text', value: 'a b' })]);
  assert.deepEqual(notices.map((n) => [n.code, n.name, n.line]), [['dokuwiki_macro_dropped', 'META', 1]]);
});

test('a macro\'s notice names the line it is on, in a paragraph over lines and in a table', () => {
  const { notices } = fromDokuWiki('a\nb ~~NOTOC~~\n\n^ h ^\n| ~~META:x|y~~ c |\n');
  assert.deepEqual(notices.map((n) => [n.name, n.line]), [['NOTOC', 2], ['META', 5]]);
  const { doc } = fromDokuWiki('^ h ^\n| ~~META:x|y~~ c |\n');
  // The | in the macro's value splits no cell.
  assert.deepEqual(doc.blocks, [{ type: 'table', head: [[{ type: 'text', value: 'h' }]], rows: [[[{ type: 'text', value: 'c' }]]] }]);
});

test('a bare address stops before a \\\\ break', () => {
  const { doc } = fromDokuWiki('see https://example.com/a\\\\ next\n');
  assert.deepEqual(doc.blocks[0].content, [{ type: 'text', value: 'see ' }, { type: 'link', href: 'https://example.com/a', children: [{ type: 'text', value: 'https://example.com/a' }] }, { type: 'text', value: ' next' }]);
});

test('many %% runs and unclosed openers on one line are read in linear time', () => {
  const runs = '%%~~NOTOC~~%% '.repeat(20000);
  const { doc } = underBudget(1000, () => fromDokuWiki(`${runs}\n`));
  assert.equal(doc.blocks[0].content[0].value, '~~NOTOC~~ '.repeat(20000).trim());
  const open = `${'%% <nowiki> '.repeat(20000)}~~NOTOC~~\n`;
  const { notices } = underBudget(1000, () => fromDokuWiki(open));
  assert.equal(notices.length, 1);
});
