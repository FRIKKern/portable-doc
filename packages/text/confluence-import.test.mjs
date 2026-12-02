import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { goldenBlocks } from './golden-reads.mjs';
import { fromConfluence, toConfluence } from './index.js';

const t = (value) => ({ type: 'text', value });

const PAGE = `<h1>Release plan</h1>
<p>See <ac:link><ri:page ri:content-title="Launch checklist" /><ac:plain-text-link-body><![CDATA[the checklist]]></ac:plain-text-link-body></ac:link> and <a href="https://example.com/x?a=1&amp;b=2">the site</a>, <strong>bold</strong> <code>npm ci</code>.</p>
<ac:structured-macro ac:name="info" ac:schema-version="1"><ac:parameter ac:name="title">Read first</ac:parameter><ac:rich-text-body><p>Freeze on Friday.</p><p>Ask in the channel.</p></ac:rich-text-body></ac:structured-macro>
<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">python</ac:parameter><ac:plain-text-body><![CDATA[if a < b:
    print("x & y")]]></ac:plain-text-body></ac:structured-macro>
<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">Details</ac:parameter><ac:rich-text-body><p>Hidden words.</p></ac:rich-text-body></ac:structured-macro>
<ac:task-list>
<ac:task><ac:task-id>1</ac:task-id><ac:task-status>complete</ac:task-status><ac:task-body>Write tests</ac:task-body></ac:task>
<ac:task><ac:task-id>2</ac:task-id><ac:task-status>incomplete</ac:task-status><ac:task-body><span>Ship it</span></ac:task-body></ac:task>
</ac:task-list>
<table><tbody><tr><th><p>Name</p></th><th><p>Cost</p></th></tr><tr><td><p>pen</p></td><td><p>2</p></td></tr></tbody></table>
<p><ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">ABC-1</ac:parameter></ac:structured-macro></p>
<ac:structured-macro ac:name="toc"><ac:parameter ac:name="maxLevel">3</ac:parameter></ac:structured-macro>
<ac:image ac:alt="Plan"><ri:attachment ri:filename="plan map.png" /></ac:image>
`;

test('a storage-format page imports as a valid doc: a titled info panel, python code, an expand, a task list, a table, a page link, a toc, an attachment and a jira notice', () => {
  const { doc, notices } = fromConfluence(PAGE);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Release plan')] },
    {
      type: 'paragraph',
      content: [
        t('See '),
        { type: 'wikilink', target: 'Launch checklist', children: [t('the checklist')] },
        t(' and '),
        { type: 'link', href: 'https://example.com/x?a=1&b=2', children: [t('the site')] },
        t(', '),
        { type: 'strong', children: [t('bold')] },
        t(' '),
        { type: 'code', value: 'npm ci' },
        t('.'),
      ],
    },
    { type: 'callout', tone: 'info', title: 'Read first', content: [t('Freeze on Friday.')], slots: { body: [{ type: 'paragraph', content: [t('Ask in the channel.')] }] } },
    { type: 'code', value: 'if a < b:\n    print("x & y")', lang: 'python' },
    { type: 'expandable', summary: 'Details', blocks: [{ type: 'paragraph', content: [t('Hidden words.')] }] },
    { type: 'list', ordered: false, task: true, items: [{ content: [t('Write tests')], checked: true }, { content: [t('Ship it')], checked: false }] },
    { type: 'table', head: [[t('Name')], [t('Cost')]], rows: [[[t('pen')], [t('2')]]] },
    { type: 'toc', depth: 3 },
    { type: 'image', src: './plan%20map.png', alt: 'Plan' },
  ]);
  assert.deepEqual(notices.map((n) => n.code), ['confluence_macro_kept_as_text', 'confluence_attachment_relative']);
  assert.match(notices[0].fix, /jira/);
  assert.equal(notices[0].line, 12);
});

test('a panel keeps its tone, an unknown macro its words once noticed, and broken markup never throws', () => {
  const tones = ['info', 'tip', 'note', 'warning', 'panel'].map((name) => fromConfluence(`<ac:structured-macro ac:name="${name}"><ac:rich-text-body><p>x</p></ac:rich-text-body></ac:structured-macro>`).doc.blocks[0].tone);
  assert.deepEqual(tones, ['info', 'success', 'warning', 'danger', 'info']);
  const body = '<ac:structured-macro ac:name="status-box"><ac:rich-text-body><p>kept words</p></ac:rich-text-body></ac:structured-macro>';
  const { doc, notices } = fromConfluence(body + body);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('kept words')] }, { type: 'paragraph', content: [t('kept words')] }]);
  assert.equal(notices.length, 1);
  for (const bad of ['', '<p>open <strong>never closed', '</p></p><![CDATA[x', '<a href="x>y', '<ul><li>'.repeat(200), 42]) assert.ok(validate(fromConfluence(bad).doc).ok);
});

// The block types toConfluence writes in a storage form of their own.
const TYPES = new Set(['heading', 'paragraph', 'list', 'table', 'code', 'equation', 'blockquote', 'callout', 'divider', 'expandable', 'image']);

test('every golden block toConfluence writes in its own form reads back as the same block type, alone and all on one page', () => {
  const golden = goldenBlocks(TYPES);
  assert.equal(new Set(golden.map((g) => g.block.type)).size, TYPES.size);
  for (const { file, block } of golden) {
    const { doc, notices } = fromConfluence(toConfluence([block]));
    assert.deepEqual(doc.blocks.map((b) => b.type), [block.type], file);
    assert.ok(validate(doc).ok, file);
    assert.deepEqual(notices, [], file);
  }
  const blocks = golden.map((g) => g.block);
  const { doc } = fromConfluence(toConfluence({ blocks }));
  assert.deepEqual(doc.blocks.map((b) => b.type), blocks.map((b) => b.type));
});
