// SPDX-License-Identifier: Apache-2.0
// MCP concat with tag builds the topic doc merge --by-tag writes: the same four synthetic docs, sent as
// { name, doc } entries and written as files, give the same doc both ways.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const t = (value) => ({ type: 'text', value });
const para = (id, value) => ({ type: 'paragraph', id, content: [t(value)] });
const head = (id, level, content) => ({ type: 'heading', id, level, content });
const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });

// Four docs: two tagged billing (one also ops), one with a #billing section, one with neither.
const DOCS = [
  { name: 'docs/1-invoices.json', doc: { title: 'Invoices', meta: { tags: ['billing'], date: '2026-03-01' }, blocks: [para('intro', 'How invoices go out.'), { type: 'paragraph', id: 'more', content: [t('See '), link('refunds', './2-refunds.json'), t('.')] }] } },
  { name: 'docs/2-refunds.json', doc: { title: 'Refunds', meta: { tags: ['billing', 'ops'], date: '2026-01-01' }, blocks: [para('intro', 'How refunds go back.')] } },
  {
    name: 'docs/3-faq.json',
    doc: {
      title: 'FAQ',
      blocks: [
        head('start', 2, [t('Getting started')]),
        para('start-text', 'Sign up first.'),
        head('pay', 2, [t('Paying '), { type: 'tag', name: 'billing' }]),
        para('intro', 'Cards and transfers.'),
        { type: 'paragraph', id: 'back', content: [t('Back to '), link('the start of this section', '#intro')] },
        head('help', 2, [t('Help')]),
        para('help-text', 'Write to us.'),
      ],
    },
  },
  { name: 'docs/4-team.json', doc: { title: 'Team', meta: { tags: ['people'] }, blocks: [para('team', 'Who we are.')] } },
];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'concat-tag-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.mkdirSync(path.join(dir, 'docs'));
for (const { name, doc } of DOCS) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));

async function merge(args) {
  let stderr = '';
  const io = { stdout: () => {}, stderr: (s) => void (stderr += s), readStdin: async () => '', stdinIsTTY: true };
  const out = path.join(dir, 'topic.json');
  const status = await main(['merge', path.join(dir, 'docs'), ...args, '-o', out], io);
  assert.equal(status, 0, stderr);
  return JSON.parse(fs.readFileSync(out, 'utf8'));
}

const concat = async (args) => {
  const reply = await callTool({}, 'concat', { docs: DOCS, ...args });
  assert.equal(reply.isError, undefined, reply.content?.[0]?.text);
  return reply.structuredContent;
};

test('concat with tag billing and sections gives the topic doc merge --by-tag billing --sections writes', async () => {
  const got = await concat({ tag: 'billing', sections: true });
  assert.deepEqual(got.doc, await merge(['--by-tag', 'billing', '--sections']));
  assert.deepEqual(validate(got.doc), { ok: true });
  assert.equal(got.doc.title, 'billing');
  assert.deepEqual(got.parts, ['docs/1-invoices.json', 'docs/2-refunds.json', 'docs/3-faq.json']);
  assert.deepEqual(got.doc.blocks[0].content, [t('Everything tagged #billing: 3 parts.')]);
  // A heading per source, linking back to it by name.
  const heads = got.doc.blocks.filter((b) => b.type === 'heading' && b.content[0].marks);
  assert.deepEqual(heads.map((b) => [b.content[0].value, b.content[0].marks[0].href]), [
    ['Invoices', './docs/1-invoices.json'],
    ['Refunds', './docs/2-refunds.json'],
    ['FAQ', './docs/3-faq.json'],
  ]);
  // intro is in all three parts: the later two are renamed, and the FAQ's own #intro link follows its block.
  assert.deepEqual(got.renamed.filter((r) => r.from === 'intro').map((r) => [r.name, r.to]), [['docs/2-refunds.json', 'intro-2'], ['docs/3-faq.json', 'intro-3']]);
  assert.equal(got.doc.blocks.find((b) => b.id === 'back').content[1].marks[0].href, '#intro-3');
  // Only the tagged section of the FAQ comes along; the team doc not at all.
  const ids = got.doc.blocks.map((b) => b.id);
  assert.ok(ids.includes('pay') && !ids.includes('start') && !ids.includes('help') && !ids.includes('team'));
});

test('concat with tag and by_date, no sections, takes the meta.tags docs oldest first, as merge --by-tag --by-date does', async () => {
  const got = await concat({ tag: 'billing', by_date: true });
  assert.deepEqual(got.doc, await merge(['--by-tag', 'billing', '--by-date']));
  assert.deepEqual(got.parts, ['docs/2-refunds.json', 'docs/1-invoices.json']);
});

test('a tag no doc carries gives an empty result with its message, not an error; a tag with its # is refused', async () => {
  assert.deepEqual(await concat({ tag: 'shipping', sections: true }), { doc: null, parts: [], renamed: [], relinked: [], message: 'no doc carries the tag shipping' });
  assert.match((await concat({ tag: 'shipping' })).message, /^no doc carries the tag shipping in meta\.tags; sections reads #tag headings too$/);
  await assert.rejects(callTool({}, 'concat', { docs: DOCS, tag: '#billing' }), /tag must be a tag, without its #/);
});
