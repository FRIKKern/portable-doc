import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHAT_LIMITS, toChatMessages } from '@portable-doc/text';

// Synthetic: a short guide with a heading, a link, a mark, code, lists, a table and an image.
const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const link = (value, href) => text(value, [{ type: 'link', href }]);
const DOC = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour guide' },
    { type: 'paragraph', content: [text('Read '), link('the tides', 'https://example.com/tides'), text(' and '), text('go', ['bold'])] },
    { type: 'code', lang: 'sh', value: 'npm run check\n' },
  ],
};

test('Slack: a heading is a bold line, a link is <url|words>, code keeps its fence', () => {
  assert.deepEqual(toChatMessages(DOC, { flavor: 'slack' }), ['*Harbour guide*\n\nRead <https://example.com/tides|the tides> and *go*\n\n```\nnpm run check\n```']);
});

test('Discord: Markdown, a link masked with its address in <>, the fence keeps its language', () => {
  assert.deepEqual(toChatMessages(DOC, { flavor: 'discord' }), ['**Harbour guide**\n\nRead [the tides](<https://example.com/tides>) and **go**\n\n```sh\nnpm run check\n```']);
});

test('lists keep bullets and numbers, a table is aligned text in a fence, an image its alt and address', () => {
  const items = [{ content: [text('one')] }, { content: [text('two')] }];
  const doc = [
    { type: 'list', items },
    { type: 'list', ordered: true, items },
    { type: 'table', head: ['Name', 'Role'], rows: [['Ada', 'Engineer'], ['Grace', 'Admiral']] },
    { type: 'image', src: 'https://example.com/h.png', alt: 'A harbour' },
  ];
  const [message] = toChatMessages(doc, { flavor: 'slack' });
  assert.equal(message, ['• one\n• two', '1. one\n2. two', '```\nName   Role\n-----  --------\nAda    Engineer\nGrace  Admiral\n```', 'A harbour: <https://example.com/h.png>'].join('\n\n'));
});

test('Slack text escapes &, < and >', () => {
  assert.deepEqual(toChatMessages([{ type: 'paragraph', content: [text('a < b & c > d')] }], { flavor: 'slack' }), ['a &lt; b &amp; c &gt; d']);
});

const fences = (m) => m.split('\n').filter((l) => l.startsWith('```')).length;

test('Discord: a long doc splits into messages under 2000 characters, never inside a code fence', () => {
  const para = (i) => ({ type: 'paragraph', content: [text(Array.from({ length: 30 }, (_, k) => `word${i}x${k}`).join(' '))] });
  const log = Array.from({ length: 150 }, (_, i) => `line ${i} of the build log`);
  const doc = [...Array.from({ length: 12 }, (_, i) => para(i)), { type: 'code', value: log.join('\n') }, para(99)];
  const messages = toChatMessages(doc, { flavor: 'discord' });
  assert.equal(CHAT_LIMITS.discord, 2000);
  assert.ok(messages.length > 2, `${messages.length} messages`);
  for (const m of messages) {
    assert.ok(m.length <= 2000, `${m.length} characters`);
    assert.equal(fences(m) % 2, 0, `a fence left open: ${m.slice(0, 80)}`);
  }
  // Each paragraph whole in one message; every log line kept, in order.
  for (const p of doc.filter((b) => b.type === 'paragraph')) assert.ok(messages.some((m) => m.includes(p.content[0].value)));
  assert.deepEqual(messages.join('\n').split('\n').filter((l) => l.startsWith('line ')), log);
});

test('a paragraph longer than the limit splits at spaces, every word kept', () => {
  const words = Array.from({ length: 900 }, (_, i) => `tide${i}`);
  const messages = toChatMessages([{ type: 'paragraph', content: [text(words.join(' '))] }], { flavor: 'discord' });
  assert.ok(messages.length >= 3);
  for (const m of messages) assert.ok(m.length <= 2000);
  assert.deepEqual(messages.join(' ').split(/\s+/), words);
});

test('a flavor other than slack or discord is a TypeError; an empty doc gives []', () => {
  assert.throws(() => toChatMessages(DOC, { flavor: 'teams' }), /flavor must be 'slack' or 'discord'/);
  assert.throws(() => toChatMessages(DOC), TypeError);
  assert.deepEqual(toChatMessages([], { flavor: 'slack' }), []);
});
