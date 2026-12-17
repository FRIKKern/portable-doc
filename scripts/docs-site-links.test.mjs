import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { generateDocsSite, htmlAttributes } from './generate-docs-site.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-links-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Builds the real site, with `change` writing into the staging folder before the link check runs.
const build = (name, change) => generateDocsSite(path.join(tmp, name), { bundle: false, beforeCheck: change });
const addPage = (body) => (staging) => fs.writeFileSync(path.join(staging, 'extra.html'), `<!doctype html><h1 id="top">Extra</h1>${body}`);
// Writes `body` into a built page of the site, just before its </body>.
const addTo = (file, body) => (staging) => {
  const page = path.join(staging, file);
  const html = fs.readFileSync(page, 'utf8');
  assert.ok(html.includes('</body>'), `${file} has no </body>`);
  fs.writeFileSync(page, html.replace('</body>', `${body}</body>`));
};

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
  assert.throws(() => build('several', addPage('<a href="a.html">a</a><a href="#b">b</a>')), {
    message: '2 broken local links: extra.html links a.html: no such file; extra.html links #b: no id or name "b"',
  });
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
  assert.throws(() => build('own-asset-link', addPage('<script src="/assets/phoenix.js"></script>')), /extra\.html links \/assets\/phoenix\.js: no such file/);
});

test("a fragment with '=' is state only on the playground; anywhere else it must be an anchor", () => {
  assert.throws(() => build('state-elsewhere', addPage('<a href="spec.html#missing=value">x</a>')), /extra\.html links spec\.html#missing=value: no id or name "missing=value"/);
  assert.throws(() => build('encoded-state-elsewhere', addPage('<a href="spec.html#missing%3Dvalue">x</a>')), /extra\.html links spec\.html#missing%3Dvalue: no id or name "missing=value"/);
  assert.throws(() => build('self-state', addPage('<a href="#missing=value">x</a>')), /extra\.html links #missing=value: no id or name/);
});

test('links are read as a browser reads them: single quotes, no quotes, any case, space around =', () => {
  for (const [name, html, shown] of [
    ['single-quoted', "<a href='missing-single.html'>x</a>", 'missing-single\\.html'],
    ['upper-case', '<A HREF = "missing-upper.html">x</A>', 'missing-upper\\.html'],
    ['unquoted', '<a href=missing-bare.html>x</a>', 'missing-bare\\.html'],
    ['spaced-src', "<img alt='' SRC\n=\n'missing.png'>", 'missing\\.png'],
  ]) {
    assert.throws(() => build(name, addPage(html)), new RegExp(`extra\\.html links ${shown}: no such file`), name);
  }
});

test('character references are decoded as a browser does: named, decimal and hex', () => {
  assert.throws(() => build('hex-ref', addPage('<a href="&#x6D;issing-hex.html">x</a>')), /extra\.html links missing-hex\.html: no such file/);
  assert.throws(() => build('dec-ref', addPage('<a href="&#109;issing-dec.html">x</a>')), /extra\.html links missing-dec\.html: no such file/);
  build('refs-resolve', addPage([
    '<p id="a{b">dec</p><a href="#a&#123;b">dec</a>',
    '<p id="hexA">hex</p><a href="#hex&#x41;">hex</a>',
    "<p id='caf&eacute;'>named</p><a href=\"#caf%C3%A9\">named</a>",
    '<p ID="loud">upper-case id</p><a href="#loud">upper</a>',
  ].join('')));
});

test("a golden-bearing page's own links are checked; only the copied golden markup is let off", () => {
  // toc's golden links #installation, a heading the site does not have. The golden itself passes (today's site
  // builds); the same link written by the page around it does not.
  assert.throws(() => build('own-manual-link', addTo('manual.html', '<a href="#installation">x</a>')), /manual\.html links #installation: no id or name "installation"/);
  assert.throws(() => build('own-block-link', addTo('blocks/toc.html', '<a href="#installation">x</a>')), /blocks\/toc\.html links #installation: no id or name "installation"/);
  assert.throws(() => build('own-fixture-link', addTo('fixtures/light-en.html', '<script src="/assets/phoenix.js"></script>')), /fixtures\/light-en\.html links \/assets\/phoenix\.js: no such file/);
});

test('markup is read in document order: a comment inside raw text is text, raw text inside a comment is comment', () => {
  // The textarea ends at its first </textarea>; the <!-- in it opens no comment, so the link after it is read.
  assert.throws(() => build('textarea-comment', addPage('<textarea><!--</textarea><a href="missing-after-textarea.html">x</a>')), /extra\.html links missing-after-textarea\.html: no such file/);
  assert.deepEqual(htmlAttributes('<textarea><!--</textarea><a href="x.html">x</a>'), [{ name: 'href', value: 'x.html' }]);
  // İ lowercases to two code units; folding must keep offsets 1:1 so the link stays visible.
  assert.deepEqual(htmlAttributes('İ<textarea><!--</textarea><a href="missing.html">x</a>'), [{ name: 'href', value: 'missing.html' }]);
  assert.throws(() => build('dotted-i', addPage('İ<textarea><!--</textarea><a href="missing.html">x</a>')), /extra\.html links missing\.html: no such file/);
  assert.deepEqual(htmlAttributes('<!--<script>--><a href="y.html">y</a>'), [{ name: 'href', value: 'y.html' }]);
  assert.deepEqual(htmlAttributes('<!--><a href="z.html"><!---><a href="w.html">'), [{ name: 'href', value: 'z.html' }, { name: 'href', value: 'w.html' }]);
  assert.deepEqual(htmlAttributes('<title><a href="no.html"></title ><a href="yes.html">'), [{ name: 'href', value: 'yes.html' }]);
  assert.deepEqual(htmlAttributes('<a href="first.html" HREF="second.html">'), [{ name: 'href', value: 'first.html' }]);
  assert.deepEqual(htmlAttributes('<a href="open.html'), []);
});

test('a numeric character reference with no ; is decoded as a browser does', () => {
  assert.throws(() => build('bare-hex-ref', addPage('<a href="&#x6Dissing-bare-hex.html">x</a>')), /extra\.html links missing-bare-hex\.html: no such file/);
  assert.deepEqual(htmlAttributes('<a href="&#65x&#x42">'), [{ name: 'href', value: 'AxB' }]);
});

test('only the one copied golden is let off; the same markup written again on the page is checked', () => {
  const golden = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../goldens/blocks/toc.golden.json', import.meta.url)), 'utf8')).expectedHtml;
  assert.ok(golden.includes('href="#installation"'), "toc's golden no longer links #installation");
  assert.throws(() => build('golden-copied-again', addTo('blocks/toc.html', golden)), /blocks\/toc\.html links #installation: no id or name "installation"/);
  assert.throws(() => build('golden-copied-before', (staging) => {
    const page = path.join(staging, 'blocks', 'toc.html');
    fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('<main>', `<main>${golden}`));
  }), /blocks\/toc\.html links #installation: no id or name "installation"/);
});
