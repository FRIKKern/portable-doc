import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { stylesheet } from '../cli/shared.js';
import { callTool } from './tools.js';

const LOCAL = {};
const golden = (name) => JSON.parse(fs.readFileSync(new URL(`../../goldens/blocks/${name}.golden.json`, import.meta.url), 'utf8')).input;
const DOC = { title: ' Trip <notes> ', blocks: [{ id: 'h', ...golden('heading') }] };

test('standalone page starts with <!doctype html> and holds the title', async () => {
  const result = await callTool(LOCAL, 'render', { doc: DOC, standalone: true });
  assert.equal(result.isError, undefined, JSON.stringify(result));
  const { html } = result.structuredContent;
  assert.ok(html.startsWith('<!doctype html>'), html.slice(0, 80));
  assert.match(html, /<title>Trip &#60;notes&#62;<\/title>/);
  assert.ok(html.includes(String(stylesheet())), 'the stylesheet is inline');
  const inner = (await callTool(LOCAL, 'render', { doc: DOC })).structuredContent.html;
  assert.ok(html.includes(`<div class="bp-paper-surface">${inner}</div>`), 'the body is the plain html render');
  const untitled = (await callTool(LOCAL, 'render', { doc: DOC.blocks, standalone: true })).structuredContent.html;
  assert.match(untitled, /<title>PortableDoc<\/title>/);
});

test('standalone with format text is InvalidParams', async () => {
  for (const [args, pattern] of [
    [{ doc: DOC, format: 'text', standalone: true }, /standalone applies only to format html, not text/],
    [{ doc: DOC, format: 'markdown', standalone: true }, /standalone applies only to format html, not markdown/],
    [{ doc: DOC, standalone: 'yes' }, /standalone must be true or false/],
  ]) {
    await assert.rejects(callTool(LOCAL, 'render', args), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams, e.message);
      assert.match(e.message, pattern);
      return true;
    });
  }
});
