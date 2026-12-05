// SPDX-License-Identifier: Apache-2.0
// publish --to gitbook: a folder of docs as a GitBook space, pages with {% hint %} and {% tabs %}, assets and SUMMARY.md.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fromMarkdown } from '@portable-doc/text';
import { main } from './index.js';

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
