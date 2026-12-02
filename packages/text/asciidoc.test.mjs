import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { goldenBlocks } from './golden-reads.mjs';
import { fromAsciiDoc, toAsciiDoc } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const linkTo = (href) => [{ type: 'link', attrs: { href } }];
const CODE = 'print(1)\n----\nprint(2)';

const DOC = {
  title: 'Release guide',
  meta: { lang: 'en' },
  blocks: [
    { type: 'heading', level: 2, id: 'install', content: [t('Install')] },
    p(t('Run it '), t('now', ['bold']), t(' or '), t('later', ['italic']), t(', see '), t('the site', linkTo('https://example.com/docs')), t(' and '), t('setup', linkTo('#setup')), t('.[1]')),
    { type: 'heading', level: 3, id: 'setup', content: [t('Setup')] },
    { type: 'list', items: [{ content: [t('One')], children: [{ type: 'list', ordered: true, items: [[t('Sub')]] }] }, [t('Two')]] },
    { type: 'list', task: true, items: [{ content: [t('Back up')], checked: true }, { content: [t('Upgrade')] }] },
    { type: 'code', lang: 'python', value: `${CODE}\n` },
    { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('a|b')], [t('7')]]] },
    { type: 'callout', tone: 'warning', title: 'Mind', content: [t('Back up first.')] },
    { type: 'figure', caption: 'The board', child: { type: 'image', src: 'board.png', alt: 'A board', width: 300 } },
    { type: 'equation', tex: 'E = mc^2', display: true },
    p(t('* not a list and *not bold* <<no-xref>> {attr}')),
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'First note.' }] },
  ],
};

const WANT = [
  '= Release guide\n:lang: en\n:stem: latexmath',
  '[[install]]\n== Install',
  'Run it *now* or _later_, see link:https://example.com/docs[the site] and <<setup,setup>>.footnote:[First note.]',
  '[[setup]]\n=== Setup',
  '* One\n.. Sub\n* Two',
  '//',
  '* [x] Back up\n* [ ] Upgrade',
  `[source,python]\n-----\n${CODE}\n-----`,
  '[options="header"]\n|===\n| Name | Count\n\n| a\\|b | 7\n|===',
  '.Mind\n[WARNING]\n====\nBack up first.\n====',
  '.The board\nimage::board.png[A board,300]',
  '[stem]\n++++\nE = mc^2\n++++',
  '{empty}* not a list and \\*not bold* \\<<no-xref>> \\{attr}',
  "'''",
].join('\n\n');

test('a doc with a title, headings with ids, nested and checked lists, code holding ----, a table, a titled warning, a captioned image, an equation and a footnote writes AsciiDoc, its markup in text escaped', () => {
  assert.equal(toAsciiDoc(DOC), `${WANT}\n`);
});

test('the AsciiDoc reads back as the same title, language, heading ids and code', () => {
  const { doc } = fromAsciiDoc(toAsciiDoc(DOC));
  assert.deepEqual([doc.title, doc.meta.lang], ['Release guide', 'en']);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map((b) => [b.level, b.id]), [[2, 'install'], [3, 'setup']]);
  const code = doc.blocks.find((b) => b.type === 'code');
  assert.deepEqual([code.value, code.lang], [CODE, 'python']);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'table').map((b) => b.head.length), [2]);
});

test('a directive in code, a list from 3, a callout in a callout, a level 1 heading, an empty item and markup in text', () => {
  assert.equal(toAsciiDoc([{ type: 'code', value: 'include::secret.txt[]\nok' }]), '----\n\\include::secret.txt[]\nok\n----\n');
  assert.equal(toAsciiDoc([{ type: 'list', ordered: true, start: 3, items: [[t('c')], [t('d')]] }]), '[start=3]\n. c\n. d\n');
  const inner = { type: 'callout', tone: 'note', title: 'Inner', content: [t('In')] };
  assert.equal(toAsciiDoc([{ type: 'callout', tone: 'tip', content: [t('Outer')], slots: { body: [inner] } }]), '[TIP]\n=====\nOuter\n\n.Inner\n[NOTE]\n====\nIn\n====\n=====\n');
  assert.equal(toAsciiDoc([{ type: 'heading', level: 1, content: [t('Top ==')] }]), '== Top =={empty}\n');
  assert.equal(toAsciiDoc([{ type: 'list', items: [{ content: [], children: [p(t('para'))] }, [t('[x] not a box')]] }]), '* {empty}\n+\npara\n* {empty}[x] not a box\n');
  assert.equal(toAsciiDoc([p(t('see link:x[y], https://a.example[b], term:: def, &amp; and (C) 2026'))]), 'see \\link:x[y], \\https://a.example[b], term:{empty}: def, \\&amp; and \\(C) 2026\n');
  assert.equal(toAsciiDoc([p(t('a+b', ['code']), t(' '), t('x*y', ['code']), t(' '), t('gone', ['strike']))]), '`a+b` `+x*y+` [.line-through]#gone#\n');
});

// The block types fromAsciiDoc carries, and the type each reads back as.
const READS_AS = { heading: 'heading', paragraph: 'paragraph', ingress: 'paragraph', eyebrow: 'paragraph', list: 'list', code: 'code', table: 'table', callout: 'callout', divider: 'divider', image: 'image' };

test('every golden of a block type fromAsciiDoc carries, written as AsciiDoc, reads back as that block type', () => {
  const found = goldenBlocks(new Set(Object.keys(READS_AS)));
  // No skip-pass (Z8): a golden of each type.
  assert.deepEqual(Object.keys(READS_AS).filter((type) => !found.some(({ block }) => block.type === type)), [], 'a type with no golden');
  const wrong = found.filter(({ block }) => JSON.stringify(fromAsciiDoc(toAsciiDoc([block])).doc.blocks.map((b) => b.type)) !== JSON.stringify([READS_AS[block.type]]));
  assert.deepEqual(wrong.map(({ file }) => file), []);
});

test('render --format asciidoc prints the doc as AsciiDoc', () => {
  const bin = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-asciidoc-'));
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, JSON.stringify({ title: 'Guide', blocks: [{ type: 'heading', level: 1, content: [t('Guide')] }, p(t('Use *this*'))] }));
  const r = spawnSync(process.execPath, [bin, 'render', file, '--format', 'asciidoc'], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '= Guide\n\n== Guide\n\nUse \\*this*\n');
});
