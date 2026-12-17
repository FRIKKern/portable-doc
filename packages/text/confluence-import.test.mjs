import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { goldenBlocks } from './golden-reads.mjs';
import { fromConfluence, toConfluence } from './index.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';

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
  assert.deepEqual(notices.map((n) => n.code), ['markup_kept_as_text', 'confluence_attachment_relative']);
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

test('an image address safeUrl refuses (a tab, a control character or an entity inside javascript:) gives no link or image with it', async () => {
  const { safeImageUrl, safeUrl } = await import('./util.js');
  const BAD = ['java&#9;script:alert(1)', '&#1;javascript:alert(1)', '\u0001javascript:alert(1)', 'java&#10;script:alert(1)', 'JaVa&#x09;ScRiPt:alert(1)', 'vb&#13;script:msgbox(1)', 'da&#9;ta:text/html,x', '&#x20;javascript:alert(1)', 'java\u0000script:x', '//evil.example/x.png', '\\\\evil\\x.png'];
  const addresses = (v, out = []) => {
    if (Array.isArray(v)) v.forEach((x) => addresses(x, out));
    else if (v && typeof v === 'object') {
      // A link's address as safeUrl keeps it; an image's as safeImageUrl does (a path with no scheme too).
      if (typeof v.href === 'string' && safeUrl(v.href) !== v.href) out.push(v.href);
      if (typeof v.src === 'string' && safeImageUrl(v.src) !== v.src) out.push(v.src);
      Object.values(v).forEach((x) => addresses(x, out));
    }
    return out;
  };
  for (const value of BAD) {
    const image = `<ac:image ac:alt="click"><ri:url ri:value="${value}"/></ac:image>`;
    for (const page of [`<p>${image}</p>`, `<p>see ${image} here</p>`, `<p><a href="https://e.com">x ${image}</a></p>`, `<ul><li>${image} y</li></ul>`, `<table><tr><td>${image} z</td></tr></table>`]) {
      const { doc } = fromConfluence(page);
      assert.deepEqual(addresses(doc.blocks), [], `${page} ${JSON.stringify(doc.blocks)}`);
      assert.ok(!JSON.stringify(doc.blocks).toLowerCase().replace(/[\u0000- ]/g, '').match(/"(?:href|src)":"(?:javascript|vbscript|data):/), page);
    }
  }
  // A path with no scheme is still kept, as toConfluence writes one; in a paragraph's words, its link reads as ./path.
  assert.deepEqual(fromConfluence('<ac:image><ri:url ri:value="pics/a.png"/></ac:image>').doc.blocks, [{ type: 'image', src: 'pics/a.png' }]);
  const inPara = fromConfluence('<p>see <ac:image ac:alt="a"><ri:url ri:value="pics/a.png"/></ac:image></p>').doc.blocks[0].content;
  assert.ok(inPara.some((n) => n.type === 'link' && safeUrl(n.href) !== null), JSON.stringify(inPara));
});

test('past the work budget the rest of the page is one plain paragraph of its words, with the import_work_spent notice, as fromRst keeps it', () => {
  const page = Array.from({ length: 5000 }, (_, n) => `<p>Paragraph ${n}.</p>`).join('\n');
  const { doc, notices } = fromConfluence(page, { budget: 1000 });
  const k = doc.blocks.length - 1;
  assert.ok(k > 0 && k < 100, `cut at block ${k}`);
  assert.deepEqual(doc.blocks.slice(0, k), Array.from({ length: k }, (_, n) => ({ type: 'paragraph', content: [t(`Paragraph ${n}.`)] })));
  // Every word past the cut is kept, in order, as one paragraph.
  assert.deepEqual(doc.blocks[k], { type: 'paragraph', content: [t(Array.from({ length: 5000 - k }, (_, j) => `Paragraph ${k + j}.`).join(' '))] });
  assert.deepEqual(notices, [{ code: 'import_work_spent', rule: 'budget', path: `/blocks/${k}`, line: k + 1, lines: 5000 - k }]);
  assert.ok(validate(doc).ok);
  // Within the default budget every paragraph is built and nothing is cut.
  const whole = fromConfluence(page);
  assert.equal(whole.doc.blocks.length, 5000);
  assert.deepEqual(whole.notices, []);
});

test('a long run of <br/> before the last words of a paragraph, heading or cell is read in linear time, every line end kept', () => {
  // The run's trailing spaces are trimmed back from the end once; /[ \t\n\r\f]+$/ started again at each line end
  // of a run that stops before the text does, and 160,000 of them took about 15 s.
  const n = 80_000;
  const breaks = '<br/>'.repeat(n);
  const para = underBudget(1000, () => fromConfluence(`<p>${breaks}x</p>`));
  const head = underBudget(1000, () => fromConfluence(`<h2>a${breaks}b</h2>`));
  const cell = underBudget(1000, () => fromConfluence(`<table><tr><td>a<br/> ${breaks}\tb <br/> </td></tr></table>`));
  for (const out of [para, head, cell]) {
    assert.ok(validate(out.doc).ok);
    assert.deepEqual(out.notices, []);
  }
  const lines = '\n'.repeat(n);
  assert.deepEqual(para.doc.blocks, [{ type: 'paragraph', content: [t(`${lines}x`)] }]);
  assert.deepEqual(head.doc.blocks, [{ type: 'heading', level: 2, content: [t(`a${lines}b`)] }]);
  // Spaces and tabs beside a line end go, and the trailing line end is trimmed.
  assert.deepEqual(cell.doc.blocks, [{ type: 'table', rows: [[[t(`a\n${lines}b`)]]] }]);
  // Only spaces, tabs and line ends are trimmed: a no-break space at the end stays.
  assert.deepEqual(fromConfluence('<p>a&nbsp;<br/> \t</p>').doc.blocks, [{ type: 'paragraph', content: [t('a\u00a0')] }]);
});
