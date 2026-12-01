import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';
import { llmsFull, llmsIndex } from './lib/docs-llms.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-llms-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('llms.txt is an llms.txt index: a title, a summary, then one relative link per page', () => {
  const index = llmsIndex({ pages: [{ type: 'heading', tier: 'element' }, { type: 'callout', tier: 'widget' }] });
  assert.ok(index.startsWith('# PortableDoc\n'));
  assert.match(index, /^> \S/m);
  for (const type of ['heading', 'callout']) {
    assert.equal(index.split('\n').filter((line) => line.startsWith(`- [${type}](blocks/${type}.html)`)).length, 1, `${type}: one line`);
  }
  assert.match(index, /- \[heading\]\(blocks\/heading\.html\): element/);
  for (const page of ['spec.html', 'codes.html', 'cli.html', 'mcp.html', 'conformance.html', 'playground.html']) assert.match(index, new RegExp(`\\]\\(${page.replace('.', '\\.')}\\)`));
  const links = [...index.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1]);
  assert.ok(links.length > 0);
  for (const link of links) assert.doesNotMatch(link, /^(?:[a-z][a-z0-9+.-]*:|\/)/i, `${link}: not relative`);
});

test('llms-full.txt is SPEC.md, then CODES.md with its table', () => {
  const spec = read('SPEC.md');
  const codes = read('packages/validate/CODES.md');
  const full = llmsFull({ spec, codes, cli: '', mcp: '' });
  const specHeading = spec.split('\n').find((line) => line.startsWith('# '));
  const table = codes.split('\n').find((line) => line.startsWith('| Code |'));
  assert.ok(specHeading && table);
  assert.ok(full.indexOf(specHeading) === 0);
  assert.ok(full.indexOf(table) > full.indexOf(specHeading));
  assert.ok(full.includes(spec.trimEnd()) && full.includes(codes.trimEnd()));
});

test('the docs site writes llms.txt and llms-full.txt, and the build manifest lists both with sha256', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json'), 'utf8'));
  assert.deepEqual(manifest.llms.map((entry) => entry.file), ['llms.txt', 'llms-full.txt']);
  for (const { file, sha256 } of manifest.llms) {
    assert.equal(createHash('sha256').update(fs.readFileSync(path.join(out, file))).digest('hex'), sha256, file);
  }
  const index = fs.readFileSync(path.join(out, 'llms.txt'), 'utf8');
  for (const block of manifest.blocks) assert.match(index, new RegExp(`- \\[${block.type}\\]\\(blocks/${block.type}\\.html\\)`));
  for (const link of [...index.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1])) assert.ok(fs.existsSync(path.join(out, link)), `llms.txt: missing ${link}`);
  assert.ok(fs.readFileSync(path.join(out, 'llms-full.txt'), 'utf8').startsWith(read('SPEC.md').trimEnd()));
});
