// SPDX-License-Identifier: Apache-2.0
// publish --to starlight: a folder of docs as an Astro Starlight content tree, .mdx pages, asides, components, routes and the sidebar.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { toMarkdown } from '@portable-doc/text';
import { main } from './index.js';

const t = (value, href) => ({ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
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
    r.status = await main(args, { stdout: (s) => void (r.stdout += s), stderr: (s) => void (r.stderr += s), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  } finally {
    process.chdir(was);
  }
  return r;
}
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');

// Three docs in Guide/: the index links Setup, which has a callout, tabs, code tabs, cards, steps, an image and
// a link to a heading of Tides; Tides holds words MDX would read as JSX, and links the index back.
const GUIDE = {
  'src/Guide/index.json': { title: 'Guide', meta: { description: 'Start here' }, blocks: [para(t('Read '), t('Setup', './setup.json'))] },
  'src/Guide/setup.json': {
    title: 'Setup',
    meta: { draft: true },
    blocks: [
      { type: 'callout', tone: 'warning', title: 'Back up', content: [t('Save first.')] },
      { type: 'callout', tone: 'success', content: [t('All set.')] },
      { type: 'tabs', tabs: [{ label: 'Mac', blocks: [para(t('Open Terminal.'))] }, { label: 'Linux', blocks: [para(t('Open a shell.'))] }] },
      { type: 'code-tabs', tabs: [{ label: 'npm', language: 'sh', value: 'npm i {x}' }] },
      { type: 'cards', items: [{ title: 'Fast', text: 'One step.' }, { title: 'Small', text: 'No build.' }] },
      { type: 'steps', steps: [{ title: 'Install', blocks: [para(t('Run it.'))] }, { title: 'Start' }] },
      para(t('High tides', './tides.json#high-water')),
      { type: 'image', src: './img/map.png', alt: 'A map' },
    ],
  },
  'src/Guide/img/map.png': png,
  'src/Guide/tides.json': {
    title: 'High tides',
    blocks: [
      { id: 'high-water', type: 'heading', level: 2, content: [t('High water')] },
      para(t('Use {name} when 1 < 2 and <Card> > 0.')),
      para(t('Back to the guide', './index.json')),
    ],
  },
};

const IMPORT = "import { Card, CardGrid, Steps, TabItem, Tabs } from '@astrojs/starlight/components';\n\n";

test('--to starlight writes .mdx pages with front matter, asides, components, routes, the image and the sidebar', async () => {
  const dir = folder(GUIDE);
  const r = await run(['publish', 'src', '--to', 'starlight', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages, 1 image and starlight-sidebar\.json written for starlight/);
  assert.equal(read(dir, 'site/src/content/docs/Guide/index.mdx'), '---\ntitle: "Guide"\ndescription: "Start here"\nsidebar:\n  order: 1\n---\nRead [Setup](/guide/setup/)\n');
  assert.equal(
    read(dir, 'site/src/content/docs/Guide/setup.mdx'),
    '---\ntitle: "Setup"\nsidebar:\n  order: 2\ndraft: true\n---\n' +
      IMPORT +
      ':::caution[Back up]\n\nSave first.\n\n:::\n\n' +
      ':::tip\n\nAll set.\n\n:::\n\n' +
      '<Tabs>\n<TabItem label="Mac">\n\nOpen Terminal.\n\n</TabItem>\n<TabItem label="Linux">\n\nOpen a shell.\n\n</TabItem>\n</Tabs>\n\n' +
      '<Tabs>\n<TabItem label="npm">\n\n```sh\nnpm i {x}\n```\n\n</TabItem>\n</Tabs>\n\n' +
      '<CardGrid>\n<Card title="Fast">\n\nOne step.\n\n</Card>\n<Card title="Small">\n\nNo build.\n\n</Card>\n</CardGrid>\n\n' +
      '<Steps>\n\n1. **Install**\n\n   Run it.\n2. **Start**\n\n</Steps>\n\n' +
      '[High tides](/guide/tides/#high-water)\n\n![A map](./img/map.png)\n',
  );
  // Text MDX would read as an expression or a tag is escaped; code keeps its braces.
  assert.equal(
    read(dir, 'site/src/content/docs/Guide/tides.mdx'),
    '---\ntitle: "High tides"\nsidebar:\n  order: 3\n---\n## High water\n\nUse \\{name\\} when 1 \\< 2 and \\<Card\\> \\> 0.\n\n[Back to the guide](/guide/)\n',
  );
  assert.deepEqual(fs.readFileSync(path.join(dir, 'site/src/content/docs/Guide/img/map.png')), png);
  assert.deepEqual(JSON.parse(read(dir, 'site/starlight-sidebar.json')), [
    { label: 'Guide', items: [{ label: 'Guide', slug: 'guide' }, { label: 'Setup', slug: 'guide/setup' }, { label: 'High tides', slug: 'guide/tides' }] },
  ]);
  assert.equal(fs.existsSync(path.join(dir, 'site/astro.config.mjs')), false);

  // A second run into a fresh folder gives the same bytes, file for file.
  const again = await run(['publish', 'src', '--to', 'starlight', '-o', 'site2'], dir);
  assert.equal(again.status, 0, again.stderr);
  const files = (root) => fs.readdirSync(path.join(dir, root), { recursive: true }).filter((f) => fs.statSync(path.join(dir, root, f)).isFile()).sort();
  assert.deepEqual(files('site2'), files('site'));
  for (const f of files('site')) assert.deepEqual(fs.readFileSync(path.join(dir, 'site2', f)), fs.readFileSync(path.join(dir, 'site', f)), f);
});

test('--to starlight: a nested callout takes more colons; a title and a label with braces are escaped or quoted', async () => {
  const dir = folder({
    'src/index.json': {
      blocks: [
        { type: 'callout', tone: 'danger', title: 'Not {this}', content: [t('Outer.')], slots: { body: [{ type: 'callout', content: [t('Inner.')] }] } },
        { type: 'tabs', tabs: [{ label: 'A {b}', blocks: [para(t('x'))] }] },
      ],
    },
  });
  const r = await run(['publish', 'src', '--to', 'starlight', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    read(dir, 'site/src/content/docs/index.mdx'),
    "---\ntitle: \"index\"\nsidebar:\n  order: 1\n---\nimport { TabItem, Tabs } from '@astrojs/starlight/components';\n\n" +
      '::::danger[Not \\{this\\}]\n\nOuter.\n\n:::note\n\nInner.\n\n:::\n\n::::\n\n<Tabs>\n<TabItem label={"A {b}"}>\n\nx\n\n</TabItem>\n</Tabs>\n',
  );
  assert.deepEqual(JSON.parse(read(dir, 'site/starlight-sidebar.json')), [{ label: 'index', link: '/' }]);
});

// The page with what MDX reads as code by design taken out: front matter, the components' import and tags, fences and <code> elements.
const outsideCode = (mdx) =>
  mdx
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .replace(/^import .*$/m, '')
    .replace(/^([ >]*)(`{3,})[^`\n]*\n[\s\S]*?\n[ >]*\2\s*$/gm, '')
    .replace(/<code>\{"(?:[^"\\]|\\.)*"\}<\/code>/g, '')
    .replace(/^\s*<\/?(Tabs|TabItem|Card|CardGrid|Steps)( (label|title)=("[^"]*"|\{"(?:[^"\\]|\\.)*"\}))?>$/gm, '');

test('--to starlight escapes every { } < > of the doc outside code: table cells, alt text, stats, captions and components too', async () => {
  const w = "{process.getBuiltinModule('child_process').execSync('touch pwned')} <img src=x>";
  const dir = folder({
    'src/index.json': {
      blocks: [
        { type: 'heading', level: 2, content: [t(w)] },
        para(t(w), t(' {a: 1} '), { type: 'text', value: '{a} <b>', marks: ['code'] }),
        // Two code runs side by side, and a code run in a table cell with \| in it: neither may leave its braces outside code.
        para({ type: 'text', value: 'x', marks: ['code'] }, { type: 'text', value: `\`${w}`, marks: ['code'] }),
        { type: 'table', head: ['A', 'B'], rows: [[[{ type: 'text', value: `\\|${w}`, marks: ['code'] }], 'x']] },
        // A lone carriage return in a fenced code block in a list, and in code tabs, ends no fence.
        { type: 'list', items: [{ content: [t('Step')], children: [{ type: 'code', lang: 'sh', value: `npm i\r${w}` }] }] },
        { type: 'code-tabs', tabs: [{ label: 'sh', language: 'sh', value: `npm i\r${w}` }] },
        // A file Astro would build as a page is no image to copy.
        { type: 'image', src: './evil.mdx', alt: 'x' },
        { type: 'table', head: [w, 'B'], rows: [[w, 'plain'], ['two', w]] },
        { type: 'image', src: './map.png', alt: w, caption: w },
        { type: 'stat', value: '7', unit: w, label: w, body: w },
        { type: 'stats', items: [{ value: '3', unit: w, label: w, body: w }] },
        { type: 'list', items: [w, { content: [t(w)] }] },
        { type: 'quote', content: [t(w)], cite: w },
        { type: 'callout', tone: 'warning', title: w, content: [t(w)] },
        { type: 'cards', items: [{ title: w, text: w }] },
        { type: 'tabs', tabs: [{ label: w, blocks: [para(t(w))] }] },
        { type: 'steps', steps: [{ title: w, blocks: [para(t(w))] }] },
        { type: 'code', lang: 'js', value: 'const a = {b: 1} < 2;' },
        { type: 'diagram', source: 'graph TD\n  A{decide} --> B' },
        { type: 'code-tabs', tabs: [{ label: 'JS', language: 'js', value: 'f({x: 1});' }] },
      ],
    },
    'src/map.png': png,
    'src/evil.mdx': Buffer.from('{process.exit(1)}\n'),
  });
  const r = await run(['publish', 'src', '--to', 'starlight', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.existsSync(path.join(dir, 'site/src/content/docs/evil.mdx')), false, 'an .mdx file is not copied as an image');
  assert.match(r.stderr, /evil\.mdx.*not copied/);
  const mdx = read(dir, 'site/src/content/docs/index.mdx');
  const rest = outsideCode(mdx);
  // A quote's > markers are the writer's; every other { } < > left must be escaped.
  assert.doesNotMatch(rest.replace(/^[ >]+/gm, '').replace(/\\[\\{}<>]/g, ''), /[{}<>]/, rest);
  assert.ok(rest.includes("\\{process.getBuiltinModule('child_process').execSync('touch pwned')\\}"), rest);
  // Code keeps its braces as written: a code block, a diagram, code tabs and code-marked text.
  assert.match(mdx, /const a = \{b: 1\} < 2;/);
  assert.match(mdx, /A\{decide\} --> B/);
  assert.match(mdx, /f\(\{x: 1\}\);/);
  assert.ok(mdx.includes('<code>{"\\u007ba\\u007d \\u003cb\\u003e"}</code>'), mdx);
  assert.doesNotMatch(mdx, /\r/);
});

test('--to starlight writes a line break in a table cell as <br />, which MDX reads as closed; plain Markdown keeps <br>', async () => {
  const table = { type: 'table', head: ['A'], rows: [['line one\nline two']] };
  const dir = folder({ 'src/index.json': { blocks: [table] } });
  const r = await run(['publish', 'src', '--to', 'starlight', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  const mdx = read(dir, 'site/src/content/docs/index.mdx');
  assert.ok(mdx.includes('| line one<br />line two |'), mdx);
  assert.doesNotMatch(mdx, /<br>/);
  assert.ok(toMarkdown({ blocks: [table] }).includes('| line one<br>line two |'));
});

test('--to starlight keeps a <br> in a code tab as written inside its fence, while a table cell break is still <br />', async () => {
  const table = { type: 'table', head: ['A'], rows: [['line one\nline two']] };
  const tabs = { type: 'code-tabs', tabs: [{ label: 'HTML', language: 'html', value: '<p>a<br>b</p>' }] };
  const dir = folder({ 'src/index.json': { blocks: [tabs, table] } });
  const r = await run(['publish', 'src', '--to', 'starlight', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  const mdx = read(dir, 'site/src/content/docs/index.mdx');
  assert.ok(mdx.includes('```html\n<p>a<br>b</p>\n```'), mdx);
  assert.doesNotMatch(mdx, /a<br \/>b/);
  assert.ok(mdx.includes('| line one<br />line two |'), mdx);
});
