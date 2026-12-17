import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-links-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Builds the real site, with `change` writing into the staging folder before the link check runs.
const build = (name, change) => generateDocsSite(path.join(tmp, name), { bundle: false, beforeCheck: change });
const addPage = (body) => (staging) => fs.writeFileSync(path.join(staging, 'extra.html'), `<!doctype html><h1 id="top">Extra</h1>${body}`);

test("today's site builds: every local link reaches a file and every #anchor an id", () => {
  const { out } = build('today');
  assert.ok(fs.existsSync(path.join(out, 'index.html')));
});

test('the build refuses a page that links a local file the site does not have', () => {
  assert.throws(() => build('missing-file', addPage('<a href="blocks/no-such-type.html">gone</a>')), /extra\.html links blocks\/no-such-type\.html: no such file/);
  assert.equal(fs.existsSync(path.join(tmp, 'missing-file')), false, 'a refused build left an output folder');
});

test('the build refuses an image or script whose src the site does not have', () => {
  assert.throws(() => build('missing-src', addPage('<img src="hosts/nobody.png" alt="">')), /extra\.html links hosts\/nobody\.png: no such file/);
});

test('the build refuses a link to an anchor the target page does not have', () => {
  assert.throws(() => build('missing-anchor', addPage('<a href="spec.html#no-such-heading">x</a>')), /extra\.html links spec\.html#no-such-heading: no id or name "no-such-heading"/);
});

test('the build refuses a same-page anchor the page does not have', () => {
  assert.throws(() => build('missing-self-anchor', addPage('<a href="#bottom">x</a>')), /extra\.html links #bottom: no id or name "bottom"/);
});

test('the refusal names every broken link, not only the first', () => {
  assert.throws(() => build('several', addPage('<a href="a.html">a</a><a href="#b">b</a>')), (error) => /a\.html/.test(error.message) && /#b/.test(error.message) && /2 broken local links/.test(error.message));
});

test('links that resolve still pass: anchors, directories, escaped and encoded ids, playground state', () => {
  build('good-links', addPage([
    '<a href="#top">top</a>',
    '<a href="./spec.html">spec</a>',
    '<a href="./">site root</a>',
    '<a href="playground.html#example=block-not-an-anchor">state, not an anchor</a>',
    '<a href="https://example.com/missing.html#nowhere">external</a>',
    '<a href="mailto:someone@example.com">mail</a>',
    '<p id="a&amp;b">amp</p><a href="#a&amp;b">escaped</a>',
    '<p id="blåbær">utf</p><a href="#bl%C3%A5b%C3%A6r">encoded</a>',
  ].join('')));
});

test('the synced goldens keep their known unresolved links and nothing new', () => {
  // The golden snapshots point at Barkpark-local assets and headings the site does not hold; the build manifest
  // lists them. A page of our own that links one of those same targets is still refused.
  build('golden-links');
  const manifest = JSON.parse(fs.readFileSync(path.join(tmp, 'golden-links', 'build-manifest.json'), 'utf8'));
  const known = manifest.fixtures.flatMap((entry) => entry.unresolvedLocalReferences);
  assert.ok(known.includes('/assets/phoenix.js'), 'the fixture pages no longer list their unresolved assets');
  assert.throws(() => build('own-asset-link', addPage('<script src="assets/phoenix.js"></script>')), /extra\.html links assets\/phoenix\.js: no such file/);
});
