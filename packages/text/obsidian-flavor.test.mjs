// toMarkdown's flavor: 'obsidian': a vault imported (portable-doc import of a folder) and written
// back with the flavor gives back its notes, whitespace aside: a folded callout, [[Note#Heading]]
// and [[Note#^id|words]] links, ![[img.png|300]], #tags, a ^summary id another note links to,
// $$ maths, a note embed and a footnote. render --flavor obsidian prints a note the same way.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from '../cli/index.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMarkdown, toMarkdown } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-obsidian-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const VAULT = {
  Home: [
    '# Home',
    '',
    '> [!tip]- Read first',
    '>',
    '> Start with [[Plan#Goals]] and the [[Plan#^summary|summary]].',
    '',
    '![[img.png|300]]',
    '',
    'Filed under #project/alpha and #inbox.',
    '',
  ].join('\n'),
  Plan: ['# Plan', '', '## Goals', '', 'Ship the import and the export together. ^summary', '', '- Read the vault', '- Write it back', '', '$$', 'E = mc^2', '$$', ''].join('\n'),
  Ideas: ['# Ideas', '', 'See [[Plan]] for the goals.[^1]', '', '![[Plan#Goals]]', '', '[^1]: Written in the vault.', ''].join('\n'),
};

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
// Whitespace aside: no spaces at line ends, one blank line between blocks, none around the note.
const tidy = (s) => s.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
// The ids the vault's notes link to as [[Note#^id]]: what a vault writer passes as linkedIds.
const LINKED = [...new Set(Object.values(VAULT).flatMap((md) => [...md.matchAll(/\[\[[^\]|#]*#\^([A-Za-z0-9-]+)/g)].map((m) => m[1])))];
const OBSIDIAN = { flavor: 'obsidian', linkedIds: LINKED };

const vault = path.join(tmp, 'vault');
const docs = path.join(tmp, 'docs');
fs.mkdirSync(vault);
for (const [name, md] of Object.entries(VAULT)) fs.writeFileSync(path.join(vault, `${name}.md`), md);

test('a three-note vault imported and written back with flavor obsidian gives back its notes', async () => {
  const r = await call(['import', vault, '-o', docs]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(LINKED, ['summary']);
  for (const [name, md] of Object.entries(VAULT)) {
    const doc = JSON.parse(fs.readFileSync(path.join(docs, `${name}.json`), 'utf8'));
    const out = toMarkdown(doc, OBSIDIAN);
    assert.equal(tidy(out), tidy(md), name);
    assert.deepEqual(fromMarkdown(out), doc.blocks, name);
  }
  const plan = JSON.parse(fs.readFileSync(path.join(docs, 'Plan.json'), 'utf8'));
  assert.ok(plan.blocks.some((b) => b.type === 'equation' && b.display === true && b.tex === 'E = mc^2'), JSON.stringify(plan.blocks));
});

test('render --flavor obsidian prints the note', async () => {
  const r = await call(['render', path.join(docs, 'Home.json'), '--flavor', 'obsidian']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(tidy(r.stdout), tidy(VAULT.Home));
  const bad = await call(['render', path.join(docs, 'Home.json'), '--flavor', 'obsidian', '--callouts', 'github']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--flavor obsidian writes its own callouts/);
});

test('a ^id is written where a link names it, or every one with blockIds all', () => {
  const blocks = fromMarkdown('Kept. ^kept\n\nLinked. ^near\n\nSee [[#^near]].');
  assert.equal(tidy(toMarkdown(blocks, { flavor: 'obsidian' })), 'Kept.\n\nLinked. ^near\n\nSee [[#^near]].');
  assert.equal(tidy(toMarkdown(blocks, { flavor: 'obsidian', blockIds: 'all' })), 'Kept. ^kept\n\nLinked. ^near\n\nSee [[#^near]].');
  const items = [{ type: 'list', items: [{ id: 'one', content: [{ type: 'text', value: 'First' }] }, { content: [{ type: 'text', value: 'Second' }] }] }];
  assert.equal(toMarkdown(items, { flavor: 'obsidian', blockIds: 'all' }), '- First ^one\n- Second\n');
});

test('a link to a .json doc is a wikilink to its note; a web link, a titled callout and inline maths are Obsidian forms', () => {
  const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
  const t = (value) => ({ type: 'text', value });
  const blocks = [
    { type: 'paragraph', content: [link('the plan', './Plan.json'), t(', '), link('Plan', './Plan.json'), t(', '), link('goals', './notes/Plan.json#Goals'), t(' and '), link('site', 'https://example.com')] },
    { type: 'callout', tone: 'warning', title: 'Mind the tide', collapsible: true, content: [t('Check the tables.')] },
    { type: 'equation', tex: 'a^2' },
  ];
  assert.equal(
    toMarkdown(blocks, { flavor: 'obsidian' }),
    '[[Plan|the plan]], [[Plan]], [[notes/Plan#Goals|goals]] and [site](https://example.com)\n\n> [!warning]+ Mind the tide\n> Check the tables.\n\n$a^2$\n',
  );
});

test('flavor obsidian refuses callouts and round-trip mode, and its options need it', () => {
  for (const options of [
    { flavor: 'obsidian', callouts: 'github' },
    { flavor: 'obsidian', mode: 'round-trip' },
    { flavor: 'obsidian', blockIds: 'some' },
    { blockIds: 'all' },
    { linkedIds: ['a'] },
    { flavor: 'obsidian', linkedIds: 'a' },
  ]) assert.throws(() => toMarkdown([], options), TypeError, JSON.stringify(options));
});

test('text holding $x$, $$x$$ or ==h== is written with \\$ and \\=\\=, so Obsidian shows the words and import reads them back', () => {
  const words = ['a $x$ ==h==', '$$x$$', 'costs $5 = $6', 'a=b ==', '\\$ \\= ==='];
  for (const value of words) {
    const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value }] }] };
    const out = toMarkdown(doc, { flavor: 'obsidian' });
    assert.doesNotMatch(out, /(^|[^\\])(\\\\)*(\$|==)/, out);
    assert.deepEqual(fromMarkdown(out), doc.blocks, out);
  }
  assert.equal(toMarkdown({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'a $x$ ==h==' }] }] }, { flavor: 'obsidian' }), 'a \\$x\\$ \\=\\=h\\=\\=\n');
  // Runs side by side, a heading, a cell and a callout title too.
  const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
  const doc = {
    blocks: [
      { type: 'paragraph', content: [t('a ='), t('=h=', ['bold']), t('= $'), t('x$')] },
      { type: 'heading', level: 2, content: [t('==h== $x$')] },
      { type: 'table', head: [[t('==h==')]], rows: [[[t('$x$')]]] },
      { type: 'callout', tone: 'info', title: '==h== $x$', content: [t('$$x$$')] },
    ],
  };
  const out = toMarkdown(doc, { flavor: 'obsidian' });
  assert.doesNotMatch(out.replace(/\*\*/g, ''), /(^|[^\\])(\\\\)*(\$|==)/, out);
});

test('a note written as [^n]: text joins a line break of any kind, and a long run of spaces, in linear time', () => {
  const doc = (text) => ({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'See [1].' }] }, { type: 'footnote', notes: [{ text }] }] });
  // \r alone, U+2028 and U+2029 end the definition's line too: each is one space, so the note reads back.
  for (const [text, line] of [
    ['a\rb', 'a b'],
    ['a   b', 'a b'],
    ['a b', 'a b'],
    ['a \r\n\t b', 'a b'],
    ['a  b', 'a  b'],
  ]) {
    const out = toMarkdown(doc(text), { flavor: 'obsidian' });
    assert.equal(out, `See [^1].\n\n[^1]: ${line}\n`, JSON.stringify(text));
    assert.deepEqual(fromMarkdown(out), doc(line).blocks, out);
  }
  // A run of spaces with no line break is kept, and read once, not once per space.
  const spaces = ' '.repeat(200_000);
  const out = underBudget(200, () => toMarkdown(doc(`a${spaces}b`), { flavor: 'obsidian' }));
  assert.equal(out, `See [^1].\n\n[^1]: a${spaces}b\n`);
});
