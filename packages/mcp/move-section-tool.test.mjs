// The move_section tool: a section cut from one doc and placed in another, ids kept unique and links following it. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { callTool } from './tools.js';

const text = (value) => ({ type: 'text', value });
const linkTo = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const heading = (id, level, value) => ({ id, type: 'heading', level, content: [text(value)] });
const para = (id, ...content) => ({ id, type: 'paragraph', content });
const hrefs = (doc) => JSON.stringify(doc).match(/"href":"[^"]*"/g)?.map((h) => h.slice(8, -1)) ?? [];

const guide = () => ({
  title: 'Harbour guide',
  blocks: [
    heading('intro', 2, 'Intro'),
    para('lead', text('Read '), linkTo('#install', 'install'), text(' first, and '), linkTo('#use', 'use')),
    heading('install', 2, 'Install'),
    para('steps', text('Fetch it; then see '), linkTo('#use', 'use')),
    heading('use', 2, 'Use'),
    para('run', text('Run it.')),
  ],
});
const install = () => ({ title: 'Install', blocks: [heading('top', 1, 'Install'), para('steps', text('Older steps.'))] });
const faq = () => ({ title: 'FAQ', blocks: [para('ask', linkTo('./guide.json#install', 'install'), text(' and '), linkTo('./guide.json#use', 'use'))] });

const docsOf = (reply) => Object.fromEntries(reply.structuredContent.docs.map((d) => [d.name, d.doc]));

test('moving #install from guide to install.json moves the heading and its blocks, renames a clashing id and rewrites every link to it', async () => {
  const sent = [{ name: 'guide.json', doc: guide() }, { name: 'install.json', doc: install() }, { name: 'faq.json', doc: faq() }];
  const reply = await callTool({}, 'move_section', { docs: sent, from: 'guide.json', section: '#install', to: 'install.json' });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  const docs = docsOf(reply);
  assert.deepEqual(Object.keys(docs), ['guide.json', 'install.json', 'faq.json']);
  assert.deepEqual(docs['guide.json'].blocks.map((b) => b.id), ['intro', 'lead', 'use', 'run']);
  assert.deepEqual(docs['install.json'].blocks.map((b) => b.id), ['top', 'steps', 'install', 'steps-2']);
  assert.deepEqual(reply.structuredContent.renamed, [{ from: 'steps', to: 'steps-2', path: '/blocks/3/id' }]);
  assert.deepEqual(hrefs(docs['guide.json']), ['./install.json#install', '#use'], "guide's #install link follows the section; #use stays");
  assert.deepEqual(hrefs(docs['install.json']), ['./guide.json#use'], "the moved block's #use goes back to guide");
  assert.deepEqual(hrefs(docs['faq.json']), ['./install.json#install', './guide.json#use'], 'a third doc follows the moved section only');
  assert.deepEqual(reply.structuredContent.relinked, [
    { name: 'guide.json', path: '/blocks/1', from: '#install', to: './install.json#install' },
    { name: 'install.json', path: '/blocks/3', from: '#use', to: './guide.json#use' },
    { name: 'faq.json', path: '/blocks/0', from: './guide.json#install', to: './install.json#install' },
  ]);
  for (const doc of Object.values(docs)) assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(sent[0].doc, guide(), 'the docs sent are not changed');
});

test('links resolve by folder, a new to is added, and after places the section after the one it names', async () => {
  const sent = [{ name: 'docs/guide.json', doc: guide() }, { name: 'faq.json', doc: faq() }, { name: 'more.json', doc: { blocks: [para('m', linkTo('docs/guide.json#install', 'install'))] } }];
  const reply = await callTool({}, 'move_section', { docs: sent, from: 'docs/guide.json', section: 'install', to: 'setup/install.json' });
  const docs = docsOf(reply);
  assert.deepEqual(docs['setup/install.json'].blocks.map((b) => b.id), ['install', 'steps']);
  assert.deepEqual(hrefs(docs['docs/guide.json']), ['../setup/install.json#install', '#use']);
  assert.deepEqual(hrefs(docs['setup/install.json']), ['../docs/guide.json#use']);
  assert.deepEqual(hrefs(docs['faq.json']), ['./guide.json#install', './guide.json#use'], 'faq.json links to a guide.json beside it, which was not sent');
  assert.deepEqual(hrefs(docs['more.json']), ['./setup/install.json#install']);

  const placed = docsOf(await callTool({}, 'move_section', { docs: [{ name: 'guide.json', doc: guide() }, { name: 'install.json', doc: install() }], from: 'guide.json', section: '/blocks/4', to: 'install.json', after: 'top' }));
  assert.deepEqual(placed['install.json'].blocks.map((b) => b.id), ['top', 'steps', 'use', 'run'], 'after a heading is after its whole section');
});

test('an unknown section or after is InvalidParams naming the closest anchor, and a move that breaks a doc is refused with its errors', async () => {
  const docs = [{ name: 'guide.json', doc: guide() }, { name: 'install.json', doc: install() }];
  const invalid = (args, pattern) =>
    assert.rejects(callTool({}, 'move_section', { docs, from: 'guide.json', to: 'install.json', section: 'install', ...args }), (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message));
  await invalid({ section: '#instal' }, /section "#instal" names no heading or block; did you mean "install"\?/);
  await invalid({ section: 'lead' }, /"lead" is a block of type "paragraph", not a heading/);
  await invalid({ after: 'tpo' }, /after "tpo" names no heading or block; did you mean "top"\?/);
  await invalid({ from: 'gide.json' }, /from "gide.json" names no doc sent; did you mean "guide.json"\?/);
  await invalid({ to: 'guide.json' }, /to names the doc from names/);
  await invalid({ to: '../out.json' }, /to "..\/out.json" is not a relative .json path/);

  // A heading at level 9 reads as a level-2 section but does not validate: moved alone, it leaves b.json invalid.
  const broken = { blocks: [heading('install', 2, 'Install'), { id: 'bad', type: 'heading', level: 9, content: [text('Too deep')] }] };
  const reply = await callTool({}, 'move_section', { docs: [{ name: 'a.json', doc: broken }], from: 'a.json', section: 'bad', to: 'b.json' });
  assert.equal(reply.isError, true);
  assert.match(reply.structuredContent.error, /would leave b\.json invalid; nothing was moved/);
  assert.ok(reply.structuredContent.errors.every((e) => e.name === 'b.json' && typeof e.code === 'string'));
});
