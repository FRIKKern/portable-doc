import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { CODES } from '@portable-doc/validate';
import { generateDocsSite } from './generate-docs-site.mjs';
import { codeAnchor, codeHref } from './playground/code-link.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-code-links-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('every CODES entry has an anchor on codes.html and the playground links to it', () => {
  assert.ok(CODES.length > 0);
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const ids = new Set([...fs.readFileSync(path.join(out, 'codes.html'), 'utf8').matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  assert.ok(fs.existsSync(path.join(out, 'playground.html')), 'the playground sits beside codes.html, so a relative link reaches it');
  for (const code of CODES) {
    const href = codeHref(code);
    assert.equal(href, `codes.html#${code}`, `${code}: href`);
    const [file, fragment] = href.split('#');
    assert.equal(file, 'codes.html');
    assert.ok(ids.has(decodeURIComponent(fragment)), `${code}: codes.html has no id "${fragment}"`);
    assert.equal(codeAnchor(code), decodeURIComponent(fragment));
  }
  for (const other of ['nope', '', 'constructor', 'unknown_block_type ']) {
    assert.equal(codeHref(other), null, `"${other}" is not in CODES, so it stays text`);
  }
  const bundle = fs.readFileSync(path.join(out, 'playground', 'playground.js'), 'utf8');
  assert.match(bundle, /codes\.html#/, 'the playground bundle builds the links');
  const main = fs.readFileSync(new URL('./playground/main.jsx', import.meta.url), 'utf8');
  assert.match(main, /import \{ codeHref \} from '\.\/code-link\.js';/);
  assert.match(main, /target="_blank"/, 'the code opens in a new tab so the doc stays');
});
