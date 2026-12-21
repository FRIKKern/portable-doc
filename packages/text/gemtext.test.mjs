// toGemtext writes a doc as Gemini gemtext: # ## ### headings, a paragraph one line, each link a
// => line after its block, an image => src alt, * list lines, > quotes and ``` preformatted blocks.
// A line of the doc's text that would read as line syntax gets a zero-width space first, an unsafe
// address is its words alone, and a ``` in code cannot close its block early.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toGemtext } from './gemtext.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];
const Z = '\u200b';

const GARDEN = [
  h(1, 'Garden'),
  h(2, 'Beds'),
  h(3, 'Soil'),
  h(4, 'Worms'),
  p(t('Read '), t('the guide', link('https://example.com/guide')), t(' and '), t('the map', link('https://example.com/map')), t('.')),
  { type: 'image', src: 'https://example.com/beds.png', alt: 'Raised beds' },
  { type: 'list', ordered: true, items: [{ content: [t('Dig')], children: [{ type: 'list', items: [[t('spade')], [t('fork')]] }] }, [t('Plant')]] },
  { type: 'blockquote', content: [t('Water at dawn.')], cite: 'The gardener' },
  { type: 'code', lang: 'sh', value: 'water --beds 3\n' },
  { type: 'table', head: [[t('Bed')], [t('Crop')]], rows: [[[t('North')], [t('kale')]], [[t('South')], [t('beans')]]] },
  { type: 'callout', tone: 'warning', title: 'Frost', content: [t('Cover the beds')] },
];

test('headings, a paragraph with two links, an image, a nested list, a quote, code, a table and a callout write the expected gemtext', () => {
  assert.equal(
    toGemtext(GARDEN),
    [
      '# Garden',
      '## Beds',
      '### Soil',
      '### Worms',
      'Read the guide and the map.\n=> https://example.com/guide the guide\n=> https://example.com/map the map',
      '=> https://example.com/beds.png Raised beds',
      '* 1. Dig\n* spade\n* fork\n* 2. Plant',
      '> Water at dawn.\n> — The gardener',
      '```sh\nwater --beds 3\n```',
      '```\nBed    Crop\n-----  -----\nNorth  kale\nSouth  beans\n```',
      '> Warning — Frost\n> Cover the beds',
    ].join('\n\n') + '\n',
  );
});

test('text that would read as line syntax stays text: a zero-width space goes before it', () => {
  for (const line of ['=> https://example.com/x go', '# not a heading', '* not an item', '> not a quote', '```']) {
    assert.equal(toGemtext([p(t(line))]), `${Z}${line}\n`, line);
  }
  // A line already led by zero-width spaces before line syntax gets one more, so the reader's one less leaves them.
  assert.equal(toGemtext([p(t(`${Z}${Z}# held`))]), `${Z}${Z}${Z}# held\n`);
  assert.equal(toGemtext([p(t(`${Z}plain`))]), `${Z}plain\n`);
  // Inside a line, the same characters are words.
  assert.equal(toGemtext([p(t('a => b # c'))]), 'a => b # c\n');
});

test('a javascript: link and image are their words alone; no address is written for them', () => {
  const out = toGemtext([p(t('Click '), t('here', link('javascript:alert(1)'))), { type: 'image', src: 'javascript:x', alt: 'A bed' }]);
  assert.equal(out, 'Click here\n\nA bed\n');
  assert.doesNotMatch(out, /javascript|=>/);
});

test('a ``` in a code block cannot close it: each line is led by a space', () => {
  assert.equal(toGemtext([{ type: 'code', lang: 'md', value: 'a\n```\nb' }]), '```md\n a\n ```\n b\n```\n');
});

test('the title, footnotes at the end and a divider as a blank line', () => {
  const doc = { title: 'Notes', blocks: [p(t('Seeds[1].')), { type: 'divider' }, p(t('Rows.')), { type: 'footnote', notes: [{ text: 'Since spring.' }] }] };
  assert.equal(toGemtext(doc), '# Notes\n\nSeeds[1].\n\n\nRows.\n\n* [1] Since spring.\n');
});

test('a hostile doc writes within a second, the same each time', () => {
  const nasty = Array.from({ length: 3000 }, (_, i) => p(t(`=> ${'#'.repeat(i % 7)}* > \`\`\` `), t('x'.repeat(40), link(`https://example.com/${i} a`)), t('```'.repeat(20))));
  const deep = Array.from({ length: 60 }).reduce((inner) => ({ type: 'callout', tone: 'info', content: [t('>')], slots: { body: [inner] } }), p(t('*')));
  const doc = [...nasty, deep, { type: 'code', value: '```\n'.repeat(5000) }];
  const out = underBudget(1000, () => toGemtext(doc));
  assert.equal(toGemtext(doc), out);
  assert.ok(out.includes('=> https://example.com/7%20a x'), 'an address with a space is percent-encoded');
  // No line of the doc's text starts as syntax: every line is a written heading, link, item, quote or fence, or text that does not.
  const pre = out.split('\n').filter((l, i, all) => /^```/.test(l) && all.slice(0, i).filter((x) => /^```/.test(x)).length % 2 === 0);
  assert.equal(pre.length, 1, 'one preformatted block opens: the code block');
});
