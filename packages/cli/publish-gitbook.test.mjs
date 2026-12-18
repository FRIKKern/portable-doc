// SPDX-License-Identifier: Apache-2.0
// publish --to gitbook: a folder of docs as a GitBook space, pages with {% hint %} and {% tabs %}, assets and SUMMARY.md.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fromMarkdown } from '@portable-doc/text';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';
import { gitbookDoc, gitbookText } from './publish-gitbook.js';

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const WORDS = 'Type {% hint %} or {{ name }} { } <b>bold</b> as words';

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function folder(docs) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-gitbook-')));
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
const SPACE = {
  'src/index.json': {
    title: 'Harbour',
    blocks: [
      { type: 'paragraph', content: text('Install it', './guide/setup.json#install') },
      { type: 'image', src: './img/map.png', alt: 'A map' },
      { type: 'callout', tone: 'warning', title: 'Mind the tide', content: text('Low water at noon.') },
      { type: 'tabs', tabs: [{ label: 'npm', blocks: [{ type: 'paragraph', content: text('npm install harbour') }] }, { label: 'yarn', blocks: [{ type: 'paragraph', content: text('yarn add harbour') }] }] },
      { type: 'paragraph', content: text(WORDS) },
    ],
  },
  'src/img/map.png': png,
  'src/guide/index.json': { title: 'Guide', blocks: [{ type: 'paragraph', content: text('Back home', '../index.json') }] },
  'src/guide/setup.json': {
    title: 'Setup',
    blocks: [
      { id: 'install', type: 'heading', level: 2, content: text('Install') },
      { type: 'code-tabs', tabs: [{ label: 'JS', language: 'js', value: 'run({});' }] },
      { type: 'expandable', summary: 'More', blocks: [{ type: 'paragraph', content: text('Hidden words') }] },
      { type: 'image', src: '../img/map.png', alt: 'Map again' },
    ],
  },
};

const blocksOf = (md) => fromMarkdown(md);
const words = (blocks) => JSON.stringify(blocks);

test('--to gitbook writes pages, SUMMARY.md nested by folder, {% hint %}, {% tabs %}, assets and rewritten links; import reads them back', async () => {
  const dir = folder(SPACE);
  const r = await run(['publish', 'src', '--to', 'gitbook', '-o', 'space'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages, 1 image and SUMMARY\.md written for gitbook/);
  assert.equal(read(dir, 'space/SUMMARY.md'), '# Table of contents\n\n* [Harbour](README.md)\n* [Guide](guide/README.md)\n  * [Setup](guide/setup.md)\n');
  const home = read(dir, 'space/README.md');
  assert.match(home, /^# Harbour\n\n\[Install it\]\(\.\/guide\/setup\.md#install\)\n\n!\[A map\]\(\.\/\.gitbook\/assets\/img\/map\.png\)\n/);
  assert.match(home, /\n\{% hint style="warning" %\}\n\*\*Mind the tide\*\*\n\nLow water at noon\.\n\{% endhint %\}\n/);
  assert.match(home, /\n\{% tabs %\}\n\{% tab title="npm" %\}\nnpm install harbour\n\{% endtab %\}\n\n\{% tab title="yarn" %\}\nyarn add harbour\n\{% endtab %\}\n\{% endtabs %\}\n/);
  assert.match(read(dir, 'space/guide/README.md'), /\[Back home\]\(\.\.\/README\.md\)/);
  const setup = read(dir, 'space/guide/setup.md');
  assert.match(setup, /\{% tabs %\}\n\{% tab title="JS" %\}\n```js\nrun\(\{\}\);\n```\n\{% endtab %\}\n\{% endtabs %\}/);
  assert.match(setup, /<details>\n<summary>More<\/summary>\n\nHidden words\n\n<\/details>/);
  assert.match(setup, /!\[Map again\]\(\.\.\/\.gitbook\/assets\/img\/map\.png\)/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'space/.gitbook/assets/img/map.png')), png);

  // The Markdown import reads GitBook's tags: the callout, the tabs and every word come back; { } < > stay words.
  const back = blocksOf(home);
  const callouts = back.filter((b) => b.type === 'callout');
  assert.equal(callouts.length, 1);
  assert.equal(callouts[0].tone, 'warning');
  assert.match(words(callouts[0]), /Mind the tide[\s\S]*Low water at noon\./);
  const tabs = back.find((b) => b.type === 'tabs');
  assert.deepEqual(tabs.tabs.map((t) => t.label), ['npm', 'yarn']);
  assert.match(words(tabs), /npm install harbour[\s\S]*yarn add harbour/);
  assert.ok(back.some((b) => b.type === 'paragraph' && b.content.map((n) => n.value).join('') === WORDS), words(back));
  const again = blocksOf(setup);
  assert.equal(again.find((b) => b.type === 'expandable').summary, 'More');
  assert.match(words(again), /run\(\{\}\);/);
});

test('two runs give identical spaces', async () => {
  const dir = folder(SPACE);
  assert.equal((await run(['publish', 'src', '--to', 'gitbook', '-o', 'one'], dir)).status, 0);
  assert.equal((await run(['publish', 'src', '--to', 'gitbook', '-o', 'two'], dir)).status, 0);
  assert.deepEqual(tree(path.join(dir, 'two')), tree(path.join(dir, 'one')));
});

test('an image by ../ or through a symlink out of the folder is not copied', async () => {
  const dir = folder({
    'away.png': png,
    'src/index.json': { title: 'Out', blocks: [{ type: 'image', src: '../away.png', alt: 'Up' }, { type: 'image', src: './link.png', alt: 'Linked' }] },
  });
  fs.symlinkSync(path.join(dir, 'away.png'), path.join(dir, 'src/link.png'));
  const r = await run(['publish', 'src', '--to', 'gitbook', '-o', 'space'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /image \.\.\/away\.png at \/blocks\/0 is not a file in the folder; not copied/);
  assert.match(r.stderr, /image \.\/link\.png at \/blocks\/1 is not a file in the folder; not copied/);
  assert.equal(fs.existsSync(path.join(dir, 'space/.gitbook')), false);
});

test('a long run of backticks with no closer of its length is read once, not again for each shorter opener and start', () => {
  const ticks = '`'.repeat(25_000);
  const open = `x {{ ${ticks}${'a'.repeat(25_000)} {%`;
  assert.equal(underBudget(250, () => gitbookText(open)), `x \\{{ ${ticks}${'a'.repeat(25_000)} \\{%`);
  // The longest opener a later run closes: one backtick here, so the {{ before it is code and stays as written.
  const closed = `{% ${ticks}{{\` {%`;
  assert.equal(underBudget(250, () => gitbookText(closed)), `\\{% ${ticks}{{\` \\{%`);
  // Many closed spans, then runs of each length from 2 to 300, none closed as no later run is as short.
  const spans = '`{{` '.repeat(20_000);
  let stair = '';
  for (let k = 2; k <= 300; k++) stair += `${'`'.repeat(k)} {{ `;
  assert.equal(underBudget(250, () => gitbookText(`{{ ${spans}${stair}`)), `\\{{ ${spans}${stair.replaceAll('{{', '\\{{')}`);
});

test('code holding a long run of blank lines, in a callout or an expandable, is written in linear time', () => {
  const lines = '\n'.repeat(50_000);
  const blocks = [
    { type: 'callout', content: [], slots: { body: [{ type: 'code', value: `a${lines}b` }] } },
    { type: 'expandable', summary: 'S', blocks: [{ type: 'code', value: `c${lines}d` }] },
  ];
  assert.equal(
    underBudget(250, () => gitbookDoc(blocks, 'T')),
    `# T\n\n{% hint style="info" %}\n\`\`\`\na${lines}b\n\`\`\`\n{% endhint %}\n\n<details>\n<summary>S</summary>\n\n\`\`\`\nc${lines}d\n\`\`\`\n\n</details>\n`,
  );
});

test('blocks nested hundreds deep are written once, not again at each depth they sit in', () => {
  const code = { type: 'code', value: `a${'\n'.repeat(100_000)}b` };
  const fence = `\`\`\`\na${'\n'.repeat(100_000)}b\n\`\`\``;
  // An expandable, a callout and tabs in turn, 600 deep: none in a list item, so no line has a pad.
  let blocks = [code];
  let want = fence;
  for (let i = 0; i < 200; i++) {
    blocks = [{ type: 'expandable', summary: 'S', blocks: [{ type: 'callout', content: [], slots: { body: [{ type: 'tabs', tabs: [{ label: 'L', blocks }] }] } }] }];
    want = `<details>\n<summary>S</summary>\n\n{% hint style="info" %}\n{% tabs %}\n{% tab title="L" %}\n${want}\n{% endtab %}\n{% endtabs %}\n{% endhint %}\n\n</details>`;
  }
  assert.equal(underBudget(250, () => gitbookDoc(blocks, 'T')), `# T\n\n${want}\n`);
  // A callout in a list item, 600 deep: each line under each item's two-space pad, an empty line under none.
  blocks = [code];
  for (let i = 0; i < 600; i++) blocks = [{ type: 'list', items: [{ content: [{ type: 'callout', content: [], slots: { body: blocks } }] }] }];
  const opens = Array.from({ length: 600 }, (_, k) => `${'  '.repeat(k)}- {% hint style="info" %}`);
  const closes = Array.from({ length: 600 }, (_, k) => `${'  '.repeat(600 - k)}{% endhint %}`);
  const pad = '  '.repeat(600);
  const lines = [...opens, `${pad}\`\`\``, `${pad}a`, ...Array(99_999).fill(''), `${pad}b`, `${pad}\`\`\``, ...closes];
  assert.equal(underBudget(250, () => gitbookDoc(blocks, 'T')), `# T\n\n${lines.join('\n')}\n`);
});
