// SPDX-License-Identifier: Apache-2.0
// publish --to starlight: a folder of docs as an Astro Starlight content tree, .mdx pages, images and starlight-sidebar.json.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { mdxSafe, starlightMdx, starlightRoute } from './publish-starlight.js';

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const para = (value, href) => ({ type: 'paragraph', content: text(value, href) });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function folder(docs) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-starlight-')));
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
const files = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((rel) => [rel, fs.statSync(path.join(dir, rel)).isFile() ? fs.readFileSync(path.join(dir, rel)) : null]);

// Three docs in guide/: the index links Setup; Setup shows a callout, tabs, steps, cards and an image, and links Tides' heading.
const GUIDE = {
  'src/guide/index.json': { title: 'Guide', meta: { description: 'All about the harbour' }, blocks: [para('Setup', './Setup.json')] },
  'src/guide/Setup.json': {
    title: 'Setup',
    meta: { draft: true },
    blocks: [
      para('High tides', './tides.json#high-water'),
      { type: 'callout', tone: 'warning', title: 'Back up', content: text('Check the chart.') },
      { type: 'tabs', tabs: [{ label: 'npm', blocks: [para('Run npm.')] }, { label: 'Say "hi"', blocks: [para('Hi.')] }] },
      { type: 'steps', steps: [{ title: 'Install', blocks: [para('Get it.')] }, { title: 'Run' }] },
      { type: 'cards', items: [{ title: 'Tides', text: 'Twice a day.' }] },
      { type: 'image', src: './img/map.png', alt: 'A map' },
    ],
  },
  'src/guide/img/map.png': png,
  'src/guide/tides.json': { title: 'High tides', blocks: [{ id: 'high-water', type: 'heading', level: 2, content: text('High water') }, para('Back', './index.json')] },
};

test('--to starlight writes .mdx pages with front matter, asides, components and routes, the image and the sidebar; a second run gives the same bytes', async () => {
  const dir = folder(GUIDE);
  const r = await run(['publish', 'src', '--to', 'starlight', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages, 1 image and starlight-sidebar\.json written for starlight/);
  const docs = 'site/src/content/docs/guide';
  assert.equal(read(dir, `${docs}/index.mdx`), '---\ntitle: "Guide"\ndescription: "All about the harbour"\nsidebar:\n  order: 2\n---\n[Setup](/guide/setup/)\n');
  assert.equal(
    read(dir, `${docs}/Setup.mdx`),
    [
      '---\ntitle: "Setup"\nsidebar:\n  order: 1\ndraft: true\n---\nimport { Card, CardGrid, Steps, TabItem, Tabs } from \'@astrojs/starlight/components\';',
      '[High tides](/guide/tides/#high-water)',
      ':::caution[Back up]\n\nCheck the chart.\n\n:::',
      '<Tabs>\n<TabItem label="npm">\n\nRun npm.\n\n</TabItem>\n<TabItem label={"Say \\"hi\\""}>\n\nHi.\n\n</TabItem>\n</Tabs>',
      '<Steps>\n\n1. **Install**\n\n   Get it.\n2. **Run**\n\n</Steps>',
      '<CardGrid>\n<Card title="Tides">\n\nTwice a day.\n\n</Card>\n</CardGrid>',
      '![A map](./img/map.png)\n',
    ].join('\n\n'),
  );
  assert.equal(read(dir, `${docs}/tides.mdx`), '---\ntitle: "High tides"\nsidebar:\n  order: 3\n---\n## High water\n\n[Back](/guide/)\n');
  assert.deepEqual(fs.readFileSync(path.join(dir, `${docs}/img/map.png`)), png);
  assert.deepEqual(JSON.parse(read(dir, 'site/starlight-sidebar.json')), [
    { label: 'guide', items: [{ label: 'Setup', link: '/guide/setup/' }, { label: 'Guide', link: '/guide/' }, { label: 'High tides', link: '/guide/tides/' }] },
  ]);

  const again = await run(['publish', 'src', '--to', 'starlight', '-o', 'site2'], dir);
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(files(path.join(dir, 'site2')), files(path.join(dir, 'site')));
});

test("the doc's { } < > are escaped for MDX outside code; code, quotes and the writer's <br> stay as MDX reads them", () => {
  const page = starlightMdx(
    {
      blocks: [
        para('Use {props} and <Comp /> or a > b'),
        { type: 'paragraph', content: [{ type: 'code', value: '<b>{c}</b>' }] },
        { type: 'code', language: 'js', code: 'if (a < b) { run(); }' },
        { type: 'callout', tone: 'danger', title: 'Not {this}', content: text('<x>'), slots: { body: [{ type: 'callout', tone: 'success', content: text('ok') }] } },
        { type: 'cards', items: [{ title: 'A <b>', text: '{c}' }] },
      ],
    },
    'T {x}',
    1,
  );
  assert.equal(
    page,
    [
      '---\ntitle: "T {x}"\nsidebar:\n  order: 1\n---\nimport { Card, CardGrid } from \'@astrojs/starlight/components\';',
      'Use \\{props\\} and \\<Comp /\\> or a \\> b',
      '`<b>{c}</b>`',
      '```js\nif (a < b) { run(); }\n```',
      '::::danger[Not \\{this\\}]\n\n\\<x\\>\n\n:::tip\n\nok\n\n:::\n\n::::',
      '<CardGrid>\n<Card title={"A <b>"}>\n\n\\{c\\}\n\n</Card>\n</CardGrid>\n',
    ].join('\n\n'),
  );
  assert.equal(mdxSafe('> quoted {a}\n\n| x |\n| --- |\n| a<br>b |\n\n   ```\n   {kept}\n   ```'), '> quoted \\{a\\}\n\n| x |\n| --- |\n| a<br />b |\n\n   ```\n   {kept}\n   ```');
  assert.equal(starlightRoute('index'), '/');
  assert.equal(starlightRoute('Guide/My Page'), '/guide/my-page/');
});
