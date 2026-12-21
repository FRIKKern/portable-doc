import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { renderInline } from './inline.js';

const t = (value) => [{ type: 'text', value }];
const SLASHES = '/'.repeat(80_000);

// The flavors whose Markdown escapes a # that would open a tag, each with what it writes for #name.
const FLAVORS = [
  ['plain', {}],
  ['obsidian', { obsidian: { notes: [] } }],
  ['myst', { myst: { ids: new Set() } }],
  ['jekyll', { jekyll: true }],
  ['gitlab', { gitlab: true }],
  ['notion', { notion: true }],
];

test('a #name holding a long run of / that a letter ends is escaped in linear time', () => {
  for (const [flavor, options] of FLAVORS) {
    const out = underBudget(250, () => renderInline(t(`#a${SLASHES}b`), true, options));
    assert.equal(out, `\\#a${SLASHES}b`, flavor);
  }
});

test('a #name holding a long run of / that a digit ends, and no letter, is not a tag and stays as written', () => {
  const out = underBudget(250, () => renderInline(t(`#1${SLASHES}2`), true));
  assert.equal(out, `#1${SLASHES}2`);
});

test('a #name ending in a long run of / is a tag without that run, and is escaped', () => {
  const out = underBudget(250, () => renderInline(t(`#a${SLASHES}`), true));
  assert.equal(out, `\\#a${SLASHES}`);
});

// What the writer wrote while it trimmed the name's last / run with /\/+$/: the walk back must write the same.
test('#names write what /\\/+$/ wrote: / runs, empty text, line ends and line separators included', () => {
  const cases = [
    ['#a', '\\#a'],
    ['#a/', '\\#a/'],
    ['#a//', '\\#a//'],
    ['#a/b/', '\\#a/b/'],
    ['#1', '#1'],
    ['#1/', '#1/'],
    ['#1/a', '\\#1/a'],
    ['#1//2', '#1//2'],
    ['#_/', '#\\_/'],
    ['#-/', '\\#-/'],
    ['x #a/ y', 'x \\#a/ y'],
    ['x#a', 'x#a'],
    ['#/', '#/'],
    ['#a/%%', '\\#a/\\%%'],
    ['#a/\n#b//', '\\#a/\\\n\\#b//'],
    ['#a/\r\n#1/', '\\#a/\\\n#1/'],
    ['#a/\n\n#b/', '\\#a/\n\n\\#b/'],
    ['#a/\u2028#b/', '\\#a/\u2028\\#b/'],
    ['#a/\u2029#2/', '\\#a/\u2029#2/'],
    ['#é//', '\\#é//'],
    ['#9/\u00a0#a/', '#9/\u00a0\\#a/'],
    ['', ''],
    ['\n', ''],
    ['\r\n', ''],
    ['\u2028', ''],
    ['\u2029', ''],
  ];
  for (const [text, want] of cases) assert.equal(renderInline(t(text), true), want, JSON.stringify(text));
});
