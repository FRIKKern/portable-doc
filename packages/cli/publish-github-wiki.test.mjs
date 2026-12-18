// SPDX-License-Identifier: Apache-2.0
// publish --to github-wiki: a folder of docs as a GitHub wiki, Home.md, hyphen-named pages, [[links]], images/ and _Sidebar.md.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';
import { pageName, pageNames, sidebar, wikiLinks } from './publish-wiki.js';

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function folder(docs) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-wiki-')));
  made.push(dir);
  for (const [name, body] of Object.entries(docs)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }
  return dir;
}

async function run(args, cwd) {
  const r = { stdout: '', stderr: '' };
  const was = process.cwd();
  process.chdir(cwd);
  try {
    r.status = await main(args, { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  } finally {
    process.chdir(was);
  }
  return r;
}
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');

// Three docs: the index links Setup, Setup links High tides and shows an image, High tides a [[setup]] wikilink back.
const HARBOUR = {
  'src/index.json': { title: 'Harbour guide', blocks: [{ type: 'paragraph', content: text('Setup', './guide/setup.json') }] },
  'src/guide/setup.json': { title: 'Setup', blocks: [{ type: 'paragraph', content: text('High tides', '../harbour/tides.json') }, { type: 'image', src: './img/map.png', alt: 'A map' }] },
  'src/guide/img/map.png': png,
  'src/harbour/tides.json': {
    title: 'High tides',
    blocks: [
      { id: 'high-water', type: 'heading', level: 2, content: text('High water') },
      { type: 'paragraph', content: [...text('Back to '), { type: 'wikilink', target: 'setup', children: text('Setup') }] },
    ],
  },
};

test('--to github-wiki writes Home.md, hyphen-named pages with [[links]], the image under images/ and _Sidebar.md in outline order; import reads it back', async () => {
  const dir = folder(HARBOUR);
  const r = await run(['publish', 'src', '--to', 'github-wiki', '-o', 'wiki'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages, 1 image and _Sidebar\.md written for github-wiki/);
  assert.equal(read(dir, 'wiki/Home.md'), '[[Setup]]\n');
  assert.equal(read(dir, 'wiki/Setup.md'), '[[High tides]]\n\n![A map](./images/guide/img/map.png)\n');
  assert.equal(read(dir, 'wiki/High-tides.md'), '## High water\n\nBack to [[Setup]]\n');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'wiki/images/guide/img/map.png')), png);
  assert.equal(read(dir, 'wiki/_Sidebar.md'), '- guide\n  - [[Setup]]\n- harbour\n  - [[High tides]]\n- [[Harbour guide|Home]]\n');

  // The wiki import reads each page back: the same blocks, each [[link]] a link to the doc of a page the wiki holds.
  const back = await run(['import', 'wiki', '-o', 'back'], dir);
  assert.equal(back.status, 0, back.stderr);
  const pages = { Home: 'src/index.json', Setup: 'src/guide/setup.json', 'High-tides': 'src/harbour/tides.json' };
  const hrefs = [];
  for (const [page, src] of Object.entries(pages)) {
    const doc = JSON.parse(read(dir, `back/${page}.json`));
    assert.deepEqual(doc.blocks.map((b) => b.type), HARBOUR[src].blocks.map((b) => b.type), page);
    for (const b of doc.blocks) for (const n of b.content ?? []) if (n.type === 'link') hrefs.push(n.href);
  }
  assert.deepEqual(hrefs, ['./Setup.json', './High-tides.json', './Setup.json']);
  for (const href of hrefs) assert.ok(fs.existsSync(path.join(dir, 'back', href)), href);
  assert.equal(JSON.parse(read(dir, 'back/Setup.json')).blocks[1].src, './images/guide/img/map.png');
});

test('--to github-wiki: [[words|Page#anchor]], -2 on a clash, a Markdown link in a table, an unknown [[page]] kept; --dry-run and --force', async () => {
  const dir = folder({
    'src/a.json': {
      title: 'Start',
      blocks: [
        { type: 'paragraph', content: [...text('Read', './b.json#high-water'), ...text(' or '), { type: 'wikilink', target: 'Nowhere', children: text('Nowhere') }] },
        { type: 'table', rows: [[text('Low', './c.json')]] },
      ],
    },
    'src/b.json': { title: 'Tides', blocks: [{ id: 'high-water', type: 'heading', level: 2, content: text('High water') }] },
    'src/c.json': { title: 'tides', blocks: [{ type: 'paragraph', content: text('Low water.') }] },
  });
  fs.mkdirSync(path.join(dir, 'wiki'));
  fs.writeFileSync(path.join(dir, 'wiki/Home.md'), 'Written by hand.\n');
  const refused = await run(['publish', 'src', '--to', 'github-wiki', '-o', 'wiki'], dir);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Home\.md: publish did not write it, or it changed since; not overwritten \(--force overwrites it\)/);
  assert.equal(read(dir, 'wiki/Home.md'), 'Written by hand.\n');

  const dry = await run(['publish', 'src', '--to', 'github-wiki', '-o', 'wiki', '--dry-run'], dir);
  assert.equal(dry.status, 1);
  assert.deepEqual(dry.stdout.trim().split('\n').sort(), ['would write wiki/Tides.md', 'would write wiki/_Sidebar.md', 'would write wiki/tides-2.md']);

  const forced = await run(['publish', 'src', '--to', 'github-wiki', '-o', 'wiki', '--force'], dir);
  assert.equal(forced.status, 0, forced.stderr);
  const home = read(dir, 'wiki/Home.md');
  assert.match(home, /^\[\[Read\|Tides#high-water\]\] or \[\[Nowhere\]\]\n/);
  assert.match(home, /\| \[Low\]\(\.\/tides-2\) \|/);
  assert.equal(read(dir, 'wiki/_Sidebar.md'), '- [[Start|Home]]\n- [[Tides]]\n- [[tides|tides 2]]\n');
});

const SENTINEL = 'https://publish-0123456789abcdef.invalid/';
const TARGETS = [{ name: 'Tides', anchor: '' }, { name: 'High-water', anchor: 'x' }];

test('github-wiki page names, clashes and links keep their exact form at the edges', () => {
  for (const [title, name] of [['', ''], ['\n', ''], ['\r\n', ''], ['-._', ''], ['_.-a._-', 'a._'], ['a_.-', 'a_'], ['. Tides .', 'Tides'], ['__proto__', 'proto__'], ['\u2028Tides\u2029', 'Tides'], ['\ud83d-', '\ud83d']]) {
    assert.equal(pageName(title), name, JSON.stringify(title));
  }
  const docs = [['a', 'Tides'], ['b', 'tides'], ['c', 'Tides-2'], ['d', 'TIDES'], ['e', 'Tides'], ['f', 'home'], ['g', '__proto__'], ['h', '__proto__']];
  assert.deepEqual(
    [...pageNames(docs.map(([id, title]) => ({ id, title })))],
    [['a', 'Tides'], ['b', 'tides-2'], ['c', 'Tides-2-2'], ['d', 'TIDES-3'], ['e', 'Tides-4'], ['f', 'home-2'], ['g', 'proto__'], ['h', 'proto__-2']],
  );
  for (const [md, out] of [
    [`[a\\]b](${SENTINEL}0)`, '[a\\]b](./Tides)'],
    [`[a\\\nb](${SENTINEL}0)`, '[a\\\nb](./Tides)'],
    [`[a\\\rb](${SENTINEL}0)`, '[a\\\rb](./Tides)'],
    [`[\\[a](<${SENTINEL}1>) and [b](${SENTINEL}0`, '[\\[a](./High-water#x) and [b](./Tides'],
    [`x\n| [Low](${SENTINEL}0) |\n[Tides](${SENTINEL}0)`, 'x\n| [Low](./Tides) |\n[[Tides]]'],
  ]) {
    assert.equal(wikiLinks(md, SENTINEL, TARGETS), out, JSON.stringify(md));
  }
});

test('a github-wiki page name holding a long run of - or . is cut in linear time', () => {
  const n = 100_000;
  assert.equal(underBudget(250, () => pageName(`_.-a${'.'.repeat(n)}b${'-.'.repeat(n)}`)), `a${'.'.repeat(n)}b`);
});

test('many docs of one title get their github-wiki page names -2, -3, … in linear time', () => {
  const n = 12_000;
  const names = underBudget(250, () => pageNames(Array.from({ length: n }, (_, i) => ({ id: `d${i}`, title: i % 2 ? 'tides' : 'Tides' }))));
  assert.deepEqual([...names.values()], Array.from({ length: n }, (_, i) => (i === 0 ? 'Tides' : `${i % 2 ? 'tides' : 'Tides'}-${i + 1}`)));
});

test('github-wiki links: link words holding a long run of \\[, and many links on one line, are read in linear time', () => {
  const n = 60_000;
  const escaped = `[${'\\['.repeat(n)}](${SENTINEL}0)`;
  assert.equal(underBudget(250, () => wikiLinks(escaped, SENTINEL, TARGETS)), `[${'\\['.repeat(n)}](./Tides)`);
  const unclosed = `[${'\\['.repeat(n)}`;
  assert.equal(underBudget(250, () => wikiLinks(unclosed, SENTINEL, TARGETS)), unclosed);
  const k = 30_000;
  const line = `x${`[w](${SENTINEL}0) `.repeat(k)}\n|${`[w](${SENTINEL}0) `.repeat(k)}`;
  assert.equal(underBudget(250, () => wikiLinks(line, SENTINEL, TARGETS)), `x${'[[w|Tides]] '.repeat(k)}\n|${'[w](./Tides) '.repeat(k)}`);
});

test('github-wiki links: a long sentinel that nearly matches at each ]( is found in linear time', () => {
  const n = 20_000;
  const sentinel = `${'[]('.repeat(n)}z`;
  const md = '[]('.repeat(2 * n);
  assert.equal(underBudget(250, () => wikiLinks(md, sentinel, TARGETS)), md);
  const linked = `[w](${sentinel}0) ${md} ${sentinel}1`;
  assert.equal(underBudget(250, () => wikiLinks(linked, sentinel, TARGETS)), `[[w|Tides]] ${md} ./High-water#x`);
});

test('a deep github-wiki _Sidebar.md is written in linear time, and deeper than the stack would let a call per folder go', () => {
  const names = new Map([['page', 'Page'], ['leaf', 'Leaf']]);
  const outline = (depth, width) => {
    let items = [{ id: 'leaf', title: 'Leaf' }];
    for (let i = depth - 1; i >= 0; i--) items = [{ folder: `f${i}`, items: [...Array.from({ length: width }, () => ({ id: 'page', title: 'Page' })), ...items] }];
    let want = '';
    for (let i = 0; i < depth; i++) want += `${'  '.repeat(i)}- f${i}\n${`${'  '.repeat(i + 1)}- [[Page]]\n`.repeat(width)}`;
    return { items, want: `${want}${'  '.repeat(depth)}- [[Leaf]]\n` };
  };
  const wide = outline(1500, 4);
  assert.equal(underBudget(250, () => sidebar(wide.items, names)), wide.want);
  const deep = outline(3000, 1);
  assert.equal(underBudget(250, () => sidebar(deep.items, names)), deep.want);
});
