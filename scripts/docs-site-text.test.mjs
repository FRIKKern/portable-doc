import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-text-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('block pages show Markdown and plain text', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const golden = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'goldens', 'blocks', 'heading.golden.json'), 'utf8'));
  const words = golden.input.text;
  const page = fs.readFileSync(path.join(out, 'blocks', 'heading.html'), 'utf8');
  const markdown = page.split('<h2>Markdown</h2>')[1]?.split('<h2>')[0];
  const plain = page.split('<h2>Plain text</h2>')[1]?.split('<h2>')[0];
  assert.ok(markdown, 'the page has a Markdown part');
  assert.ok(plain, 'the page has a Plain text part');
  assert.match(markdown, new RegExp(`^<pre class="source"><code>#+ ${words}\\n</code></pre>$`));
  assert.equal(plain, `<pre class="source"><code>${words}\n</code></pre>`);
});
