import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WORD_PATTERN, linkedEditingRanges } from './lsp-linked-editing.js';

const LINES = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Set up", "id": "setup" },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "see", "marks": [{ "type": "link", "href": "#setup" }] }] },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "there", "marks": [{ "type": "link", "href": "./other.json#setup" }] }] },',
  '    { "type": "heading", "level": 2, "text": "Fees" },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "again", "marks": [{ "type": "link", "href": "#setup" }] }, { "type": "text", "value": "cost", "marks": [{ "type": "link", "href": "#fees" }] }] },',
  '    { "type": "paragraph", "content": [{ "type": "wikilink", "target": "#setup" }] }',
  '  ]',
  '}',
  '',
];
const DOC = LINES.join('\n');
// The position `after` units into the first `needle` on `line`.
const at = (line, needle, after = 1) => {
  const i = LINES[line].indexOf(needle);
  assert.notEqual(i, -1, `${needle} on line ${line}`);
  return { line, character: i + after };
};
// Each range as "line:text", the text being what it covers.
const shown = (r) =>
  r.ranges.map(({ start, end }) => {
    assert.equal(start.line, end.line);
    return `${start.line}:${LINES[start.line].slice(start.character, end.character)}`;
  });

const SETUP = ['2:setup', '3:setup', '6:setup'];

test('in a heading id: the id and the anchor of both #setup links in the doc', () => {
  const r = linkedEditingRanges(DOC, at(2, '"setup"', 3));
  assert.deepEqual(shown(r), SETUP);
  assert.equal(r.wordPattern, WORD_PATTERN);
  // At either end of the id's characters too.
  assert.deepEqual(shown(linkedEditingRanges(DOC, at(2, '"setup"', 1))), SETUP);
  assert.deepEqual(shown(linkedEditingRanges(DOC, at(2, '"setup"', 6))), SETUP);
});

test('in the anchor of one of those links: the same set', () => {
  assert.deepEqual(shown(linkedEditingRanges(DOC, at(3, '#setup', 3))), SETUP);
  assert.deepEqual(shown(linkedEditingRanges(DOC, at(6, '#setup', 1))), SETUP);
});

test('a link to another doc is not included, and gets nothing itself', () => {
  assert.ok(!shown(linkedEditingRanges(DOC, at(2, '"setup"', 3))).some((s) => s.startsWith('4:')));
  assert.equal(linkedEditingRanges(DOC, at(4, 'setup', 2)), null);
});

test('a heading without an id, and a link to it by slug: nothing', () => {
  assert.equal(linkedEditingRanges(DOC, at(5, 'Fees', 2)), null);
  assert.equal(linkedEditingRanges(DOC, at(6, '#fees', 2)), null);
});

test('off the changing part, or on a wikilink: nothing', () => {
  // On the quote before an id, the # of a link, a field name, a wikilink target.
  assert.equal(linkedEditingRanges(DOC, at(2, '"setup"', 0)), null);
  assert.equal(linkedEditingRanges(DOC, at(3, '"#setup"', 1)), null);
  assert.equal(linkedEditingRanges(DOC, at(3, '"href"', 2)), null);
  assert.equal(linkedEditingRanges(DOC, at(7, '#setup', 2)), null);
});

test('an id written with an escape, or bad JSON: nothing', () => {
  const escaped = DOC.replace('"id": "setup"', '"id": "s\\u0065tup"');
  assert.equal(linkedEditingRanges(escaped, { line: 2, character: escaped.split('\n')[2].indexOf('s\\u') + 1 }), null);
  assert.equal(linkedEditingRanges('{ "blocks": [', { line: 0, character: 3 }), null);
});

test('the wordPattern takes an id and rejects a space and the other characters an id may not hold', () => {
  const whole = new RegExp(`^(?:${WORD_PATTERN})$`);
  assert.ok(whole.test('setup'));
  assert.ok(whole.test('set-up_2.x'));
  for (const bad of ['set up', 'a#b', 'a/b', 'a"b', 'a?b', 'a%b', 'a<b', '']) assert.ok(!whole.test(bad), bad);
});
