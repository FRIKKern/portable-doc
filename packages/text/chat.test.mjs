// toChatMessages: a doc as Slack mrkdwn or Discord Markdown, split into messages under each
// platform's limit, between blocks, and never inside a code fence.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHAT_LIMITS, toChatMessages } from './index.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const LINKED = { type: 'paragraph', content: [t('Read '), t('the guide', [{ type: 'link', href: 'https://example.com/guide' }]), t(' now.')] };
const slack = (doc) => toChatMessages(doc, { flavor: 'slack' });
const discord = (doc) => toChatMessages(doc, { flavor: 'discord' });
const fences = (m) => m.split('\n').filter((l) => /^(?:> ?)*[ \t]*```/.test(l)).length;

test('the limits are Slack 4000 and Discord 2000 characters', () => {
  assert.deepEqual({ ...CHAT_LIMITS }, { slack: 4000, discord: 2000 });
});

test('a link becomes <url|words> for Slack, and marks become *bold*, _italic_, ~strike~', () => {
  const marked = { type: 'paragraph', content: [t('ship', ['bold']), t(' '), t('it', ['italic']), t(' '), t('not this', ['strike']), t(' and run '), t('a<b', ['code'])] };
  assert.deepEqual(slack([LINKED, marked]), ['Read <https://example.com/guide|the guide> now.\n\n*ship* _it_ ~not this~ and run `a&lt;b`']);
});

test('Slack escapes &, < and >, and a heading is a bold line in both', () => {
  const doc = [{ type: 'heading', level: 1, text: 'Release notes' }, { type: 'paragraph', text: 'Tom & Jerry <3 >' }];
  assert.deepEqual(slack(doc), ['*Release notes*\n\nTom &amp; Jerry &lt;3 &gt;']);
  assert.equal(discord(doc)[0].split('\n')[0], '**Release notes**');
});

test('Discord keeps a Markdown link', () => {
  assert.match(discord([LINKED])[0], /^Read \[the guide\]\(https:\/\/example\.com\/guide\) now\.$/);
});

test('lists keep bullets and numbers, nested ones indented', () => {
  const nested = { type: 'list', ordered: true, items: [{ content: [t('a')] }, { content: [t('b')] }] };
  const doc = [{ type: 'list', items: [{ content: [t('one')] }, { content: [t('two')], children: [nested] }] }, { type: 'list', ordered: true, start: 3, items: [{ content: [t('x')] }, { content: [t('y')] }] }];
  assert.deepEqual(slack(doc), ['• one\n• two\n    1. a\n    2. b\n\n3. x\n4. y']);
  assert.match(discord(doc)[0], /^- one\n- two\n/m);
});

test('code keeps its fence, a table is aligned text in a fence, an image its alt and address', () => {
  const code = { type: 'code', lang: 'js', value: 'if (a < b) {\n  go();\n}' };
  const table = { type: 'table', head: [[t('Name')], [t('Size')]], rows: [[[t('core')], [t('12')]], [[t('editor')], [t('140')]]] };
  const image = { type: 'image', src: 'https://example.com/logo.png', alt: 'Our logo' };
  const grid = '```\nName    Size\n------  ----\ncore    12\neditor  140\n```';
  assert.deepEqual(slack([code, table, image]), [`\`\`\`\nif (a &lt; b) {\n  go();\n}\n\`\`\`\n\n${grid}\n\nOur logo <https://example.com/logo.png>`]);
  assert.deepEqual(discord([code, table, image]), [`\`\`\`js\nif (a < b) {\n  go();\n}\n\`\`\`\n\n${grid}\n\nOur logo https://example.com/logo.png`]);
});

test('a long doc splits into Discord messages under 2000 characters, never inside a code fence', () => {
  const words = Array(30).fill('word').join(' ');
  const paras = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} ${words}`);
  const lines = Array.from({ length: 250 }, (_, i) => `line ${i} of the long listing`);
  const doc = [...paras.slice(0, 20).map((text) => ({ type: 'paragraph', text })), { type: 'code', value: lines.join('\n') }, ...paras.slice(20).map((text) => ({ type: 'paragraph', text }))];
  const messages = discord(doc);
  assert.ok(messages.length > 4, `${messages.length} messages`);
  for (const m of messages) {
    assert.ok(m.length <= 2000, `${m.length} characters`);
    assert.equal(fences(m) % 2, 0, `an open fence in ${JSON.stringify(m.slice(0, 80))}`);
  }
  // Each paragraph whole in one message, and every code line once, in order.
  for (const p of paras) assert.ok(messages.some((m) => m.includes(p)), p);
  assert.deepEqual(messages.join('\n').match(/^line \d+ of the long listing$/gm), lines);
});

test('Slack messages stay under 4000 characters, and one line too long for a message is cut inside it', () => {
  const words = Array(30).fill('word').join(' ');
  const messages = slack(Array.from({ length: 60 }, (_, i) => ({ type: 'paragraph', text: `Paragraph ${i} ${words}` })));
  assert.ok(messages.length >= 3);
  for (const m of messages) assert.ok(m.length <= 4000, `${m.length} characters`);
  const line = Array(900).fill('abcd').join(' ');
  const cut = discord([{ type: 'paragraph', text: line }]);
  assert.deepEqual(cut.map((m) => m.length), [2000, 2000, 499]);
  assert.equal(cut.join(''), line);
});

test('an empty doc is no message; a missing or unknown flavor is a TypeError', () => {
  assert.deepEqual(slack([]), []);
  assert.deepEqual(discord({ blocks: [] }), []);
  for (const options of [undefined, {}, { flavor: 'teams' }, { flavor: 'toString' }]) {
    assert.throws(() => toChatMessages([LINKED], options), { name: 'TypeError', message: "toChatMessages: flavor must be 'slack' or 'discord'" });
  }
});
