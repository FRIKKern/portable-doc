// Each error code in the playground's Check pane links to its entry on codes.html, in a new tab.
// One helper, codeHref, gives the link; the docs site writes each entry under codeAnchor, so they match.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { CODES } from '@portable-doc/validate';
import { generateDocsSite } from './generate-docs-site.mjs';
import { bundlePlayground } from './playground/build.mjs';
import { codeHref } from './playground/code-links.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-code-links-'));
const windows = [];
after(() => {
  for (const window of windows) window.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('every CODES entry has an anchor on codes.html and the playground links to it', async () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const site = new JSDOM(fs.readFileSync(path.join(out, 'codes.html'), 'utf8')).window.document;
  windows.push(site.defaultView);
  assert.ok(CODES.length > 0);
  for (const code of CODES) {
    const href = codeHref(code);
    assert.match(href, /^codes\.html#/, `${code}: ${href}`);
    const id = decodeURIComponent(href.slice('codes.html#'.length));
    assert.equal(site.getElementById(id)?.matches('section.code'), true, `${code}: no section with id ${id} on codes.html`);
  }
  assert.equal(codeHref('not_a_code'), null, 'a code outside CODES gets no link');

  // The playground, opened on a doc with an unknown block type: its code chip is the link.
  const doc = { blocks: [{ type: 'no-such-type' }] };
  const dom = new JSDOM('<!doctype html><div id="playground"></div><script type="application/json" id="pd-examples"></script>', { url: 'https://playground.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  windows.push(window);
  window.document.getElementById('pd-examples').textContent = JSON.stringify([{ id: 'bad', group: 'Mistakes', label: 'Bad', doc }]);
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  Object.assign(window, { TextDecoder, TextEncoder });
  window.eval(bundlePlayground().toString('utf8'));
  let links = [];
  for (let i = 0; i < 2_000 && links.length === 0; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    links = [...window.document.querySelectorAll('.pg-errors > li > a.pg-error-link')];
  }
  assert.ok(links.length > 0, 'the Check pane lists no linked error code');
  const link = links.find((a) => a.textContent === 'unknown_block_type');
  assert.ok(link, `no unknown_block_type link, only ${links.map((a) => a.textContent).join(', ')}`);
  assert.equal(link.getAttribute('href'), codeHref('unknown_block_type'));
  assert.equal(link.getAttribute('target'), '_blank', 'opens in a new tab, so the doc stays');
  assert.match(link.getAttribute('rel') ?? '', /noopener/);
  assert.equal(link.closest('button'), null, 'the link is not inside the jump button');
  for (const a of links) assert.ok(site.getElementById(decodeURIComponent(a.getAttribute('href').split('#')[1])), `${a.textContent}: no anchor on codes.html`);
});
