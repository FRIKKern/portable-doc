// The terms tool groups the spellings that disagree across the docs sent, as terms --suggest does for files.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';

const p = (text) => ({ type: 'paragraph', text });
const terms = async (args) => (await callTool({}, 'terms', args)).structuredContent;

// email 5 times (once as Email opening a sentence) and e-mail twice, GitHub 4 times and Github once; code is not read.
const docs = [
  { name: 'a.json', doc: { blocks: [p('Send an email to the harbour.'), p('Our code lives on GitHub and GitHub runs the checks.'), { type: 'code', lang: 'sh', value: 'e-mail Github e-mail' }] } },
  { name: 'b.json', doc: [p('Read the e-mail first. Email the crew after.'), p('Mirror it to GitHub, not Github.')] },
  { name: 'c.json', doc: { blocks: [p('One email and another email.'), p('The e-mail came late, and the email too.'), p('GitHub again.')] } },
];

const email = {
  winner: 'email',
  spellings: [
    { spelling: 'email', count: 5, first: { name: 'a.json', path: '/blocks/0' } },
    { spelling: 'e-mail', count: 2, first: { name: 'b.json', path: '/blocks/0' } },
  ],
};
const github = {
  winner: 'GitHub',
  spellings: [
    { spelling: 'GitHub', count: 4, first: { name: 'a.json', path: '/blocks/1' } },
    { spelling: 'Github', count: 1, first: { name: 'b.json', path: '/blocks/1' } },
  ],
};

test('terms gives each group of spellings across the docs, winner and most used first, with counts and first places', async () => {
  assert.deepEqual(await terms({ docs }), { groups: [email, github] });
});

test('a capitalised word at a sentence start is not a variant; a capital mid-sentence is', async () => {
  assert.deepEqual(await terms({ docs: [{ name: 'a', doc: [p('Email the crew. Then email the harbour.'), { type: 'heading', level: 2, text: 'Email rules' }] }] }), { groups: [] });
  const mid = await terms({ docs: [{ name: 'a', doc: [p('Send an email and an Email to the harbour.')] }] });
  assert.deepEqual(mid.groups.map((g) => g.spellings.map((s) => `${s.count} ${s.spelling}`)), [['1 email', '1 Email']]);
});

test('min drops the groups with fewer uses in all', async () => {
  assert.deepEqual(await terms({ docs, min: 6 }), { groups: [email] });
  assert.deepEqual(await terms({ docs, min: 8 }), { groups: [] });
});

test('a bad min, a name used twice, a doc that is not one or too many docs is InvalidParams naming it', async () => {
  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(terms({ docs, min: 1 }), invalid(/^.*min must be a whole number from 2/));
  await assert.rejects(terms({ docs: [docs[0], { ...docs[1], name: 'a.json' }] }), invalid(/docs\[1\]\.name "a\.json" is already the name/));
  await assert.rejects(terms({ docs: [{ name: 'x', doc: 'text' }] }), invalid(/docs\[0\]\.doc must be/));
  await assert.rejects(terms({ docs: [] }), invalid(/1 to 200/));
  await assert.rejects(terms({ docs: Array.from({ length: 201 }, (_, i) => ({ name: `d${i}`, doc: [] })) }), invalid(/1 to 200/));
});
