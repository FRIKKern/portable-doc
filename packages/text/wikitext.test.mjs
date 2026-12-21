import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fromWikitext, toWikitext } from './index.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const linkTo = (href) => [{ type: 'link', attrs: { href } }];

const DOC = {
  title: 'Release guide',
  blocks: [
    { type: 'heading', level: 2, content: [t('Install')] },
    p(t('Run it '), t('now', ['bold']), t(' or '), t('later', ['italic']), t('.[1]')),
    p(t('See '), t('the site', linkTo('https://example.com/docs')), t(', '), { type: 'wikilink', target: 'Setup', children: [t('the setup page')] }, t(' and '), t('the API', linkTo('api.json#auth')), t('.[2]')),
    p(t("It's ''not italic'' and [[not a link]]")),
    p(t('* not a list & <b>')),
    { type: 'list', ordered: false, items: [{ content: [t('One')], children: [{ type: 'list', ordered: true, items: [[t('Sub')]] }] }, [t('Two')]] },
    { type: 'list', task: true, items: [{ content: [t('Done')], checked: true }, { content: [t('Open')] }] },
    { type: 'table', cols: [{}, { type: 'num' }], head: [[t('Name')], [t('Count')]], rows: [[[t('a')], [t('7')]]] },
    { type: 'code', lang: 'python', value: 'print("hi")\n' },
    { type: 'code', lang: 'nosuchlang', value: '+.' },
    { type: 'callout', tone: 'warning', title: 'Mind', content: [t('Back up first.')] },
    { type: 'figure', caption: 'The board', child: { type: 'image', src: 'board.png', alt: 'A board' } },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'First note.' }, { text: 'Second note.' }] },
  ],
};

const WANT = [
  "'''Release guide'''",
  '== Install ==',
  `Run it '''now''' or ''later''.<ref name="fn-1">First note.</ref>`,
  'See [https://example.com/docs the site], [[Setup|the setup page]] and [[api#auth|the API]].<ref name="fn-2">Second note.</ref>',
  "It's <nowiki>''</nowiki>not italic<nowiki>''</nowiki> and <nowiki>[[</nowiki>not a link<nowiki>]]</nowiki>",
  '<nowiki>*</nowiki> not a list &amp; <nowiki><</nowiki>b>',
  '* One\n*# Sub\n* Two',
  '* ☑ Done\n* ☐ Open',
  '{| class="wikitable"\n! Name\n! style="text-align:right" | Count\n|-\n| a\n| style="text-align:right" | 7\n|}',
  '<syntaxhighlight lang="python">\nprint("hi")\n</syntaxhighlight>',
  '<syntaxhighlight>\n+.\n</syntaxhighlight>',
  `<div class="pd-callout pd-callout-warning">\n'''Warning: Mind'''\n\nBack up first.\n</div>`,
  '[[File:board.png|thumb|alt=A board|The board]]',
  '<math display="block">E = mc^2</math>',
  '----',
  '<references />',
].join('\n\n');

test('a doc with headings, marks, links, lists, a table, code, a callout, an image, an equation and two footnotes writes MediaWiki markup, hostile text in nowiki', () => {
  assert.equal(toWikitext(DOC), `${WANT}\n`);
});

test('the title is left out when the first heading says it or title is false; = at a heading end, a callout template and a page prefix', () => {
  assert.equal(toWikitext({ title: 'Guide', blocks: [{ type: 'heading', level: 1, content: [t('Guide')] }] }), '= Guide =\n');
  assert.equal(toWikitext({ title: 'Guide', blocks: [p(t('x'))] }, { title: false }), 'x\n');
  assert.equal(toWikitext([{ type: 'heading', level: 3, content: [t('a = b =')] }]), '=== a = b <nowiki>=</nowiki> ===\n');
  const warning = [{ type: 'callout', tone: 'warning', title: 'Mind', content: [t('Back up first.')] }];
  assert.equal(toWikitext(warning, { calloutTemplate: 'Warning' }), '{{Warning|type=warning|title=Mind|1=\nBack up first.\n}}\n');
  assert.equal(toWikitext([p(t('Read ', null), t('this', linkTo('../guides/setup.json')))], { pagePrefix: 'Docs/' }), 'Read [[Docs/setup|this]]\n');
  // A footnote no marker names is kept as its number and text.
  assert.equal(toWikitext([{ type: 'footnote', notes: [{ text: 'Alone.' }] }]), '1. Alone.\n');
});

test('render --format wikitext prints the doc as wikitext', () => {
  const bin = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-wikitext-'));
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, JSON.stringify({ title: 'Guide', blocks: [{ type: 'heading', level: 1, content: [t('Guide')] }, p(t('Use [[x]]'))] }));
  const r = spawnSync(process.execPath, [bin, 'render', file, '--format', 'wikitext'], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '= Guide =\n\nUse <nowiki>[[</nowiki>x<nowiki>]]</nowiki>\n');
});

test("marked runs side by side are parted by <nowiki/>, so one's closing quotes and the next's opening quotes stay two runs", () => {
  assert.equal(toWikitext([p(t('a', ['bold']), t('b', ['bold']))]), "'''a'''<nowiki/>'''b'''\n");
  assert.equal(toWikitext([p(t('a', ['italic']), t('b', ['bold']), t('c', ['italic']))]), "''a''<nowiki/>'''b'''<nowiki/>''c''\n");
  assert.equal(toWikitext([p({ type: 'strong', children: [t('a')] }, t(''), { type: 'em', children: [t('b')] })]), "'''a'''<nowiki/>''b''\n");
  assert.equal(toWikitext([p(t('a', ['bold']), t(' '), t('b', ['bold']))]), "'''a''' '''b'''\n");
});

test('a long run of = inside a heading is written in linear time, each end run in <nowiki> and the words read back as written', () => {
  // Each end's run of = is found by one scan in from that end; /=+$/ started again at each = of a run that stops
  // before the words do, and 80,000 of them took about 2.6 s.
  const eq = '='.repeat(80_000);
  const words = [`a${eq}b`, `${eq}a${eq}b`, `a${eq}b${eq}`];
  const outs = underBudget(200, () => words.map((w) => toWikitext([{ type: 'heading', level: 2, content: [t(w)] }])));
  assert.deepEqual(outs, [`== a${eq}b ==\n`, `== <nowiki>${eq}</nowiki>a${eq}b ==\n`, `== a${eq}b<nowiki>${eq}</nowiki> ==\n`]);
  outs.forEach((out, i) => assert.deepEqual(fromWikitext(out).doc.blocks, [{ type: 'heading', level: 2, content: [t(words[i])] }]));
  // Words all = are one run in <nowiki>; with none at an end, nothing is added.
  assert.equal(toWikitext([{ type: 'heading', level: 2, content: [t('===')] }]), '== <nowiki>===</nowiki> ==\n');
  assert.equal(toWikitext([{ type: 'heading', level: 2, content: [t('a = b')] }]), '== a = b ==\n');
});

test('code, a diff or a code tab holding a long run of line ends is written in linear time, only the line ends at its end dropped', () => {
  // Those line ends are dropped by one walk back from the end; /\n+$/ started again at each line end of a run that
  // stops before the code does, and 80,000 of them took about 2.3 s for each block.
  const nl = '\n'.repeat(80_000);
  const blocks = [
    { type: 'code', lang: 'js', value: `a${nl}b${nl}` },
    { type: 'diff', diff: `+a${nl}-b\n` },
    { type: 'code-tabs', tabs: [{ label: 'One', value: `a${nl}b\n\n` }] },
    { type: 'code', value: `a${nl}x</syntaxhighlight>${nl}` },
  ];
  const outs = underBudget(250, () => blocks.map((b) => toWikitext([b])));
  assert.deepEqual(outs, [
    `<syntaxhighlight lang="js">\na${nl}b\n</syntaxhighlight>\n`,
    `<syntaxhighlight lang="diff">\n+a${nl}-b\n</syntaxhighlight>\n`,
    `'''One'''\n\n<syntaxhighlight>\na${nl}b\n</syntaxhighlight>\n`,
    `<pre>a${nl}x&lt;/syntaxhighlight></pre>\n`,
  ]);
  // Only \n is dropped: a \r, a line separator or a space before the end stays; code all line ends is nothing.
  assert.equal(toWikitext([{ type: 'code', value: 'a\r\n\r\n' }]), '<syntaxhighlight>\na\r\n\r\n</syntaxhighlight>\n');
  assert.equal(toWikitext([{ type: 'code', value: 'a \n \n\n' }]), '<syntaxhighlight>\na \n \n</syntaxhighlight>\n');
  assert.equal(toWikitext([{ type: 'code', value: 'a\n \n' }]), '<syntaxhighlight>\na\n \n</syntaxhighlight>\n');
  assert.equal(toWikitext([{ type: 'code', value: nl }]), '');
});
