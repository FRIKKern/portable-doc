// Inline text with many links, in Markdown and plain text, is written in linear time. Each link read the end of
// what was written so far (the last character before its [, its words from its start), and reading a string
// built by += copies all of it first, so a paragraph of 40,000 links took seconds. What is written is the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { renderInline } from './inline.js';

const text = (value) => ({ type: 'text', value });
const link = (href, ...children) => ({ type: 'link', href, children });
const strong = (...children) => ({ type: 'strong', children });
const N = 40_000;
const links = Array.from({ length: N }, (_, i) => link(`https://e.x/${i}`, text(`l${i} `)));

test('a paragraph of many links is written as Markdown in linear time', () => {
  const out = underBudget(200, () => renderInline(links, true));
  assert.equal(out, Array.from({ length: N }, (_, i) => `[l${i}](https://e.x/${i})`).join(' '));
});

test('a paragraph of many links is written as plain text in linear time, each address after its words', () => {
  const out = underBudget(200, () => renderInline(links, false));
  assert.equal(out, Array.from({ length: N }, (_, i) => `l${i} (https://e.x/${i})`).join(' '));
});

test('many links inside one bold, which stays open across all of them, are written in linear time', () => {
  const out = underBudget(200, () => renderInline([strong(...links)], true));
  assert.equal(out, `**${Array.from({ length: N }, (_, i) => `[l${i}](https://e.x/${i})`).join(' ')}**`);
});

test('many links each after a ! are written in linear time, each ! escaped', () => {
  const nodes = Array.from({ length: N }, (_, i) => [text('a!'), link(`https://e.x/${i}`, text('b'))]).flat();
  const out = underBudget(200, () => renderInline(nodes, true));
  assert.equal(out, Array.from({ length: N }, (_, i) => `a\\![b](https://e.x/${i})`).join(''));
});

test('a ! after many \\ text pieces, then a link, counts the run of \\ in linear time and is escaped', () => {
  const nodes = [...Array.from({ length: 80_000 }, () => text('\\')), text('!'), link('https://e.x/a', text('b'))];
  const out = underBudget(200, () => renderInline(nodes, true));
  assert.equal(out, `${'\\\\'.repeat(80_000)}\\![b](https://e.x/a)`);
});

test('many links to other docs are written as Obsidian wikilinks in linear time', () => {
  const nodes = Array.from({ length: N }, (_, i) => link(`./d${i}.json`, text(`w${i} `)));
  const out = underBudget(250, () => renderInline(nodes, true, { obsidian: { notes: [] } }));
  assert.equal(out, Array.from({ length: N }, (_, i) => `[[d${i}|w${i}]]`).join(' '));
});

// The reads that now take only the end they need write what reading the whole string wrote.
test('the ! before a link, _ marks beside words, wikilinks, MyST roles and a symbol before a word write as before', () => {
  assert.equal(renderInline([text('Wow!'), link('https://e.x/a', text('a')), text(' x\\'), text('!'), link('https://e.x/b', text('b'))], true), 'Wow\\![a](https://e.x/a) x\\\\\\![b](https://e.x/b)');
  assert.equal(renderInline([{ type: 'em', children: [text('a')] }, text('b'), strong(text('c')), text('d')], true, { marks: { strong: '__', em: '_' } }), '*a*b**c**d');
  assert.equal(renderInline([text('see '), link('./trail.json', text('the trail')), text(' and '), link('#top', text('top'))], true, { obsidian: { notes: [] } }), 'see [[trail|the trail]] and [top](#top)');
  assert.equal(renderInline([text('see '), link('#top', text('top'))], true, { myst: { ids: new Set(['top']) } }), 'see {ref}`top <top>`');
  assert.equal(renderInline([strong(text('Hi 😀')), text('x')], true), '**Hi 😀**&#120;');
  assert.equal(renderInline([text('a '), link('https://e.x/a', text('words')), text(' '), link('https://e.x/b', text('https://e.x/b'))], false), 'a words (https://e.x/a) https://e.x/b');
});
