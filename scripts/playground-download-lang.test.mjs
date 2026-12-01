// The playground's downloaded HTML page opens <html> with the doc's lang and dir, as <PortableDoc>
// writes them on its root.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PortableDoc } from '@portable-doc/react';
import { downloadOf } from './playground/outputs.js';

const view = { html: '<p>Hej</p>', markdown: 'Hej\n', text: 'Hej\n' };
const blocks = [{ type: 'paragraph', content: [{ type: 'text', value: 'Hej' }] }];
const htmlTag = (doc) => downloadOf('html', view, '{}', 'paper-surface.css', doc).text.match(/<html[^>]*>/)[0];
const rootTag = (doc) => renderToStaticMarkup(createElement(PortableDoc, { value: doc })).match(/<div[^>]*>/)[0];
const attr = (tag, name) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1];

test("a doc's meta lang and dir open the page, the same values <PortableDoc> writes on its root", () => {
  for (const meta of [{ lang: 'nb-NO', dir: 'ltr' }, { lang: 'ar', dir: 'rtl' }, { lang: 'en-GB', dir: 'auto' }]) {
    const doc = { meta, blocks };
    const tag = htmlTag(doc);
    assert.equal(tag, `<html lang="${meta.lang}" dir="${meta.dir}">`);
    const root = rootTag(doc);
    assert.equal(attr(tag, 'lang'), attr(root, 'lang'), root);
    assert.equal(attr(tag, 'dir'), attr(root, 'dir'), root);
  }
});

test('a malformed lang falls back to en, and a dir other than ltr, rtl or auto is left out', () => {
  assert.equal(htmlTag({ meta: { lang: 'not a tag!', dir: 'sideways' }, blocks }), '<html lang="en">');
  assert.equal(htmlTag({ meta: { lang: '"><script>', dir: 'rtl' }, blocks }), '<html lang="en" dir="rtl">');
  assert.equal(htmlTag({ meta: { lang: 42 }, blocks }), '<html lang="en">');
  // <PortableDoc> leaves both out; the page still says en.
  const root = rootTag({ meta: { lang: 'not a tag!', dir: 'sideways' }, blocks });
  assert.equal(attr(root, 'lang'), undefined, root);
  assert.equal(attr(root, 'dir'), undefined, root);
});

test('a doc with no meta, a bare blocks array or no doc at all gives lang="en"', () => {
  for (const doc of [{ blocks }, blocks, { meta: null, blocks }, { meta: ['nb'], blocks }, undefined]) {
    assert.equal(htmlTag(doc), '<html lang="en">');
  }
});
