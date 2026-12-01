import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { TABLE } from '../packages/text/alias-table.js';
import { generateDocsSite } from './generate-docs-site.mjs';
import { oldNamesBody } from './lib/docs-old-names.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-old-names-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const spellings = [['h1', { 'x-alias-of': 'heading' }], ['quote', { 'x-alias-of': 'blockquote' }]];

test('oldNamesBody lists every alias once, with its current name and reason', () => {
  const html = oldNamesBody(TABLE.aliases, spellings);
  const rows = [...html.matchAll(/<tr data-alias="([^"]*)">/g)].map((match) => match[1]);
  assert.deepEqual(rows.sort(), Object.keys(TABLE.aliases).sort());
  const code = /<tr data-alias="code\.code">(.*?)<\/tr>/.exec(html)?.[1];
  assert.ok(code, 'no code.code row');
  assert.match(code, /<td><code>code\.value<\/code><\/td>/);
  assert.ok(code.includes(`<td>${TABLE.aliases['code.code'].reason}</td>`), 'code.code: no reason');
  assert.match(html, /<h3>code<\/h3>/);
  assert.match(html, /portable-doc upgrade/);
  assert.match(html, /Use current names/);
});

test('oldNamesBody links each other spelling of a type to its type page', () => {
  const html = oldNamesBody({}, spellings);
  assert.match(html, /<tr data-spelling="h1"><td><code>h1<\/code><\/td><td><a href="blocks\/heading\.html">/);
  assert.match(html, /<tr data-spelling="quote"><td><code>quote<\/code><\/td><td><a href="blocks\/blockquote\.html">/);
});

test('a reason or name holding HTML is escaped', () => {
  const html = oldNamesBody({ 'x.<i>': { to: 'x.<u>', reason: 'was <b>bold</b> & "loud"' } }, [['<s>', { 'x-alias-of': 'heading' }]]);
  assert.ok(!html.includes('<b>') && !html.includes('<i>') && !html.includes('<u>') && !html.includes('<s>'));
  assert.ok(html.includes('was &lt;b&gt;bold&lt;/b&gt; &amp; &quot;loud&quot;'));
});

test('the docs site writes old-names.html, links it from every header and lists it in the build manifest', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const page = fs.readFileSync(path.join(out, 'old-names.html'), 'utf8');
  for (const key of Object.keys(TABLE.aliases)) assert.ok(page.includes(`<tr data-alias="${key}">`), `old-names.html: no ${key}`);
  for (const [, type] of page.matchAll(/<a href="blocks\/([^"]+)\.html">/g)) assert.ok(fs.existsSync(path.join(out, 'blocks', `${type}.html`)), `old-names.html: no page for ${type}`);
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /<nav>.*<a href="old-names\.html">Old names<\/a>/);
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json'), 'utf8'));
  assert.equal(manifest.oldNames.page, 'old-names.html');
  assert.equal(manifest.oldNames.fields, Object.keys(TABLE.aliases).length);
  assert.ok(manifest.oldNames.spellings > 0, 'no other spellings of a type');
});
