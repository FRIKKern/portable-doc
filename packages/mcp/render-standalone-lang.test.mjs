import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';
import { pageOf } from './local.js';

const blocks = [{ type: 'paragraph', text: 'The tide turns at noon.' }];
// The <html> tag and <title> of the standalone page render gives for `doc`.
const page = async (doc) => {
  const reply = await callTool({}, 'render', { doc, format: 'html', standalone: true });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  const { html } = reply.structuredContent;
  return { tag: html.match(/<html[^>]*>/)[0], title: html.match(/<title>([^<]*)<\/title>/)[1] };
};

test("a standalone page takes lang and dir from the doc's meta", async () => {
  assert.equal((await page({ meta: { lang: 'nb', dir: 'rtl' }, blocks })).tag, '<html lang="nb" dir="rtl">');
  assert.equal((await page({ meta: { lang: 'ar' }, blocks })).tag, '<html lang="ar">');
});

test('a doc without meta keeps lang en and no dir; a lang or dir that is not plain is left out', async () => {
  assert.equal((await page(blocks)).tag, '<html lang="en">');
  assert.equal((await page({ blocks })).tag, '<html lang="en">');
  assert.equal((await page({ meta: { lang: '"><script>', dir: 'sideways' }, blocks })).tag, '<html lang="en">');
});

test("meta.title names the page when the doc has no title of its own", async () => {
  assert.equal((await page({ meta: { title: 'Tidevann' }, blocks })).title, 'Tidevann');
  assert.equal((await page({ title: 'Harbour', meta: { title: 'Tidevann' }, blocks })).title, 'Harbour');
  assert.equal((await page({ title: ' ', meta: { title: 5 }, blocks })).title, 'PortableDoc');
});

test("pageOf wraps a reader's html with the same lang and dir", () => {
  const r = pageOf({ meta: { lang: 'nb', dir: 'rtl' }, blocks }, '<p>Tidevannet snur ved middag.</p>');
  assert.equal(r.ok, true, r.value.error);
  assert.match(r.value.html, /^<!doctype html>\n<html lang="nb" dir="rtl">/);
  assert.match(r.value.html, /<div class="bp-paper-surface"><p>Tidevannet snur ved middag.<\/p><\/div>/);
});
