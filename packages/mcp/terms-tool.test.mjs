// SPDX-License-Identifier: Apache-2.0
// The terms tool groups the spellings that disagree across the docs it is sent, as
// portable-doc terms --suggest does for files. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';

const p = (text) => ({ type: 'paragraph', text });
const terms = async (args) => (await callTool({}, 'terms', args)).structuredContent;

// email five times and e-mail twice, GitHub four times and Github once; the code block is not read.
const docs = [
  { name: 'a.json', doc: { blocks: [p('Send an email to the harbour, then email the crew.'), p('Our code lives on GitHub and GitHub runs the checks.'), { type: 'code', lang: 'sh', value: 'e-mail Github' }] } },
  { name: 'b.json', doc: { blocks: [p('One email and two email lists.'), p('Read the e-mail first.')] } },
  { name: 'c.json', doc: [p('Mirror it to GitHub, not Github, and GitHub again.'), p('The e-mail came late; a third email too.')] },
];

test('terms groups the spellings across docs with counts and first places, the winner first', async () => {
  assert.deepEqual(await terms({ docs }), {
    groups: [
      {
        winner: 'email',
        spellings: [
          { spelling: 'email', count: 5, first: { name: 'a.json', path: '/blocks/0' } },
          { spelling: 'e-mail', count: 2, first: { name: 'b.json', path: '/blocks/1' } },
        ],
      },
      {
        winner: 'GitHub',
        spellings: [
          { spelling: 'GitHub', count: 4, first: { name: 'a.json', path: '/blocks/1' } },
          { spelling: 'Github', count: 1, first: { name: 'c.json', path: '/blocks/0' } },
        ],
      },
    ],
  });
});

test('min hides groups with fewer uses: min 6 drops the GitHub group', async () => {
  assert.deepEqual((await terms({ docs, min: 6 })).groups.map((g) => g.winner), ['email']);
});

test('a capitalised word at a sentence start is not a variant; a capital mid-sentence is', async () => {
  const start = [p('Email the crew. Then email the harbour.'), { type: 'heading', level: 2, text: 'Email rules' }, p('Read it: Email is slow.')];
  assert.deepEqual(await terms({ docs: [{ name: 'a.json', doc: start }] }), { groups: [] });
  const mid = await terms({ docs: [{ name: 'a.json', doc: [p('Send an email and an Email to the harbour.')] }] });
  assert.deepEqual(mid.groups.map((g) => g.spellings.map((s) => `${s.count} ${s.spelling}`)), [['1 email', '1 Email']]);
});

test('a name used twice, an entry that is not { name, doc } and a min under 2 are InvalidParams naming them', async () => {
  const refused = (args, what) => assert.rejects(callTool({}, 'terms', args), (e) => e.code === ErrorCode.InvalidParams && e.message.includes(what), what);
  await refused({ docs: [docs[0], { ...docs[1], name: 'a.json' }] }, 'docs[1].name');
  await refused({ docs: [{ name: 'a.json' }] }, 'docs[0]');
  await refused({ docs: [{ name: 'a.json', doc: { blocks: [] }, path: 'x' }] }, 'docs[0]');
  await refused({ docs, min: 1 }, 'min');
  await refused({ docs: [] }, 'docs');
});
