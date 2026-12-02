// The terms tool: spellings that disagree across the docs sent, grouped, with counts and first
// places, the most used first. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';
import { MAX_GROUPS, MAX_TERMS_DOCS } from './tools/terms.js';

const para = (id, text) => ({ id, type: 'paragraph', text });
const DOCS = [
  { name: 'visits.json', doc: { blocks: [para('a1', 'Send an email to the office and read the notes on GitHub.'), para('a2', 'We answer each e-mail within a day.')] } },
  {
    name: 'setup.json',
    doc: {
      blocks: [
        para('b1', 'Open GitHub and add your email to the list.'),
        { id: 'b2', type: 'code', lang: 'sh', value: 'e-mail Github e-mail Github' },
        para('b3', 'The email address goes on Github too.'),
      ],
    },
  },
  { name: 'harbour.json', doc: [para('c1', 'Each email we get is read; an e-mail from GitHub is read first.'), para('c2', 'Find the email form on GitHub.')] },
];

const call = (args) => callTool({}, 'terms', args).then((r) => r.structuredContent);
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('terms is listed, local, read-only and idempotent, and takes docs and min', () => {
  const tool = TOOLS.find((t) => t.name === 'terms');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['docs', 'min']);
  assert.deepEqual(tool.inputSchema.required, ['docs']);
});

test('email five times beside e-mail twice, and GitHub four times beside Github once, give two groups, winner first, with counts and first places', async () => {
  const { groups, more } = await call({ docs: DOCS });
  assert.equal(more, undefined);
  assert.deepEqual(groups, [
    {
      winner: 'email',
      spellings: [
        { spelling: 'email', count: 5, first: { name: 'visits.json', path: '/blocks/0' } },
        { spelling: 'e-mail', count: 2, first: { name: 'visits.json', path: '/blocks/1' } },
      ],
    },
    {
      winner: 'GitHub',
      spellings: [
        { spelling: 'GitHub', count: 4, first: { name: 'visits.json', path: '/blocks/0' } },
        { spelling: 'Github', count: 1, first: { name: 'setup.json', path: '/blocks/2' } },
      ],
    },
  ]);
});

test('min 6 drops the GitHub group, used five times in all', async () => {
  const { groups } = await call({ docs: DOCS, min: 6 });
  assert.deepEqual(groups.map((g) => g.winner), ['email']);
  assert.deepEqual(await call({ docs: DOCS, min: 2 }), await call({ docs: DOCS }));
});

test('a capital at a sentence start is not a variant', async () => {
  const docs = [{ name: 'a.json', doc: [para('a', 'Email the office. Email is read daily.'), para('b', 'We read each email at noon.')] }];
  assert.deepEqual(await call({ docs, min: 1 }), { groups: [] });
  const mid = [{ name: 'a.json', doc: [para('a', 'We read each Email at noon.'), para('b', 'We read each email at noon.')] }];
  assert.deepEqual((await call({ docs: mid })).groups.map((g) => g.spellings.map((s) => s.spelling)), [['Email', 'email']], 'a capital inside a sentence still is');
});

test('login, log-in and log in meet in one group', async () => {
  const docs = [{ name: 'a.json', doc: [para('a', 'Use the login page. Find the log-in link, then log in.'), para('b', 'The login form opens.')] }];
  const { groups } = await call({ docs });
  assert.deepEqual(groups.map((g) => g.spellings.map((s) => [s.spelling, s.count])), [[['login', 2], ['log-in', 1], ['log in', 1]]]);
});

test(`at most ${MAX_GROUPS} groups, with more counting the rest`, async () => {
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const stems = [];
  for (const a of letters) for (const b of letters) stems.push(`q${a}${b}`);
  const text = stems.slice(0, MAX_GROUPS + 1).map((s) => `${s}x ${s}-x`).join(', ');
  const { groups, more } = await call({ docs: [{ name: 'a.json', doc: [para('a', `we list ${text}.`)] }] });
  assert.equal(groups.length, MAX_GROUPS);
  assert.equal(more, 1);
});

test('a bad docs list or min is InvalidParams naming it', async () => {
  const doc = [para('a', 'Pack water.')];
  await assert.rejects(callTool({}, 'terms', { docs: [] }), invalid(/docs must be an array of 1 to 200/));
  await assert.rejects(callTool({}, 'terms', { docs: Array.from({ length: MAX_TERMS_DOCS + 1 }, (_, i) => ({ name: `${i}.json`, doc })) }), invalid(/docs must be an array of 1 to 200/));
  await assert.rejects(callTool({}, 'terms', { docs: [{ name: 'a.json', doc }, { name: 'a.json', doc }] }), invalid(/docs\[1\]\.name "a\.json" is already the name/));
  await assert.rejects(callTool({}, 'terms', { docs: [{ name: 'a.json', doc: 'Pack water.' }] }), invalid(/docs\[0\]\.doc must be an object with a blocks array/));
  await assert.rejects(callTool({}, 'terms', { docs: [{ name: 'a.json', doc, extra: 1 }] }), invalid(/docs\[0\] takes no key "extra"/));
  for (const min of [0, 1.5, '2']) await assert.rejects(callTool({}, 'terms', { docs: [{ name: 'a.json', doc }], min }), invalid(/min must be a whole number from 1/));
});
