// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source reads as a doc, its addresses pass safeUrl and safeImageUrl, the words of
// the text stay words, raw areas stay plain text, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/txt2tags.js';
import { fromTxt2tags } from './txt2tags-import.js';
import { toTxt2tags } from './writers/txt2tags.js';

const t = (value) => ({ type: 'text', value });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const TEXT = `Field guide
Ada Example
2026-12-06
%!target: html
%!encoding: utf-8
%!target: xhtml
% a comment

= Set up =[set-up]

**bold** //italic// __under__ --strike-- \`\`mono\`\` and [the site https://example.com/b], [notes notes.html], www.example.com and https://example.com/a.
% hidden
Same paragraph.
[map.png]

== Numbered ==
+ Steps +

- one
  - two
  + three
- four
-

: water
a clear drink
: bread

|| Name | Count |
| beans | 4 |

\`\`\`
a <b> {c}
\`\`\`

\`\`\` one line

"""
<div>raw</div>
"""

\tGo **slowly**.
\tOn.

--------------------
`;

test('a txt2tags source reads as meta, headings with ids, marks, links, an image, nested lists, a definition list, a table, code, a raw area, a quote and a divider', () => {
  const { doc, notices } = fromTxt2tags(TEXT);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.meta, { author: 'Ada Example', date: '2026-12-06' });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'image', 'heading', 'heading', 'list', 'list', 'table', 'code', 'code', 'paragraph', 'blockquote', 'divider']);
  const [heading, para, image, h2, numbered, list, terms, table, code, one, raw, quote] = doc.blocks;
  assert.deepEqual(heading, { type: 'heading', level: 1, content: [t('Set up')], id: 'set-up' });
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('bold')] },
    t(' '),
    { type: 'em', children: [t('italic')] },
    t(' '),
    { type: 'underline', children: [t('under')] },
    t(' '),
    { type: 'strikethrough', children: [t('strike')] },
    t(' '),
    { type: 'code', value: 'mono' },
    t(' and '),
    { type: 'link', href: 'https://example.com/b', children: [t('the site')] },
    t(', '),
    { type: 'link', href: './notes.html', children: [t('notes')] },
    t(', '),
    { type: 'link', href: 'https://www.example.com', children: [t('www.example.com')] },
    t(' and '),
    { type: 'link', href: 'https://example.com/a', children: [t('https://example.com/a')] },
    t('. Same paragraph.'),
  ], 'a comment line inside a paragraph is left out');
  assert.deepEqual(image, { type: 'image', src: 'map.png' });
  assert.deepEqual([h2.level, numbered.level, numbered.content], [2, 1, [t('Steps')]]);
  assert.equal(list.ordered, false);
  assert.deepEqual(list.items.map((i) => (Array.isArray(i) ? i : i.content)), [[t('one')], [t('four')]]);
  assert.deepEqual(list.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(terms.items, [
    [{ type: 'strong', children: [t('water')] }, t(': a clear drink')],
    [{ type: 'strong', children: [t('bread')] }],
  ], 'the empty item closed the list before');
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [t('4')]]] });
  assert.deepEqual(code, { type: 'code', value: 'a <b> {c}' });
  assert.deepEqual(one, { type: 'code', value: 'one line' });
  assert.deepEqual(raw, { type: 'paragraph', content: [t('<div>raw</div>')] });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('Go '), { type: 'strong', children: [t('slowly')] }, t('. On.')] });
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.count]), [
    ['txt2tags_setting_dropped', 'txt2tags', '%!target', 2],
    ['txt2tags_setting_dropped', 'txt2tags', '%!encoding', 1],
    ['markup_kept_as_text', 'txt2tags', '"""', 1],
  ]);
});

test('an empty first line means no header; the text starts at once', () => {
  const { doc } = fromTxt2tags('\n= Only =\n\nWords.\n');
  assert.equal(doc.title, undefined);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph']);
});

test('an unsafe address, or a file or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromTxt2tags('\n[bad javascript:alert(1)] [up ../secret.pdf] [../x.png] [/etc/x.png] [data data:text/html,x]\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc.blocks[0]).join(''), 'bad up [../x.png] [/etc/x.png] data');
});

test('percent-encoded .. steps, encoded escapes, and malformed sequences never become image src or link href', () => {
  const refusedImages = [
    '[a/%2e%2e/%2e%2e/secret.png]',
    '[%2e%2e/secret.png]',
    '[%2E%2E/secret.png]',
    '[./%2e%2e/secret.png]',
    '[a/%2e./secret.png]',
    '[a/.%2e/secret.png]',
    '[%2e%2e%2fsecret.png]',
    '[%2e%2e%5csecret.png]',
    '[a%2f%2e%2e%2fsecret.png]',
    '[a%5c%2e%2e%5csecret.png]',
    '[%2fetc/passwd.png]',
    '[%5cwindows/win.png]',
    '[%5c%5cevil.example/share.png]',
    '[C:/windows/win.png]',
    '[C%3a/windows/win.png]',
    '[C%3A/secret.png]',
    '[javascript%3aalert(1).png]',
    '[file%3a///etc/passwd.png]',
    '[data%3atext/html,x.png]',
    '[%6aavascript%3aalert(1).png]',
    '[a/%3f/%2e%2e/secret.png]',
    '[a/%23/%2e%2e/secret.png]',
    '[?/%2e%2e/secret.png]',
    '[#/%2e%2e/secret.png]',
    '[%2e%2e/bad%ZZ.png]',
    '[a/%2e%2e/bad%2.png]',
    '[<a.png>]',
    '[a/%3cscript%3e.png]',
    '[a/%00secret.png]',
    '[\x01../secret.png]',
    '[\u00a0../secret.png]',
    '[\u00a0/etc/x.png]',
    '[\u00a0%2e%2e/secret.png]',
    '[https:../secret.png]',
    '[https://example.com/a/%2e%2e/secret.png]',
  ];
  const refusedLinks = [
    '[label a/%2E%2E/x.html]',
    '[lower %2e%2e/x.html]',
    '[dotrel ./%2e%2e/x.html]',
    '[mixeda a/%2e./x.html]',
    '[mixedb a/.%2e/x.html]',
    '[encslash %2e%2e%2fx.html]',
    '[encbslash %2e%2e%5cx.html]',
    '[midslash a%2f%2e%2e%2fx.html]',
    '[midbslash a%5c%2e%2e%5cx.html]',
    '[taildot a/%2e%2e]',
    '[tailq a/%2e%2e?v=1]',
    '[tailh a/%2e%2e#sec]',
    '[root %2fetc/passwd.html]',
    '[bslash %5cwindows/win.ini]',
    '[drive C:/windows/win.ini]',
    '[encdrive C%3a/windows/win.ini]',
    '[encjs javascript%3aalert(1).html]',
    '[encfile file%3a///etc/passwd.html]',
    '[encdata data%3atext/html,x.html]',
    '[qbypass a/%3f/%2e%2e/x.html]',
    '[hbypass a/%23/%2e%2e/x.html]',
    '[badpct %2e%2e/bad%ZZ.html]',
    '[truncpct a/%2e%2e/bad%.html]',
    '[angle <a.html>]',
    '[encangle a/%3cscript%3e.html]',
    '[ctrl a/%00x.html]',
    '[leadctrl \x01../x.html]',
    '[leadnbsp \u00a0../x.html]',
    '[schemerel https:../secret.html]',
    '[schemerelenc https:a/%2e%2e/x.html]',
    '[webtrav https://example.com/a/%2e%2e/x.html]',
    '[wwwtrav www.example.com/a/%2e%2e/x.html]',
  ];
  const input = [
    '',
    ...refusedImages,
    ...refusedLinks,
    '[[a/%2e%2e/secret.png] a/%2E%2E/x.html]',
    'https://example.com/a/%2e%2e/x.html',
    'https://example.test/docs/%2e.',
    'https://example.test/docs/%2e.)',
    'https://example.test/docs/.%2e',
    'https://example.test/docs/%2e%2e',
    'https://example.test/docs/..',
    'https://example.test/docs/..)',
    'www.example.test/docs/%2e.',
    '= Heading [a/%2e%2e/secret.png] [hlink a/%2E%2E/x.html] =',
    '- [a/%2e%2e/secret.png] [llink a/%2E%2E/x.html]',
    '| [a/%2e%2e/secret.png] | [tlink a/%2E%2E/x.html] |',
    '\t[a/%2e%2e/secret.png] [qlink a/%2E%2E/x.html]',
    '**[a/%2e%2e/secret.png] [blink a/%2E%2E/x.html]**',
  ].join('\n\n');
  const { doc } = fromTxt2tags(input);
  assert.equal(validate(doc).ok, true);
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(JSON.stringify(doc).includes('"src"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  const allWords = strings(doc).join(' ');
  assert.ok(allWords.includes('[a/%2e%2e/%2e%2e/secret.png]'));
  assert.ok(allWords.includes('label'));
});

test('legitimate percent-encoded filenames and safe addresses stay images and links without over-decoding', () => {
  const input = [
    '',
    '[resources/my%20map.png]',
    '[resources/100%25.png]',
    '[resources/100%.png]',
    '[resources/a..b.png]',
    '[%252e%252e/chart.png]',
    '[edition%23..%23draft.png]',
    '[edition%3f..%3fdraft.png]',
    '[%23draft.png]',
    '[%3fdraft.png]',
    '[./local.png]',
    '[.assets/logo.png]',
    '[./.assets/logo.png]',
    '[././map.png]',
    '[%2Eassets/logo.png]',
    '[https://example.com/map.png]',
    '[spaced resources/my%20page.html] [pct resources/100%25.html] [rawpct resources/100%.html] [dots resources/a..b.html] [litdots %252e%252e/notes.html] [enchash edition%23..%23draft.html] [encq edition%3f..%3fdraft.html] [leadhash %23draft.html] [leadq %3fdraft.html] [wellknown .well-known/security.txt] [dotasset ./.assets/logo.png] [multirel ././map.png] [encdot %2Eassets/logo.png] [rel ./notes.html#sec] [relq notes.html?v=1] [web https://example.com/a?next=../b] [anchor #set-up] [mail mailto:user@example.com]',
  ].join('\n\n');
  const { doc, notices } = fromTxt2tags(input);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  const images = doc.blocks.filter((b) => b.type === 'image').map((b) => b.src);
  assert.deepEqual(images, [
    'resources/my%20map.png',
    'resources/100%25.png',
    'resources/100%.png',
    'resources/a..b.png',
    '%252e%252e/chart.png',
    'edition%23..%23draft.png',
    'edition%3f..%3fdraft.png',
    '%23draft.png',
    '%3fdraft.png',
    './local.png',
    './.assets/logo.png',
    './.assets/logo.png',
    '././map.png',
    '%2Eassets/logo.png',
    'https://example.com/map.png',
  ]);
  const para = doc.blocks.at(-1);
  assert.equal(para.type, 'paragraph');
  const links = para.content.filter((n) => n.type === 'link').map((n) => [n.children[0].value, n.href]);
  assert.deepEqual(links, [
    ['spaced', './resources/my%20page.html'],
    ['pct', './resources/100%25.html'],
    ['rawpct', './resources/100%.html'],
    ['dots', './resources/a..b.html'],
    ['litdots', './%252e%252e/notes.html'],
    ['enchash', './edition%23..%23draft.html'],
    ['encq', './edition%3f..%3fdraft.html'],
    ['leadhash', './%23draft.html'],
    ['leadq', './%3fdraft.html'],
    ['wellknown', './.well-known/security.txt'],
    ['dotasset', './.assets/logo.png'],
    ['multirel', '././map.png'],
    ['encdot', './%2Eassets/logo.png'],
    ['rel', './notes.html#sec'],
    ['relq', './notes.html?v=1'],
    ['web', 'https://example.com/a?next=../b'],
    ['anchor', '#set-up'],
    ['mail', 'mailto:user@example.com'],
  ]);
});

test('inline markup and later links after a rejected bare URL stay intact without stray emphasis', () => {
  const { doc } = fromTxt2tags([
    '',
    'ftp://example.test**bold**',
    'https://example.test/a/../b**strong**',
    'https://example.test/a/../b//italic//',
    'https://example.test/a/../b https://example.test/notes',
  ].join('\n\n'));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks[0].content, [
    t('ftp://example.test'),
    { type: 'strong', children: [t('bold')] },
  ]);
  assert.deepEqual(doc.blocks[1].content, [
    t('https://example.test/a/../b'),
    { type: 'strong', children: [t('strong')] },
  ]);
  assert.deepEqual(doc.blocks[2].content, [
    t('https://example.test/a/../b'),
    { type: 'em', children: [t('italic')] },
  ]);
  assert.deepEqual(doc.blocks[3].content, [
    t('https://example.test/a/../b '),
    { type: 'link', href: 'https://example.test/notes', children: [t('https://example.test/notes')] },
  ]);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = fromTxt2tags('<b>{x}</b>\n\n\n= A <script>{y}</script> =\n\nA { brace } and <i>a < b > c</i> and **<u>**.\n\n| {z} | <w> |\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks[0].content, [t('A <script>{y}</script>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <i>a < b > c</i> and '), { type: 'strong', children: [t('<u>')] }, t('.')]);
  assert.deepEqual(doc.blocks[2].rows, [[[t('{z}')], [t('<w>')]]]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(format.ends, ['t2t']);
});

test('a list of ""[ ]"" and ""[X]"" items, which toTxt2tags writes for a checklist, reads back as that checklist', () => {
  const box = (words, checked, children) => ({ content: words ? [t(words)] : [], checked, ...(children ? { children } : {}) });
  const blocks = [
    { type: 'list', ordered: false, task: true, items: [box('Pack', false), box('Map', true, [{ type: 'list', ordered: false, task: true, items: [box('Fold it', true), box('', false)] }]), box('**not bold** [ ] x', false)] },
    { type: 'list', ordered: true, task: true, items: [box('First', true), box('Then', false)] },
  ];
  const written = toTxt2tags({ blocks }, { body: true });
  assert.equal(written.includes('- ""[X]"" Map\n  - ""[X]"" Fold it\n  - ""[ ]""\n  -\n'), true);
  const { doc, notices } = fromTxt2tags(`\n${written}`);
  assert.deepEqual(notices, []);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, blocks);
});

test('a box is read only when every item of its list has one; else, and in text or a definition, it stays words', () => {
  const { doc } = fromTxt2tags('\n- ""[X]"" Pack\n- Map\n-\n\n: ""[X]"" Term\n:\n\n- [X] bare\n- [ ] bare\n-\n\n- ""[X]""Glued\n-\n');
  assert.deepEqual(doc.blocks, [
    { type: 'list', ordered: false, items: [[t('[X] Pack')], [t('Map')]] },
    { type: 'list', ordered: false, items: [[{ type: 'strong', children: [t('[X] Term')] }]] },
    { type: 'list', ordered: false, items: [[t('[X] bare')], [t('[ ] bare')]] },
    { type: 'list', ordered: false, items: [[t('[X]Glued')]] },
  ]);
  // Words that only look like a box, written by toTxt2tags in an ordinary list, read back as those words.
  const plain = [{ type: 'list', ordered: false, items: [[t('[X] done')], [t('[ ] open')]] }];
  assert.deepEqual(fromTxt2tags(`\n${toTxt2tags({ blocks: plain }, { body: true })}`).doc.blocks, plain);
});

test('50,000 checklist items in one list read in under 1 s', () => {
  const input = `\n${'- ""[X]"" word\n- ""[ ]"" word\n'.repeat(25_000)}-\n`;
  const { doc, notices } = underBudget(1000, () => fromTxt2tags(input));
  assert.deepEqual(notices, []);
  assert.equal(doc.blocks.length, 1);
  assert.equal(doc.blocks[0].task, true);
  assert.equal(doc.blocks[0].items.length, 50_000);
  assert.deepEqual(doc.blocks[0].items.slice(0, 2), [{ content: [t('word')], checked: true }, { content: [t('word')], checked: false }]);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list indents', `\n${' '.repeat(60_000)}- top\n${Array.from({ length: 60_000 }, (_, i) => `${' '.repeat(1 + (i % 100))}- word`).join('\n')}`, { budget: 2_000_000 }, 'word'],
    ['100,000 unclosed ** runs', `\n${'**word '.repeat(50_000)}\n\n${'**word\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['an unclosed ``` area of 1 MB', `\n\`\`\`\n${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }, 'some code here'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromTxt2tags(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['**a ', '//a ', '__a ', '--a ', '``a ', '""a ', '[a ', '[a b ', 'a.', 'http:// ', '= a ', '| a ', ' - **a\n', '"""\n', '*']) {
    const { doc } = underBudget(1000, () => fromTxt2tags(`\n${unit.repeat(Math.ceil(300_000 / unit.length))}`));
    assert.equal(validate(doc).ok, true, unit);
  }
  // Repeated scheme markers ending in .. stay linear time (no quadratic rescanning on rejected bare URLs).
  for (const repeated of [`\n${'https://a/'.repeat(20_000)}../x\n`, `\n${'www.a/'.repeat(20_000)}../x\n`]) {
    const { doc: bareDoc, notices: bareNotices } = underBudget(1000, () => fromTxt2tags(repeated));
    assert.equal(validate(bareDoc).ok, true);
    assert.deepEqual(bareNotices, []);
    assert.equal(JSON.stringify(bareDoc).includes('"href"'), false);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '= =', '====== x ======', '+', '- ', '-', ':', '|', '||', '| a |', '```', '``` ', '"""', "'''", '%%%', '%!', '[', '[]', '[ ]', '**', '\t', '\t-', 'http://', '--------------------']) {
    assert.equal(validate(fromTxt2tags(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
    assert.equal(validate(fromTxt2tags(`\n${s ?? ''}\n`).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});

test('a mark around a link toTxt2tags writes reads back whole: a // -- or ** in its address or words closes no mark', () => {
  const link = (href, value) => ({ type: 'link', href, children: [t(value)] });
  for (const content of [
    [{ type: 'em', children: [link('https://example.com/a', 'site')] }],
    [{ type: 'em', children: [link('https://example.com/a', 'https://example.com/a')] }],
    [{ type: 'em', children: [t('see '), link('https://example.com/a', 'site'), t(' now')] }],
    [{ type: 'strikethrough', children: [link('https://example.com/a--b', 'site')] }],
    [{ type: 'strong', children: [link('https://example.com/a**b', 'site')] }],
    [{ type: 'underline', children: [link('https://example.com/a__b', 'site')] }],
    [{ type: 'em', children: [link('https://example.com/a', 'site')] }, t(' and '), { type: 'em', children: [t('b')] }],
  ]) {
    const doc = { type: 'doc', blocks: [{ type: 'paragraph', content }] };
    assert.deepEqual(fromTxt2tags(toTxt2tags(doc)).doc.blocks, doc.blocks, JSON.stringify(content));
  }
  // The // after a bare address's scheme closes no italic either.
  assert.deepEqual(fromTxt2tags('\n//see https://example.com/a now//\n').doc.blocks, [
    { type: 'paragraph', content: [{ type: 'em', children: [t('see '), link('https://example.com/a', 'https://example.com/a'), t(' now')] }] },
  ]);
  // A [ ] that is no link still holds a closer, and a closer outside a link still closes.
  assert.deepEqual(fromTxt2tags('\n//a [b// c//\n').doc.blocks, [{ type: 'paragraph', content: [{ type: 'em', children: [t('a [b')] }, t(' c//')] }]);
  assert.deepEqual(fromTxt2tags('\n//a//b// x\n').doc.blocks, [{ type: 'paragraph', content: [{ type: 'em', children: [t('a')] }, t('b// x')] }]);
  // 300 kB of links under one italic, and of [ before one ], read in under 1 s.
  for (const s of [`//${'[a https://x.com/b//c] '.repeat(12_500)}//`, `//${'[a '.repeat(100_000)}]//`, `//x${' https://a.b//'.repeat(20_000)}`]) {
    assert.equal(validate(underBudget(1000, () => fromTxt2tags(`\n${s}\n`)).doc).ok, true);
  }
});

test('a ""raw"", \'\'tagged\'\' or ``code`` span holds its [ and ]: a [ in one opens no link that hides its closer', () => {
  assert.deepEqual(fromTxt2tags('\n""[a"" https://e.com]\n').doc.blocks, [
    { type: 'paragraph', content: [t('[a '), { type: 'link', href: 'https://e.com', children: [t('https://e.com')] }, t(']')] },
  ]);
  assert.deepEqual(fromTxt2tags("\n''[a'' https://e.com]\n").doc.blocks, [
    { type: 'paragraph', content: [t('[a '), { type: 'link', href: 'https://e.com', children: [t('https://e.com')] }, t(']')] },
  ]);
  assert.deepEqual(fromTxt2tags('\n``[a`` https://e.com]\n').doc.blocks, [
    { type: 'paragraph', content: [{ type: 'code', value: '[a' }, t(' '), { type: 'link', href: 'https://e.com', children: [t('https://e.com')] }, t(']')] },
  ]);
  // A link after a raw span still holds a mark's closer.
  assert.deepEqual(fromTxt2tags('\n//a ""[x"" [b https://e.com/c//d]//\n').doc.blocks, [
    { type: 'paragraph', content: [{ type: 'em', children: [t('a [x '), { type: 'link', href: 'https://e.com/c//d', children: [t('b')] }] }] },
  ]);
});

test('italic around 20,000 bare addresses back to back reads in linear time, as one italic link', () => {
  const words = `${'https://a/'.repeat(20_000)}z`;
  const { doc } = underBudget(100, () => fromTxt2tags(`\n//${words}//\n`));
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [{ type: 'em', children: [{ type: 'link', href: words, children: [t(words)] }] }] }]);
});
