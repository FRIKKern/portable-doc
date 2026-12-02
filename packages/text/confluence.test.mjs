import assert from 'node:assert/strict';
import { test } from 'node:test';
// jsdom is the repo's HTML parser; its DOMParser reads XML with namespaces too.
import { JSDOM } from 'jsdom';
import { toConfluence } from './index.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const AC = 'http://atlassian.com/content';
const RI = 'http://atlassian.com/resource/identifier';

/** The storage XHTML read as XML inside a root that declares the ac and ri namespaces. */
function parse(xml) {
  const { DOMParser } = new JSDOM('').window;
  const doc = new DOMParser().parseFromString(`<root xmlns:ac="${AC}" xmlns:ri="${RI}">${xml}</root>`, 'application/xml');
  assert.equal(doc.getElementsByTagName('parsererror').length, 0, 'parses as XML');
  return doc;
}

const DOC = {
  title: 'Release notes',
  blocks: [
    { type: 'heading', level: 2, content: [t('Ship & check')] },
    { type: 'paragraph', content: [t('Read '), t('the guide', [{ type: 'link', href: 'https://example.com/a?x=1&y=2' }]), t(' and '), t('<this>', ['strong']), t(' in '), t('x < y', [{ type: 'code' }])] },
    { type: 'callout', tone: 'warning', title: 'Before you deploy', content: [t('Back up first.')], slots: { body: [{ type: 'paragraph', text: 'Then run it.' }] } },
    { type: 'callout', tone: 'danger', content: [t('Never on Fridays.')] },
    { type: 'code', lang: 'py', value: 'x = "a]]>b"\nprint(x)\n' },
    { type: 'expandable', summary: 'More detail', blocks: [{ type: 'paragraph', text: 'Hidden words.' }] },
    { type: 'list', task: true, items: [{ content: [t('Write tests')], checked: true }, { content: [t('Ship')] }] },
    { type: 'table', head: [[t('Name')], [t('Cost')]], rows: [[[t('pen')], [t('2')]]] },
  ],
};

const STORAGE = `<h2>Ship &amp; check</h2>
<p>Read <a href="https://example.com/a?x=1&amp;y=2">the guide</a> and <strong>&lt;this&gt;</strong> in <code>x &lt; y</code></p>
<ac:structured-macro ac:name="note"><ac:parameter ac:name="title">Before you deploy</ac:parameter><ac:rich-text-body><p>Back up first.</p><p>Then run it.</p></ac:rich-text-body></ac:structured-macro>
<ac:structured-macro ac:name="warning"><ac:rich-text-body><p>Never on Fridays.</p></ac:rich-text-body></ac:structured-macro>
<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">python</ac:parameter><ac:plain-text-body><![CDATA[x = "a]]]]><![CDATA[>b"
print(x)]]></ac:plain-text-body></ac:structured-macro>
<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">More detail</ac:parameter><ac:rich-text-body><p>Hidden words.</p></ac:rich-text-body></ac:structured-macro>
<ac:task-list><ac:task><ac:task-status>complete</ac:task-status><ac:task-body>Write tests</ac:task-body></ac:task><ac:task><ac:task-status>incomplete</ac:task-status><ac:task-body>Ship</ac:task-body></ac:task></ac:task-list>
<table><tbody><tr><th>Name</th><th>Cost</th></tr><tr><td>pen</td><td>2</td></tr></tbody></table>
`;

test('a doc writes as Confluence storage format: a warning callout with its title, python code holding ]]>, an expandable, a task list and a table', () => {
  const out = toConfluence(DOC);
  assert.equal(out, STORAGE);
  const xml = parse(out);
  const macros = [...xml.getElementsByTagNameNS(AC, 'structured-macro')].map((m) => m.getAttributeNS(AC, 'name'));
  assert.deepEqual(macros, ['note', 'warning', 'code', 'expand']);
  // The CDATA sections read back as the source as written, ]]> and all.
  assert.equal(xml.getElementsByTagNameNS(AC, 'plain-text-body')[0].textContent, 'x = "a]]>b"\nprint(x)');
  assert.equal(xml.getElementsByTagNameNS(AC, 'task').length, 2);
});

test('an ordered list keeps its start, an equation is code in latex, an image is ac:image, and a block with no storage form is its plain text', () => {
  const out = toConfluence([
    { type: 'list', ordered: true, start: 3, items: [{ content: [t('three')], children: [{ type: 'list', items: [[t('a & b')]] }] }, [t('four')]] },
    { type: 'equation', display: true, tex: 'E = mc^2 < x' },
    { type: 'image', src: 'https://example.com/map.png', alt: 'A "map"' },
    { type: 'divider' },
    { type: 'columns', columns: [[{ type: 'paragraph', text: '100% sure' }, { type: 'equation', tex: 'a^2 + b_1' }]] },
    { type: 'paragraph', text: 'bell\u0007here' },
  ]);
  assert.equal(
    out,
    [
      '<ol start="3"><li>three<ul><li>a &amp; b</li></ul></li><li>four</li></ol>',
      '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">latex</ac:parameter><ac:plain-text-body><![CDATA[E = mc^2 < x]]></ac:plain-text-body></ac:structured-macro>',
      '<ac:image ac:alt="A &quot;map&quot;"><ri:url ri:value="https://example.com/map.png" /></ac:image>',
      '<hr />',
      '<p>100% sure</p><p><code>a^2 + b_1</code></p>',
      '<p>bell�here</p>',
      '',
    ].join('\n'),
  );
  assert.equal(parse(out).getElementsByTagNameNS(RI, 'url')[0].getAttributeNS(RI, 'value'), 'https://example.com/map.png');
});

test('each tone is its panel macro, and a language Confluence does not name is none', () => {
  const tones = ['info', 'neutral', 'success', 'warning', 'danger', 'loss', 'other'].map((tone) => toConfluence([{ type: 'callout', tone, content: [t('x')] }]).match(/ac:name="([a-z]+)"/)[1]);
  assert.deepEqual(tones, ['info', 'info', 'tip', 'note', 'warning', 'warning', 'info']);
  assert.match(toConfluence([{ type: 'code', lang: 'cobol', value: 'STOP RUN.' }]), /<ac:parameter ac:name="language">none<\/ac:parameter>/);
  assert.equal(toConfluence([]), '');
});
