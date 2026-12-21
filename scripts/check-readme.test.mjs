import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderPortableDocument } from '@portable-doc/react';
import { toMarkdown } from '@portable-doc/text';
import { applyOp } from '../packages/cli/ops/apply.js';
import { checkReadme, checkSVG } from './check-readme.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('the README edit matches its golden and all three outputs keep the same 30 bytes of callout text', () => {
  const { before, op, after } = JSON.parse(read('goldens/ops/insert-after.json'));
  const result = applyOp(before, op);
  assert.deepEqual(result, { ok: true, value: after });
  const hero = new JSDOM(read('docs/images/hero.svg'), { contentType: 'image/svg+xml' }).window.document;
  const labels = Array.from(hero.querySelectorAll('text'), el => el.textContent);
  const body = Buffer.from(op.block.content[0].value);
  assert.equal(body.length, 30);
  for (const [look, tag] of [['default', 'div'], ['next-starter', 'aside']]) {
    assert.ok(labels.includes(`(${look})`));
    const html = renderPortableDocument(result.value, { look });
    const callout = JSDOM.fragment(html).querySelector(`${tag}.bp-callout`);
    assert.equal(callout.querySelector('strong').textContent, op.block.title);
    assert.deepEqual(Buffer.from(callout.querySelector('span').textContent), body);
  }
  const markdown = toMarkdown(result.value);
  const quote = markdown.match(/^> \*\*Info — Heads up:\*\* (.+)$/m);
  assert.ok(quote, markdown);
  assert.deepEqual(Buffer.from(quote[1]), body);
  // The narrow card wraps one Markdown line across two quoted lines.
  const lines = labels.filter(label => label.startsWith('> '));
  assert.equal(lines.length, 2);
  assert.equal(lines.join('\n').replace('\n> ', ' '), quote[0]);
});

test('all base wires paint before lit routes and all pulses paint last', () => {
  const hero = new JSDOM(read('docs/images/hero.svg'), { contentType: 'image/svg+xml' }).window.document;
  const layers = Array.from(hero.querySelectorAll('path[stroke], rect[x="-4"][y="-4"]'), el => {
    if (el.localName === 'rect') return 'pulse';
    return el.getAttribute('stroke') === 'var(--edge)' ? 'base' : 'lit';
  });
  assert.deepEqual(layers, ['base', 'lit', 'pulse'].flatMap(layer => Array(4).fill(layer)));
});

test('generated PR titles are exempt only from the copy scan', () => {
  const readme = read('README.md')
    .replace('<!-- news:start -->', '<!-- news:start -->\nFix TODO in example')
    .replace('<!-- timeline:start -->', '<!-- timeline:start -->\nUpdate GPT-5 docs');
  assert.ok(checkReadme(readme));
  assert.throws(() => checkReadme(readme.replace('<!-- news:end -->', '<!-- news:end -->\nTODO')), /placeholder/);
  assert.throws(() => checkReadme(readme.replace('GPT-5', '/Users/reader')), /local path/);
  assert.throws(() => checkReadme(readme.replace('GPT-5', '[broken](missing.md)')), /missing\.md/);
});

test('reject unsafe or unreadable artwork even with escaped URLs and nested tags', () => {
  const source = read('docs/images/brand/wordmark-light.svg');
  checkSVG(source);
  for (const body of [
    '<script/>', '<foreignObject/>', '<g onclick="run()"/>', '<use href="other.svg"/>',
    '<style>path{fill:url(&#104;ttps://example.org/paint)}</style>',
    '<style>@import "relative.css"</style>', '<style>g{animation:p 1s steps(2.5,end)}</style>', '<g>',
  ]) assert.throws(() => checkSVG(source.replace('</svg>', body + '</svg>')), body);
  for (const token of ['0 0 830', 'prefers-reduced-motion', '<title', '<desc']) {
    assert.throws(() => checkSVG(source.replace(token, 'removed')), token);
  }
});

test('links, picture variants, alt text and copy cannot silently rot', () => {
  const readme = read('README.md');
  for (const bad of [
    '[missing][ref]\n\n[ref]: gone%20file.md', '![bad](gone.png)', '<a href="missing.html">bad</a>',
    '<img src="README.md" alt="x" srcset="README.md 1x, absent.png 2x">', '[out](../)',
    'TBD', 'TODO', 'FIXME', 'Claude', 'GPT-5', 'Gemini', 'Astra', 'Opus', 'Fable', 'Neon', '/Users/reader',
  ]) assert.throws(() => checkReadme(readme + '\n' + bad), bad);
  for (const bad of ['prefers-color-scheme: dark', 'prefers-color-scheme: light', 'alt=', 'href="docs/images/hero.svg"']) {
    assert.throws(() => checkReadme(readme.replace(bad, 'removed')), bad);
  }
  assert.throws(() => checkReadme(readme.replace('wordmark-dark.svg', 'wordmark-light.svg')), /sources must differ/);
  assert.throws(() => checkReadme(''), /no README pictures/);
});
