// SPDX-License-Identifier: Apache-2.0
// fromConfluence and readConfluence: Confluence storage format as blocks that pass validate, and
// what toConfluence writes read back to the same blocks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromConfluence, readConfluence, toConfluence } from './index.js';

const t = (value) => ({ type: 'text', value });
const valid = (blocks) => {
  const r = validate({ blocks });
  assert.ok(r.ok, JSON.stringify(r.errors, null, 1));
};

const PAGE = `<h1>Release plan</h1>
<ac:structured-macro ac:name="info" ac:schema-version="1"><ac:parameter ac:name="title">Read first</ac:parameter><ac:rich-text-body><p>Freeze on <strong>Friday</strong>.</p><p>Ask in the channel.</p></ac:rich-text-body></ac:structured-macro>
<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">python</ac:parameter><ac:plain-text-body><![CDATA[if a < b and c > d:
    print("<ok> & done")]]></ac:plain-text-body></ac:structured-macro>
<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">Old notes</ac:parameter><ac:rich-text-body><p>Kept for later.</p></ac:rich-text-body></ac:structured-macro>
<ac:task-list>
<ac:task><ac:task-id>1</ac:task-id><ac:task-status>complete</ac:task-status><ac:task-body>Write tests</ac:task-body></ac:task>
<ac:task><ac:task-id>2</ac:task-id><ac:task-status>incomplete</ac:task-status><ac:task-body><span>Ship</span></ac:task-body></ac:task>
</ac:task-list>
<table><colgroup><col /><col /></colgroup><tbody><tr><th><p>Name</p></th><th><p>Cost</p></th></tr><tr><td><p>pen</p></td><td>2</td></tr></tbody></table>
<p>See <ac:link><ri:page ri:content-title="Launch checklist" /><ac:plain-text-link-body><![CDATA[the checklist]]></ac:plain-text-link-body></ac:link> and <a href="https://example.com/x">the site</a>.</p>
<ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">REL-12</ac:parameter></ac:structured-macro>
<ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">REL-13</ac:parameter></ac:structured-macro>
<ac:structured-macro ac:name="toc"><ac:parameter ac:name="maxLevel">3</ac:parameter></ac:structured-macro>
`;

test('a storage-format page reads as a valid doc: an info panel with its title, python code, an expand, a task list, a table with a head row, a page link and a toc; a jira macro is one notice', () => {
  const { blocks, notices } = readConfluence(PAGE);
  valid(blocks);
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Release plan')] },
    { type: 'callout', tone: 'info', title: 'Read first', content: [t('Freeze on '), { type: 'strong', children: [t('Friday')] }, t('.')], slots: { body: [{ type: 'paragraph', content: [t('Ask in the channel.')] }] } },
    { type: 'code', value: 'if a < b and c > d:\n    print("<ok> & done")', lang: 'python' },
    { type: 'expandable', summary: 'Old notes', blocks: [{ type: 'paragraph', content: [t('Kept for later.')] }] },
    { type: 'list', ordered: false, task: true, items: [{ content: [t('Write tests')], checked: true }, { content: [t('Ship')], checked: false }] },
    { type: 'table', head: [[t('Name')], [t('Cost')]], rows: [[[t('pen')], [t('2')]]] },
    { type: 'paragraph', content: [t('See '), { type: 'wikilink', target: 'Launch checklist', children: [t('the checklist')] }, t(' and '), { type: 'link', href: 'https://example.com/x', children: [t('the site')] }, t('.')] },
    { type: 'toc', depth: 3 },
  ]);
  const line = PAGE.split('\n').findIndex((l) => l.includes('"jira"')) + 1;
  assert.deepEqual(notices, [{ code: 'confluence_macro_kept_as_text', path: '/blocks', line, macro: 'jira', fix: "the jira macro has no PortableDoc form; only its body's words were kept" }]);
});

test("an attached image is a relative path with one notice, a url image keeps its address, a page link with no body is labelled by its title, and an unknown macro keeps its body's words", () => {
  const { blocks, notices } = readConfluence(
    '<ac:image ac:alt="Map" ac:width="300"><ri:attachment ri:filename="harbour map.png" /></ac:image><p><ac:image><ri:url ri:value="https://example.com/a.png" /></ac:image></p>' +
      '<p><ac:link><ri:page ri:content-title="Home" /></ac:link></p><ac:structured-macro ac:name="section"><ac:rich-text-body><p>Kept words</p></ac:rich-text-body></ac:structured-macro>',
  );
  valid(blocks);
  assert.deepEqual(blocks, [
    { type: 'image', src: './harbour%20map.png', alt: 'Map', width: 300 },
    { type: 'image', src: 'https://example.com/a.png' },
    { type: 'paragraph', content: [{ type: 'wikilink', target: 'Home', children: [t('Home')] }] },
    { type: 'paragraph', content: [t('Kept words')] },
  ]);
  assert.deepEqual(notices.map((n) => [n.code, n.line, n.count ?? n.macro]), [['confluence_macro_kept_as_text', 1, 'section'], ['confluence_attachment_kept_as_path', 1, 1]]);
});

test('what toConfluence writes reads back to the same blocks', () => {
  const doc = [
    { type: 'heading', level: 2, content: [t('Ship & check')] },
    { type: 'paragraph', content: [t('Read '), { type: 'link', href: 'https://example.com/a?x=1&y=2', children: [t('the guide')] }, t(' and '), { type: 'strong', children: [t('<this>')] }, t(' in '), { type: 'code', value: 'x < y' }] },
    { type: 'callout', tone: 'warning', title: 'Before you deploy', content: [t('Back up first.')], slots: { body: [{ type: 'paragraph', content: [t('Then run it.')] }] } },
    { type: 'callout', tone: 'danger', content: [t('Never on Fridays.')] },
    { type: 'code', lang: 'python', value: 'x = "a]]>b"\nprint(x)' },
    { type: 'expandable', summary: 'More detail', blocks: [{ type: 'paragraph', content: [t('Hidden words.')] }] },
    { type: 'list', ordered: false, task: true, items: [{ content: [t('Write tests')], checked: true }, { content: [t('Ship')], checked: false }] },
    { type: 'table', head: [[t('Name')], [t('Cost')]], rows: [[[t('pen')], [t('2')]]] },
    { type: 'list', ordered: true, start: 3, items: [{ content: [t('three')], children: [{ type: 'list', ordered: false, items: [[t('a & b')]] }] }, [t('four')]] },
    { type: 'blockquote', content: [t('Said once.')], cite: 'Ada' },
    { type: 'divider' },
    { type: 'image', src: 'https://example.com/map.png', alt: 'A map' },
  ];
  const back = fromConfluence(toConfluence(doc));
  valid(back);
  assert.deepEqual(back, doc);
});

// Each golden block whose type has a storage form, and the block types its storage form reads back as.
const READS_AS = {
  heading: ['heading'], paragraph: ['paragraph'], ingress: ['paragraph'], eyebrow: ['paragraph'], list: ['list'], callout: ['callout'], code: ['code'],
  equation: ['code'], expandable: ['expandable'], image: ['image'], table: ['table'], divider: ['divider'], blockquote: ['blockquote'],
  pullquote: ['blockquote'], figure: ['paragraph', 'paragraph'],
};

test('every golden written by toConfluence reads back valid, and each with a storage form as the same block types', () => {
  const dir = new URL('../../goldens/blocks/', import.meta.url);
  const checked = new Set();
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.golden.json'))) {
    const { input } = JSON.parse(fs.readFileSync(new URL(file, dir), 'utf8'));
    const back = fromConfluence(toConfluence([input]));
    valid(back);
    if (!Object.hasOwn(READS_AS, input.type)) continue;
    assert.deepEqual(back.map((b) => b.type), READS_AS[input.type], file);
    checked.add(input.type);
  }
  assert.deepEqual([...checked].sort(), Object.keys(READS_AS).sort(), 'each type is in the goldens');
});

test('never throws: broken, unclosed and deeply nested storage reads as valid blocks', () => {
  for (const xml of ['<p>a <strong>b', '<ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[x', '<p a="b>c</p>', '1 < 2 &amp; 3', null, '<div>'.repeat(200) + 'deep']) valid(fromConfluence(xml));
});
