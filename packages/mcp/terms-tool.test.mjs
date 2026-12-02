import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';
import { MAX_GROUPS } from './tools/terms.js';

// Synthetic docs.
const para = (text) => ({ type: 'paragraph', text });
const DOCS = [
  {
    name: 'a.json',
    doc: {
      blocks: [
        { type: 'heading', level: 1, text: 'Mail setup' },
        { type: 'paragraph', content: [{ type: 'text', value: 'Send an email to the team, then check the email log ' }, { type: 'text', value: 'Github', marks: ['code'] }, { type: 'text', value: '.' }] },
        para('Our e-mail rules live on GitHub.'),
      ],
    },
  },
  {
    name: 'b.json',
    doc: {
      blocks: [
        para('Reply by email or e-mail, both reach GitHub.'),
        { type: 'code', lang: 'sh', value: 'git push email Github' },
        para('See https://github.com/Github/email and write to e-mail@example.com today.'),
      ],
    },
  },
  { name: 'c.json', doc: [para('Open Github and GitHub pages, then email us by email.'), para('Our GitHub team reads it.')] },
];

const call = (args) => callTool({}, 'terms', args).then((r) => r.structuredContent);
const EMAIL = { winner: 'email', spellings: [{ spelling: 'email', count: 5, first: { name: 'a.json', path: '/blocks/1' } }, { spelling: 'e-mail', count: 2, first: { name: 'a.json', path: '/blocks/2' } }] };
const GITHUB = { winner: 'GitHub', spellings: [{ spelling: 'GitHub', count: 4, first: { name: 'a.json', path: '/blocks/2' } }, { spelling: 'Github', count: 1, first: { name: 'c.json', path: '/blocks/0' } }] };

test('terms groups the spellings used across docs, winner first, with counts and first places; code and addresses are left out', async () => {
  assert.deepEqual(await call({ docs: DOCS }), { groups: [EMAIL, GITHUB] });
});

test('min leaves out groups used fewer times in all', async () => {
  assert.deepEqual(await call({ docs: DOCS, min: 6 }), { groups: [EMAIL] });
  assert.deepEqual(await call({ docs: DOCS, min: 8 }), { groups: [] });
});

test('a capital that only starts a sentence is no variant; a capital that changes the word is', async () => {
  const doc = [para('Email is quick. We send email daily. GitHub hosts it. Github is a variant.')];
  assert.deepEqual(await call({ docs: [{ name: 'one.json', doc }] }), {
    groups: [{ winner: 'GitHub', spellings: [{ spelling: 'GitHub', count: 1, first: { name: 'one.json', path: '/blocks/0' } }, { spelling: 'Github', count: 1, first: { name: 'one.json', path: '/blocks/0' } }] }],
  });
});

test('a spelling written with a space joins its group, unless the two words mean something else', async () => {
  const doc = [para('Please log in here, then login there, or log-in.'), para('Sail every day on an everyday trip.')];
  const at = { name: 'one.json', path: '/blocks/0' };
  assert.deepEqual(await call({ docs: [{ name: 'one.json', doc }] }), {
    groups: [{ winner: 'log in', spellings: [{ spelling: 'log in', count: 1, first: at }, { spelling: 'login', count: 1, first: at }, { spelling: 'log-in', count: 1, first: at }] }],
  });
});

test(`at most ${MAX_GROUPS} groups, more counting the rest`, async () => {
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const words = Array.from({ length: MAX_GROUPS + 1 }, (_, i) => `zq${letters[Math.floor(i / 26)]}${letters[i % 26]}`);
  const reply = await call({ docs: [{ name: 'many.json', doc: [para(`So ${words.map((w) => `${w} Z${w.slice(1)}`).join(' ')}`)] }] });
  assert.equal(reply.groups.length, MAX_GROUPS);
  assert.equal(reply.more, 1);
});

test('a docs entry that is not { name, doc }, a name used twice or a bad min is InvalidParams naming it', async () => {
  const doc = [para('Water.')];
  for (const [args, pattern] of [
    [{ docs: [] }, /docs must hold 1 to 200/],
    [{ docs: [{ name: 'a.json', doc }, { name: 'a.json', doc }] }, /docs\[1\]\.name "a\.json" is a duplicate/],
    [{ docs: [{ name: 'a.json' }] }, /docs\[0\] must be \{ name, doc \}/],
    [{ docs: [{ name: 'a.json', doc: 'text' }] }, /docs\[0\]\.doc must be/],
    [{ docs: [{ name: 'a.json', doc }], min: 0 }, /min must be a whole number from 1/],
  ]) {
    await assert.rejects(callTool({}, 'terms', args), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams, e.message);
      assert.match(e.message, pattern);
      return true;
    });
  }
});
