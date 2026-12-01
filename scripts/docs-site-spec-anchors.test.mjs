import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite, headingSlug, renderSpec } from './generate-docs-site.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-anchors-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('renderSpec gives each heading a unique id, a link mark and a contents entry', () => {
  const html = renderSpec('## Blocks\n### Blocks\n');
  assert.match(html, /<h3 id="blocks">Blocks<a class="anchor" href="#blocks"[^>]*>#<\/a><\/h3>/);
  assert.match(html, /<h4 id="blocks-2">Blocks<a class="anchor" href="#blocks-2"[^>]*>#<\/a><\/h4>/);
  const contents = /<nav class="contents"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1];
  assert.ok(contents, 'no contents list');
  assert.ok(html.indexOf('<nav class="contents"') < html.indexOf('<h3'), 'the contents list is not at the top');
  assert.deepEqual([...contents.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]), ['blocks', 'blocks-2']);
});

test('headingSlug keeps letters and digits of any script and falls back to section', () => {
  const seen = new Set();
  assert.equal(headingSlug('Intro', seen), 'intro');
  assert.equal(headingSlug('Intro', seen), 'intro-2');
  assert.equal(headingSlug('Blåbær & `code`!', seen), 'blåbær-code');
  assert.equal(headingSlug('!!', seen), 'section');
});

test('the built spec, cli and mcp pages have a contents list linking their heading ids', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  for (const file of ['spec.html', 'cli.html', 'mcp.html']) {
    const html = fs.readFileSync(path.join(out, file), 'utf8');
    const contents = /<nav class="contents"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1];
    assert.ok(contents, `${file}: no contents list`);
    const links = [...contents.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    assert.ok(links.length, `${file}: the contents list links nothing`);
    for (const id of links) assert.ok(html.includes(`id="${id}"`), `${file}: #${id} has no heading`);
    const ids = [...html.matchAll(/<h[2-6] id="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, `${file}: heading ids repeat`);
  }
});
