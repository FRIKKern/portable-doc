import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toChatMessages } from './index.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const link = (words, href) => text(words, [{ type: 'link', href }]);
const fences = (message) => message.split('\n').filter((l) => /^`{3,}/.test(l)).length;

test('slack writes mrkdwn: bold headings, <url|words> links, bullets, numbers, a table in a fence, an image as alt and address', () => {
  const doc = {
    blocks: [
      { type: 'heading', level: 1, text: 'Release 2.0' },
      { type: 'paragraph', content: [text('Read '), link('the notes', 'https://example.com/notes'), text(' & '), text('ship', ['bold']), text(' '), text('now', ['italic']), text(' '), text('old', ['strike'])] },
      { type: 'list', items: [{ content: [text('first')] }, { content: [text('second')] }] },
      { type: 'ordered-list', items: [{ content: [text('step one')] }, { content: [text('step two')] }] },
      { type: 'table', head: ['Name', 'Role'], rows: [['Ada', 'Engineer'], ['Grace', 'Admiral']] },
      { type: 'image', src: 'https://example.com/a.png', alt: 'A chart' },
    ],
  };
  assert.deepEqual(toChatMessages(doc, { flavor: 'slack' }), [
    [
      '*Release 2.0*',
      'Read <https://example.com/notes|the notes> &amp; *ship* _now_ ~old~',
      '• first\n• second',
      '1. step one\n2. step two',
      '```\nName   Role\n-----  --------\nAda    Engineer\nGrace  Admiral\n```',
      'A chart <https://example.com/a.png>',
    ].join('\n\n'),
  ]);
});

test('discord writes Markdown: bold headings, masked links, a code fence with its language, marks escaped in words', () => {
  const doc = [
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', content: [text('See '), link('the notes', 'https://example.com/notes'), text(' for my_var')] },
    { type: 'code', lang: 'sh', value: 'npm i\n' },
  ];
  assert.deepEqual(toChatMessages(doc, { flavor: 'discord' }), ['**Install**\n\nSee [the notes](<https://example.com/notes>) for my\\_var\n\n```sh\nnpm i\n```']);
});

test('a link to anything but http, https or mailto keeps its words and no address', () => {
  const doc = [{ type: 'paragraph', content: [link('go', 'javascript:alert(1)')] }];
  assert.deepEqual(toChatMessages(doc, { flavor: 'slack' }), ['go']);
  assert.deepEqual(toChatMessages(doc, { flavor: 'discord' }), ['go']);
});

test('a long doc splits into Discord messages under 2000 characters and Slack under 4000, no fence cut', () => {
  const para = (i) => ({ type: 'paragraph', text: `Paragraph ${i} tells the harbour crew where the boats are moored tonight.` });
  const source = Array.from({ length: 300 }, (_, i) => `console.log('line ${i}');`).join('\n');
  const doc = [...Array.from({ length: 40 }, (_, i) => para(i)), { type: 'code', lang: 'js', value: source }, ...Array.from({ length: 40 }, (_, i) => para(40 + i))];
  for (const [flavor, max] of [['discord', 2000], ['slack', 4000]]) {
    const messages = toChatMessages(doc, { flavor });
    assert.ok(messages.length > 2, `${flavor} splits`);
    for (const m of messages) {
      assert.ok(m.length <= max, `${flavor}: a message of ${m.length}`);
      assert.equal(fences(m) % 2, 0, `${flavor}: every fence opened in a message is closed in it`);
    }
    const all = messages.join('\n');
    for (let i = 0; i < 80; i++) assert.ok(all.includes(`Paragraph ${i} tells`), `${flavor}: paragraph ${i}`);
    for (let i = 0; i < 300; i++) assert.ok(all.includes(`console.log('line ${i}');`), `${flavor}: code line ${i}`);
    // Blocks are kept whole: no paragraph is split across two messages.
    for (const m of messages) for (const p of m.split('\n\n')) if (p.startsWith('Paragraph')) assert.match(p, /moored tonight\.$/);
  }
});

test('another flavor throws; an empty or odd doc gives no message', () => {
  assert.throws(() => toChatMessages([], { flavor: 'teams' }), TypeError);
  assert.throws(() => toChatMessages([]), TypeError);
  for (const odd of [[], null, 'text', { blocks: 'no' }, [null, 3, { type: 'paragraph' }]]) assert.deepEqual(toChatMessages(odd, { flavor: 'discord' }), []);
});
