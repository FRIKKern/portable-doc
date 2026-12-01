// Inline HTML with a Markdown form, as READMEs write it, imports as the link, mark or code that
// form gives (inline-html.js); a refused href, or a tag never closed in its run, keeps its words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown } from './index.js';
import { hrefOf, markTag, pairs } from './inline-html.js';

const t = (value) => ({ type: 'text', value });
const mark = (type, ...children) => ({ type, children });
const para = (...content) => [{ type: 'paragraph', content }];
const read = (md) => {
  const blocks = fromMarkdown(md);
  const r = validate({ blocks });
  assert.ok(r.ok, `${md}: ${JSON.stringify(r.errors)}`);
  return blocks;
};

test('an <a href> is a link node, its href through safeUrl with its entities decoded', () => {
  assert.deepEqual(read('See <a href="https://x.org/docs">the docs</a> now'),
    para(t('See '), { type: 'link', href: 'https://x.org/docs', children: [t('the docs')] }, t(' now')));
  assert.deepEqual(read("a <A title='x href=/no' HREF='https://x.org/?a=1&amp;b=2'>q</A> b"),
    para(t('a '), { type: 'link', href: 'https://x.org/?a=1&b=2', children: [t('q')] }, t(' b')));
});

test('<b>, <strong>, <i>, <em>, <del>, <s>, <strike> and <code> give strong, em, strikethrough and code', () => {
  const md = 'w <b>b</b> <strong>s</strong> <I>i</I> <em>e</em> <del>d</del> <s>x</s> <strike>k</strike> <code>npm ci</code>';
  assert.deepEqual(read(md), para(
    t('w '), mark('strong', t('b')), t(' '), mark('strong', t('s')), t(' '), mark('em', t('i')), t(' '), mark('em', t('e')), t(' '),
    mark('strikethrough', t('d')), t(' '), mark('strikethrough', t('x')), t(' '), mark('strikethrough', t('k')), t(' '), { type: 'code', value: 'npm ci' },
  ));
  assert.deepEqual(read('# A <b>bold</b> title'), [{ type: 'heading', level: 1, content: [t('A '), mark('strong', t('bold')), t(' title')] }]);
});

test('an <a> with a refused or missing href keeps its words alone, as before', () => {
  for (const md of ['w <a href="javascript:x">y</a> z', 'w <a>y</a> z', 'w <a href="">y</a> z']) assert.deepEqual(read(md), para(t('w y z')), md);
});

test('a tag never closed, or closed in another paragraph, keeps its words alone', () => {
  assert.deepEqual(read('w <b>open'), para(t('w open')));
  assert.deepEqual(read('w </b> z'), para(t('w  z')));
  assert.deepEqual(read('<b>a\n\nb</b> c'), [...para(t('a')), ...para(t('b c'))]);
});

test('nested tags nest, paired by depth within the run; a crossed close leaves the inner tag unpaired', () => {
  assert.deepEqual(read('w <b><i>x</i></b>'), para(t('w '), mark('strong', mark('em', t('x')))));
  assert.deepEqual(read('w <b>a <b>b</b> c</b>'), para(t('w '), mark('strong', t('a '), mark('strong', t('b')), t(' c'))));
  assert.deepEqual(read('w <b>a<i>b</b>c</i>'), para(t('w '), mark('strong', t('ab')), t('c')));
  assert.deepEqual(read('w <em>[go](https://x.org)</em>'), para(t('w '), mark('em', { type: 'link', href: 'https://x.org', children: [t('go')] })));
});

test('an HTML block still reads as its visible text', () => {
  assert.deepEqual(read('<div>a<b>c</b>d</div>'), para(t('acd')));
});

test('markTag, hrefOf and pairs', () => {
  assert.deepEqual(markTag('<a href="/x">'), { name: 'a', close: false, attrs: ' href="/x"' });
  assert.deepEqual(markTag('</B >'), { name: 'b', close: true, attrs: ' ' });
  for (const tag of ['<b/>', '<span>', '<br>', '<bold>']) assert.equal(markTag(tag), null, tag);
  assert.equal(hrefOf(' title="href=/no" href=/yes'), '/yes');
  assert.equal(hrefOf(' title="x"'), null);
  const tags = ['<b>', 'x', '<b>', '</b>', '</b>', '</b>', '<i>'].map((s) => markTag(s));
  assert.deepEqual([...pairs(tags)], [[2, 3], [0, 4]]);
});
