// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's vars: {{name}} filled in text and link addresses on output (render, excerpt), never in
// code, \{{name}} kept literal, the doc file unchanged; check names an unknown var and notes an unused one;
// a var making an unsafe address is refused; vars lists each var. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseConfig } from './config-parse.js';
import { main } from './index.js';
import { fillVars } from './vars.js';

// Each call runs the CLI from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const DOC = { title: 'Install', blocks: [
  para(text('Install {{product}} {{version}}')),
  para({ type: 'code', value: 'npm i {{product}}' }, text(' and \\{{product}} as typed')),
  { type: 'code', value: 'echo {{version}}' },
  para(text('flag {{product}}', ['code'])),
] };
const VARS = { product: 'Acme', version: '2.3', support: 'help@example.com' };

function repo(docs, vars = VARS) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'vars-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ vars }));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  return dir;
}

test('render fills {{name}} in Markdown and HTML, never in code, keeps \\{{name}} literal and leaves the file as it was', async () => {
  const dir = repo({ 'doc.json': DOC });
  const before = fs.readFileSync(path.join(dir, 'doc.json'), 'utf8');
  const md = await call(dir, ['render', 'doc.json', '--format', 'markdown']);
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /Install Acme 2\.3/);
  assert.match(md.stdout, /`npm i \{\{product\}\}` and \{\{product\}\} as typed/);
  assert.match(md.stdout, /echo \{\{version\}\}/);
  assert.match(md.stdout, /`flag \{\{product\}\}`/);
  assert.equal(md.stdout.split('Acme').length, 2, 'filled once, in the text run alone');
  assert.doesNotMatch(md.stdout, /\\\{\{/);
  const html = await call(dir, ['render', 'doc.json', '--format', 'html']);
  assert.equal(html.status, 0, html.stderr);
  assert.match(html.stdout, /Install Acme 2\.3/);
  assert.match(html.stdout, /<code[^>]*>npm i \{\{product\}\}<\/code>/);
  assert.equal(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8'), before);
  const excerpt = await call(dir, ['excerpt', 'doc.json']);
  assert.match(excerpt.stdout, /Install Acme 2\.3/);
});

test('check names an unknown {{name}} with the closest var, notes an unused var, and --skip vars leaves it out', async () => {
  const dir = repo({ 'doc.json': { blocks: [para(text('Get {{prodcut}} {{version}}'))] } });
  const r = await call(dir, ['check', '.', '--json']);
  assert.equal(r.status, 1, r.stderr);
  const rows = JSON.parse(r.stdout).filter((p) => p.check === 'vars');
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['unknown-var', '/blocks/0/content/0/value']]);
  assert.match(rows[0].message, /\{\{prodcut\}\}.*did you mean \{\{product\}\}/);
  assert.match(r.stderr, /portable-doc\.json: note: vars product is used by no doc checked/);
  assert.match(r.stderr, /note: vars support is used/);
  assert.doesNotMatch(r.stderr, /vars version/);
  assert.equal((await call(dir, ['check', '.', '--skip', 'vars'])).stdout.includes('vars:'), false);
});

test('a var that makes a javascript: link address is refused: the address stays as written and check names it', async () => {
  const doc = { blocks: [para({ type: 'link', href: '{{download}}', children: [text('Download')] }, text(' or ', [{ type: 'link', href: 'https://example.com/{{version}}' }]))] };
  const filled = fillVars(doc, { download: ' JavaScript:alert(1)', version: '2.3' });
  assert.equal(filled.doc.blocks[0].content[0].href, '{{download}}');
  assert.equal(filled.doc.blocks[0].content[1].marks[0].href, 'https://example.com/2.3');
  assert.deepEqual(filled.refused.map((r) => r.path), ['/blocks/0/content/0/href']);
  assert.equal(doc.blocks[0].content[1].marks[0].href, 'https://example.com/{{version}}', 'the doc given is not changed');
  const dir = repo({ 'doc.json': doc }, { download: 'javascript:alert(1)', version: '2.3' });
  const r = await call(dir, ['check', 'doc.json', '--json']);
  assert.deepEqual(JSON.parse(r.stdout).filter((p) => p.check === 'vars').map((p) => p.rule), ['unsafe-var']);
  const md = await call(dir, ['render', 'doc.json', '--format', 'markdown']);
  assert.doesNotMatch(md.stdout, /javascript/i);
});

test('vars lists each var with its value and use count; the config reader refuses a bad name or value', async () => {
  const dir = repo({ 'doc.json': DOC });
  const r = await call(dir, ['vars', '.', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [{ name: 'product', value: 'Acme', uses: 1 }, { name: 'version', value: '2.3', uses: 1 }, { name: 'support', value: 'help@example.com', uses: 0 }]);
  assert.match((await call(dir, ['vars'])).stdout, /^product {2}Acme {2}\(1 use\)$/m);
  const piped = await call(dir, ['vars', '-']);
  assert.equal(piped.status, 2);
  assert.match(piped.stderr, /not stdin/);
  assert.throws(() => parseConfig({ vars: { 'two words': 'x' } }), /letters, digits and dashes/);
  assert.throws(() => parseConfig({ vars: { product: 2 } }), /"product" must be a string/);
  assert.equal(fillVars(DOC, null).doc, DOC);
  const listed = fillVars({ blocks: [{ type: 'list', items: ['Get {{product}}'] }, { type: 'table', columns: [{ key: 'v' }], rows: [{ v: '{{version}}' }] }] }, VARS).doc;
  assert.deepEqual([listed.blocks[0].items[0], listed.blocks[1].rows[0].v], ['Get Acme', '2.3']);
});
