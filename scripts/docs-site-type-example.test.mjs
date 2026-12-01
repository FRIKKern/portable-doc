import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { example } from '../packages/cli/type-example.js';
import { jsonText } from '../packages/cli/shared.js';
import { generateDocsSite } from './generate-docs-site.mjs';
import { examplePart } from './lib/docs-type-example.mjs';

const escapeHtml = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-type-example-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('the heading part holds the escaped JSON types --example prints, and that block passes validate', () => {
  const built = example('heading');
  assert.ok(built?.block, 'heading has an example');
  const part = examplePart('heading');
  assert.ok(part.startsWith('<h2>Smallest valid block</h2>'));
  assert.ok(part.includes(`<code>${escapeHtml(jsonText(built.block))}</code>`), part);
  const result = validate({ blocks: [built.block] });
  assert.ok(result.ok, JSON.stringify(result.errors));
});

test('a type no example can be built for says so, escaped', () => {
  const part = examplePart('odd', () => ({ reason: 'a <field> has no value' }));
  assert.equal(part, '<h2>Smallest valid block</h2><p>No example can be built for <code>odd</code>: a &lt;field&gt; has no value.</p>');
  assert.match(examplePart('nope', () => null), /No example can be built for <code>nope<\/code>: the schema has no such type\./);
});

test('the built site gives blocks/callout.html the section', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const page = fs.readFileSync(path.join(out, 'blocks', 'callout.html'), 'utf8');
  assert.ok(page.includes(examplePart('callout')), 'callout.html has its Smallest valid block part');
  assert.ok(page.indexOf('<h2>Smallest valid block</h2>') > page.indexOf('<h2>Fields</h2>'), 'the part follows the Fields table');
});
