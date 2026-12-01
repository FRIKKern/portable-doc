import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-prev-next-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const link = (html, rel) => [...html.matchAll(new RegExp(`<a rel="${rel}" href="([^"]+)\\.html">`, 'g'))].map((match) => match[1]);

test('block pages chain in index order', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const index = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const listed = [...index.slice(index.indexOf('id="block-list"')).matchAll(/<a href="blocks\/([^"]+)\.html">/g)].map((match) => match[1]);
  const build = JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json'), 'utf8'));
  assert.equal(listed.length, build.blocks.length, 'the index lists every type once');
  assert.ok(listed.length > 1);

  const read = (type) => fs.readFileSync(path.join(out, 'blocks', `${type}.html`), 'utf8');
  const first = listed.filter((type) => link(read(type), 'prev').length === 0);
  assert.deepEqual(first, [listed[0]], 'only the first page has no Previous link');

  const walked = [];
  for (let type = listed[0]; type; ) {
    assert.ok(!walked.includes(type), `${type}: Next comes back to a page already visited`);
    walked.push(type);
    const html = read(type);
    const next = link(html, 'next');
    const previous = link(html, 'prev');
    assert.ok(next.length === 0 || next.length === 2, `${type}: Next shows under the title and at the end, or not at all`);
    assert.ok(previous.length === 0 || previous.length === 2, `${type}: Previous shows under the title and at the end, or not at all`);
    assert.equal(new Set(next).size <= 1 && new Set(previous).size <= 1, true, `${type}: the two link bars agree`);
    if (walked.length > 1) assert.equal(previous[0], walked.at(-2), `${type}: Previous points back along the chain`);
    type = next[0];
  }
  assert.deepEqual(walked, listed, 'following Next from the first page visits every type once, in the index order');
});
