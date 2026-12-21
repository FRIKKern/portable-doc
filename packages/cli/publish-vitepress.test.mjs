// SPDX-License-Identifier: Apache-2.0
// publish --to vitepress: a folder of docs as a VitePress site source, pages with ::: containers, public/ and the sidebar.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fromMarkdown } from '@portable-doc/text';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';
import { vitepressDoc, vitepressText } from './publish-vitepress.js';

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const WORDS = 'Type {{ x }} or { } <b>bold</b> <!--@include: ../secret.md--> as words';

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function folder(docs) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-vitepress-')));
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
const tree = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).sort().filter((f) => fs.statSync(path.join(dir, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(dir, f), 'base64')]));

// Three docs in two levels: the top index (a callout, tabs, words with { } < >), guide/index and guide/setup.
const SITE = {
  'src/index.json': {
    title: 'Harbour',
    meta: { description: 'Boats <and> {{ tides }}' },
    blocks: [
      { type: 'paragraph', content: text('Install it', './guide/setup.json#install') },
      { type: 'image', src: './img/map.png', alt: 'A map' },
      { type: 'callout', tone: 'warning', title: 'Mind the tide', content: text('Low water at noon.') },
      { type: 'tabs', tabs: [{ label: 'npm', blocks: [{ type: 'paragraph', content: text('npm install harbour') }] }] },
      { type: 'paragraph', content: text(WORDS) },
      { type: 'paragraph', content: text(':::') },
      { type: 'paragraph', content: text('<<< @/secret.md') },
    ],
  },
  'src/img/map.png': png,
  'src/guide/index.json': { title: 'Guide', blocks: [{ type: 'paragraph', content: text('Back home', '../index.json') }] },
  'src/guide/setup.json': {
    title: 'Setup <b>',
    blocks: [
      { id: 'install', type: 'heading', level: 2, content: text('Install') },
      { type: 'code-tabs', tabs: [{ label: 'JS', language: 'js', value: 'run({{ a }});' }, { label: 'Shell', language: 'sh', value: 'harbour go' }] },
      { type: 'code', lang: 'html', value: '<!--@include: ../secret.md-->' },
      { type: 'image', src: '../img/map.png', alt: 'Map again' },
    ],
  },
};

// Every paragraph's words, at any depth (the ::: containers read back as callouts).
const paragraphs = (v) => (Array.isArray(v) ? v.flatMap(paragraphs) : v && typeof v === 'object' ? [...(v.type === 'paragraph' ? [v.content.map((n) => n.value).join('')] : []), ...Object.values(v).flatMap(paragraphs)] : []);

test('--to vitepress writes pages with front matter, ::: containers, ::: code-group, public/ images, routes and .vitepress/sidebar.json', async () => {
  const dir = folder(SITE);
  const r = await run(['publish', 'src', '--to', 'vitepress', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages, 1 image and \.vitepress\/sidebar\.json written for vitepress/);
  assert.deepEqual(JSON.parse(read(dir, 'site/.vitepress/sidebar.json')), [
    { text: 'Harbour', link: '/' },
    { text: 'guide', items: [{ text: 'Guide', link: '/guide/' }, { text: 'Setup &#60;b&#62;', link: '/guide/setup' }] },
  ]);
  const home = read(dir, 'site/index.md');
  assert.match(home, /^---\ntitle: "Harbour"\ndescription: "Boats \\u003cand> \{\{ tides \}\}"\n---\n\n:::: v-pre\n\n# Harbour\n\n\[Install it\]\(\/guide\/setup#install\)\n\n!\[A map\]\(\/img\/map\.png\)\n/);
  assert.match(home, /\n::: warning Mind the tide\n\nLow water at noon\.\n\n:::\n/);
  assert.match(home, /\n\*\*npm\*\*\n\nnpm install harbour\n/);
  assert.match(home, /\n::::\n$/);
  assert.match(read(dir, 'site/guide/index.md'), /\[Back home\]\(\/\)/);
  const setup = read(dir, 'site/guide/setup.md');
  assert.match(setup, /^---\ntitle: "Setup \\u003cb>"\n---\n/);
  assert.match(setup, /\n::: code-group\n\n```js \[JS\]\nrun\(\{\{ a \}\}\);\n```\n\n```sh \[Shell\]\nharbour go\n```\n\n:::\n/);
  assert.match(setup, /!\[Map again\]\(\/img\/map\.png\)/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'site/public/img/map.png')), png);

  // { } < > stay words: the body is v-pre, each < is &lt;, so no tag, include or snippet import is left in it.
  assert.doesNotMatch(home, /<b>|<!--|^<<</m);
  assert.match(home, /\nType \{\{ x \}\} or \{ \} &lt;b>bold&lt;\/b> &lt;!--@include: \.\.\/secret\.md--> as words\n/);
  assert.match(home, /\n\\:::\n\n\\<<< @\/secret\.md\n/);
  assert.match(setup, /\n<pre><code>&#60;!--@include: \.\.\/secret\.md--&#62;<\/code><\/pre>\n/);
  const back = paragraphs(fromMarkdown(home.replace(/^---\n[\s\S]*?\n---\n/, '')));
  for (const words of [WORDS, ':::', '<<< @/secret.md']) assert.ok(back.includes(words), JSON.stringify(back));
});

test('two runs give identical sites', async () => {
  const dir = folder(SITE);
  assert.equal((await run(['publish', 'src', '--to', 'vitepress', '-o', 'one'], dir)).status, 0);
  assert.equal((await run(['publish', 'src', '--to', 'vitepress', '-o', 'two'], dir)).status, 0);
  assert.deepEqual(tree(path.join(dir, 'two')), tree(path.join(dir, 'one')));
});

test('an image by ../ or through a symlink out of the folder is not copied, nor one VitePress would build', async () => {
  const dir = folder({
    'away.png': png,
    'src/page.md': 'x',
    'src/index.json': { title: 'Out', blocks: [{ type: 'image', src: '../away.png', alt: 'Up' }, { type: 'image', src: './link.png', alt: 'Linked' }, { type: 'image', src: './page.md', alt: 'Page' }] },
  });
  fs.symlinkSync(path.join(dir, 'away.png'), path.join(dir, 'src/link.png'));
  const r = await run(['publish', 'src', '--to', 'vitepress', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /image \.\.\/away\.png at \/blocks\/0 is not a file in the folder; not copied/);
  assert.match(r.stderr, /image \.\/link\.png at \/blocks\/1 is not a file in the folder; not copied/);
  assert.match(r.stderr, /image \.\/page\.md at \/blocks\/2 is not an image file \(VitePress could build it as a page or run it\); not copied/);
  assert.equal(fs.existsSync(path.join(dir, 'site/public')), false);
});

test('a long run of backticks with no closer of its length is read once, not again for each shorter opener and start', () => {
  const ticks = '`'.repeat(25_000);
  const open = `x \\< ${ticks}${'a'.repeat(25_000)}`;
  assert.equal(underBudget(250, () => vitepressText(open)), `x &lt; ${ticks}${'a'.repeat(25_000)}`);
  // The longest opener a later run closes: one backtick here, so the rest of the run is the span's code.
  const closed = `x ${ticks}<!--@include: y-->\` \\<`;
  assert.equal(underBudget(250, () => vitepressText(closed)), `x <code>${ticks.slice(1)}&#60;!--@include: y--&#62;</code> &lt;`);
});

test('code holding a long run of blank lines, in a callout or at the top, is written in linear time', () => {
  const lines = '\n'.repeat(50_000);
  const doc = { blocks: [{ type: 'callout', tone: 'tip', content: [], slots: { body: [{ type: 'code', value: `a${lines}b` }] } }, { type: 'code', value: `c${lines}d` }] };
  assert.equal(
    underBudget(250, () => vitepressDoc(doc, 'T')),
    `---\ntitle: "T"\n---\n\n:::: v-pre\n\n# T\n\n::: tip\n\n\`\`\`\na${lines}b\n\`\`\`\n\n:::\n\n\`\`\`\nc${lines}d\n\`\`\`\n\n::::\n`,
  );
});

test('many single-backtick spans after many distinct run lengths find each closer without reading every longer length', () => {
  const k = 300;
  const line = `x ${'`a'.repeat(2 * k * k)}${Array.from({ length: k }, (_, i) => `${'`'.repeat(i + 2)}a`).join('')}`;
  assert.equal(underBudget(250, () => vitepressText(line)), line);
  // The same spans each holding an include: every pair is a <code> element, the longer runs after them as written.
  const tail = Array.from({ length: k }, (_, i) => `${'`'.repeat(i + 2)}a`).join('');
  const spans = `x ${'`<!--@include: y-->` '.repeat(k * k)}${tail}`;
  assert.equal(underBudget(250, () => vitepressText(spans)), `x ${'<code>&#60;!--@include: y--&#62;</code> '.repeat(k * k)}${tail}`);
});
