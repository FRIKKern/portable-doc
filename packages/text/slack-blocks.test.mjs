import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SLACK_BLOCK_LIMITS, toSlackBlocks } from './index.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const blocksOf = (doc) => toSlackBlocks(doc).messages.flatMap((m) => m.blocks);
const section = (text) => ({ type: 'section', text: { type: 'mrkdwn', text } });

test('a heading, a linked paragraph, a divider, an image, code and a warning callout write their Block Kit blocks', () => {
  const doc = [
    { type: 'heading', level: 1, content: [t('Release notes')] },
    p(t('Read '), t('the guide', [{ type: 'link', attrs: { href: 'https://example.com/guide' } }]), t(' & ship '), t('soon', [{ type: 'bold' }]), t('.')),
    { type: 'divider' },
    { type: 'image', src: 'https://example.com/a.png', alt: 'A chart' },
    { type: 'code', lang: 'js', value: 'if (a < b) run();\n' },
    { type: 'callout', tone: 'warning', title: 'Careful', content: [t('Back up first.')] },
  ];
  assert.deepEqual(toSlackBlocks(doc), {
    messages: [
      {
        blocks: [
          { type: 'header', text: { type: 'plain_text', text: 'Release notes', emoji: true } },
          section('Read <https://example.com/guide|the guide> &amp; ship *soon*.'),
          { type: 'divider' },
          { type: 'image', image_url: 'https://example.com/a.png', alt_text: 'A chart' },
          section('```\nif (a &lt; b) run();\n```'),
          { type: 'context', elements: [{ type: 'mrkdwn', text: '⚠️ *Careful*' }] },
          section('Back up first.'),
        ],
      },
    ],
  });
});

test('an h3 is bold text, lists keep their marks, a table is aligned text in a fence, footnotes come last', () => {
  const doc = [
    { type: 'footnote', notes: [{ text: 'A note.' }] },
    { type: 'heading', level: 3, content: [t('Details')] },
    { type: 'list', ordered: true, start: 3, items: ['Three', 'Four'] },
    { type: 'table', head: ['Name', 'Role'], rows: [['Ada', 'Engineer']] },
  ];
  assert.deepEqual(blocksOf(doc), [
    section('*Details*'),
    section('3. Three\n4. Four'),
    section('```\nName  Role\n----  --------\nAda   Engineer\n```'),
    { type: 'context', elements: [{ type: 'mrkdwn', text: '[1] A note.' }] },
  ]);
});

test('a block with no Block Kit form keeps its words, and an image with no web address is text', () => {
  assert.deepEqual(blocksOf([{ type: 'made-up', text: 'Kept words & more' }, { type: 'image', src: 'diagram.png', alt: 'The flow' }]), [
    section('Kept words &amp; more'),
    section('The flow (diagram.png)'),
  ]);
});

test('80 paragraphs split into two messages of at most 50 blocks', () => {
  const { messages } = toSlackBlocks(Array.from({ length: 80 }, (_, i) => p(t(`Paragraph ${i + 1}.`))));
  assert.deepEqual(messages.map((m) => m.blocks.length), [50, 30]);
  assert.equal(SLACK_BLOCK_LIMITS.blocks, 50);
  assert.equal(messages[1].blocks[29].text.text, 'Paragraph 80.');
});

test('a 5000-character paragraph splits into sections under 3000, every word kept', () => {
  const long = Array.from({ length: 1000 }, (_, i) => `w${String(i).padStart(3, '0')}`).join(' ');
  assert.equal(long.length, 4999);
  const blocks = blocksOf([p(t(long))]);
  assert.ok(blocks.length >= 2, `${blocks.length} sections`);
  assert.ok(blocks.every((b) => b.type === 'section' && b.text.text.length <= SLACK_BLOCK_LIMITS.section));
  assert.equal(blocks.map((b) => b.text.text).join(' '), long);
});

test('a long code block is split between lines, each section a whole fence', () => {
  const lines = Array.from({ length: 600 }, (_, i) => `line ${i}`);
  const blocks = blocksOf([{ type: 'code', value: lines.join('\n') }]);
  assert.ok(blocks.length >= 2, `${blocks.length} sections`);
  for (const b of blocks) {
    assert.ok(b.text.text.length <= SLACK_BLOCK_LIMITS.section);
    assert.match(b.text.text, /^```\n[\s\S]*\n```$/);
  }
  assert.deepEqual(blocks.flatMap((b) => b.text.text.split('\n').slice(1, -1)), lines);
});

test('a long heading is a bold section, not a header over 150 characters; an empty doc has no messages', () => {
  const title = 'x'.repeat(200);
  assert.deepEqual(blocksOf([{ type: 'heading', level: 2, content: [t(title)] }]), [section(`*${title}*`)]);
  assert.deepEqual(toSlackBlocks([]), { messages: [] });
  assert.deepEqual(toSlackBlocks({ blocks: [p(t('  '))] }), { messages: [] });
});

test('a title, alt, caption and header join their lines as before, and a long run of spaces is read once, not once per space', () => {
  const fields = (v) => [
    { type: 'callout', tone: 'info', title: v, content: [] },
    { type: 'image', src: 'https://example.com/a.png', alt: v },
    { type: 'figure', caption: v, child: { type: 'divider' } },
    { type: 'heading', level: 1, content: [t(v)] },
  ];
  const written = (v) => [
    { type: 'context', elements: [{ type: 'mrkdwn', text: `ℹ️ *${v}*` }] },
    { type: 'image', image_url: 'https://example.com/a.png', alt_text: v },
    { type: 'divider' },
    { type: 'context', elements: [{ type: 'mrkdwn', text: `_${v}_` }] },
    { type: 'header', text: { type: 'plain_text', text: v, emoji: true } },
  ];
  // A run holding a \n is one space; a run without one (\r, U+2028, a no-break space) is kept as it is;
  // U+0085 is no whitespace to \s, so it stays a character.
  for (const [v, line] of [
    ['a \n b', 'a b'],
    ['a \r\n\t b', 'a b'],
    ['a\n\n\nb', 'a b'],
    ['  a\nb  ', 'a b'],
    ['a  b', 'a  b'],
    ['a\rb', 'a\rb'],
    ['a\u2028b', 'a\u2028b'],
    ['a\u00a0\tb', 'a\u00a0\tb'],
    ['a\u0085\nb', 'a\u0085 b'],
  ]) assert.deepEqual(blocksOf(fields(v)), written(line), JSON.stringify(v));
  // 100,000 spaces in each field: with /\s*\n\s*/g that was read once per space, seconds per field.
  const spaces = ' '.repeat(100_000);
  const out = underBudget(200, () => toSlackBlocks(fields(`a${spaces}b`)));
  // The run is kept, not joined: the image's alt is cut at Slack's 2000 characters inside it.
  assert.equal(out.messages[0].blocks.find((b) => b.type === 'image').alt_text, `a${' '.repeat(SLACK_BLOCK_LIMITS.alt - 1)}`);
});

test('code keeps a long run of line breaks inside it and drops only its last ones, read once, not once per break', () => {
  assert.deepEqual(blocksOf([{ type: 'code', value: 'a\n\n\nb\n\n' }]), [section('```\na\n\n\nb\n```')]);
  assert.deepEqual(blocksOf([{ type: 'code', value: '\n\n' }]), []);
  // 100,000 breaks between two lines: /\n+$/ retried from each break of the run, seconds per block.
  const value = `a${'\n'.repeat(100_000)}b${'\n'.repeat(5)}`;
  const out = underBudget(250, () => blocksOf([{ type: 'code', value }]));
  assert.ok(out.length > 1 && out.every((b) => b.type === 'section' && b.text.text.length <= SLACK_BLOCK_LIMITS.section));
  assert.ok(out.every((b) => b.text.text.startsWith('```\n') && b.text.text.endsWith('\n```')));
  assert.equal(out.map((b) => b.text.text.slice(4, -4)).join('\n'), `a${'\n'.repeat(100_000)}b`);
});

test('a text node\'s marks wrap its words, not the spaces round them, innermost last-listed first, and many marks are read once', () => {
  assert.deepEqual(blocksOf([p(t('x'), t(' a b ', ['bold', 'italic', { type: 'strike' }, 'bold']), t('y'))]), [section('x *_~*a b*~_* y')]);
  assert.deepEqual(blocksOf([p(t('x'), t(' \t ', ['bold', 'em']), t('y'))]), [section('x \t y')]);
  assert.deepEqual(blocksOf([p(t('a < b', ['code', 'strong']))]), [section('*`a &lt; b`*')]);
  // 200,000 marks on one word: each mark trimmed the whole text so far, seconds per node.
  const W = { bold: (s) => `*${s}*`, italic: (s) => `_${s}_`, strike: (s) => `~${s}~` };
  const marks = Array.from({ length: 200_000 }, (_, i) => ['bold', 'italic', 'strike'][i % 3]);
  let expected = 'a';
  for (let i = marks.length - 1; i >= 0; i--) expected = W[marks[i]](expected);
  const out = underBudget(250, () => blocksOf([p(t('a', marks))]));
  assert.equal(out.map((b) => b.text.text).join(''), expected);
});
