import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { TABLE } from '../packages/text/alias-table.js';
import { generateDocsSite } from './generate-docs-site.mjs';
import { oldNamesFor, tryItFor } from './lib/docs-old-names.mjs';

const escapeHtml = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const rowOf = (html, key) => new RegExp(`<tr data-alias="${key.replaceAll('.', '\\.')}">(.*?)</tr>`).exec(html)?.[1];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-type-old-names-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('oldNamesFor(code) lists each old code field with its current name and reason', () => {
  const html = oldNamesFor('code');
  assert.ok(html.startsWith('<h2 id="old-names">Old field names</h2>'), html);
  for (const key of ['code.code', 'code.content', 'code.text']) {
    const row = rowOf(html, key);
    assert.ok(row, `no ${key} row`);
    assert.ok(row.includes('<code>code.value</code>'), `${key} names code.value`);
    assert.ok(row.includes(escapeHtml(TABLE.aliases[key].reason)), `${key} gives its reason`);
  }
  assert.ok(rowOf(html, 'code.language')?.includes('<code>code.lang</code>'), 'code.language names code.lang');
  assert.equal(rowOf(html, 'inline:code.children'), undefined, 'an inline code key is not the code block');
});

test('a type with no old names gives nothing', () => {
  assert.equal(oldNamesFor('divider'), '');
});

test('a Try it link points one folder up, to the example the Old names page gives', () => {
  const aliases = { 'list.items[].text': { to: 'list.items[].content', reason: 'r' } };
  const tryIt = tryItFor(TABLE.aliases);
  const html = oldNamesFor('list', aliases, tryIt);
  assert.ok(html.includes(`href="../playground.html#example=${encodeURIComponent(tryIt.get('list.items[].text'))}">Try it</a>`), html);
});

test('the built site writes the section into blocks/code.html after the Fields table, and none into divider.html', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const page = fs.readFileSync(path.join(out, 'blocks', 'code.html'), 'utf8');
  assert.ok(page.includes(oldNamesFor('code')), 'code.html has its Old field names section');
  assert.ok(page.indexOf('<h2 id="old-names">') > page.indexOf('<h2>Fields</h2>'), 'the section follows the Fields table');
  assert.ok(!fs.readFileSync(path.join(out, 'blocks', 'divider.html'), 'utf8').includes('id="old-names"'));
});
