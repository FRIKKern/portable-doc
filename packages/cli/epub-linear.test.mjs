import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { chapterPages, xhtml } from './epub.js';

// A chapter page around `body`, as chapterPages writes it for a chapter titled t with no headings.
const pageOf = (body) =>
  `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
<head>
<meta charset="utf-8"/>
<title>t</title>
<link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
<section epub:type="chapter" role="doc-chapter" aria-label="t">
${body}
</section>
</body>
</html>
`;

test('xhtml closes void tags, quotes bare and unquoted attributes, keeps a quoted >, and escapes a lone &', () => {
  assert.equal(
    xhtml(`<p class=x hidden><img src="a.png"><svg viewBox='0 0 1 1'>&nbsp;&</svg><a b="<c d>">x</a><br/><i a=b/></p>`),
    `<p class="x" hidden="hidden"><img src="a.png"/><svg viewBox='0 0 1 1' xmlns="http://www.w3.org/2000/svg">&#160;&amp;</svg><a b="<c d>">x</a><br/><i a="b/"></p>`,
  );
  assert.equal(xhtml('<a b= ><a b="c<d e=f>'), '<a b= ><a b="c<d e="f">');
});

test('xhtml: 20,000 unclosed tags, each one an attribute of the one before, stay as written, under 250 ms', () => {
  const html = '<a '.repeat(20_000);
  assert.equal(underBudget(250, () => xhtml(html)), html);
});

test('xhtml: 20,000 tags inside an unclosed quoted value stay as written, under 250 ms', () => {
  const html = `<b title="${'<i x '.repeat(20_000)}`;
  assert.equal(underBudget(250, () => xhtml(html)), html);
});

test('chapterPages: 40,000 <img with no > count no image, under 250 ms', () => {
  const html = '<img'.repeat(40_000);
  const [page] = underBudget(250, () => chapterPages([{ title: 't', html, heads: [] }]));
  assert.equal(page.images, 0);
  assert.equal(page.described, 0);
  assert.equal(page.data, pageOf(html));
});

test('chapterPages: 40,000 footnote lists with no </ol> leave the markers as written, under 250 ms', () => {
  const html = `${'<ol class="bp-footnote">'.repeat(40_000)}x[1]`;
  const [page] = underBudget(250, () => chapterPages([{ title: 't', html, heads: [], notes: ['a'] }]));
  assert.equal(page.data, pageOf(html));
});

test('chapterPages: 80,000 < with no > after the notes stay text, under 250 ms', () => {
  const rest = '<'.repeat(80_000);
  const html = `see[1]<ol class="bp-footnote"><li>a</li></ol>${rest}`;
  const [page] = underBudget(250, () => chapterPages([{ title: 't', html, heads: [], notes: ['a'] }]));
  const notes = '<div class="bp-footnote"><aside epub:type="footnote" role="doc-footnote" id="fn-1" class="bp-footnote__note"><p><a href="#fnref-1" role="doc-backlink">1.</a> a</p></aside></div>';
  assert.equal(page.data, pageOf(`see<a epub:type="noteref" role="doc-noteref" id="fnref-1" href="#fn-1">[1]</a>${notes}${rest}`));
});
