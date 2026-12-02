import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderPortableDocument } from '@portable-doc/react';
import { deck } from '../examples/slides/src/deck.mjs';

// The slides example's deck (the CLI's packages/cli/slides.js), run against the workspace packages so the example cannot rot.
// Importing it writes nothing: only `npm start` in examples/slides writes an .html file.

const talk = JSON.parse(fs.readFileSync(new URL('../examples/slides/talk.json', import.meta.url), 'utf8'));
const css = fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8');
const count = (s, part) => s.split(part).length - 1;

test('the sample talk gives a title slide, then one slide per top-level heading cut by the section option', () => {
  const { slides } = deck(talk);
  assert.deepEqual(slides.map((s) => s.anchor), [null, 'why', 'how', 'keys']);
  assert.equal(slides[0].html, renderPortableDocument(talk.blocks.slice(0, 1)), 'the block before the first heading');
  for (const s of slides.slice(1)) assert.equal(s.html, renderPortableDocument(talk, { section: s.anchor }), s.anchor);
  assert.match(slides[2].html, /Smaller headings stay inside<\/h3>/, 'a level 3 heading stays on its slide');
  assert.doesNotMatch(slides[2].html, /Moving through it/);
});

test('the page holds one <section class="slide"> per slide, the CSS inlined and the key script', () => {
  const { slides, html } = deck(talk);
  assert.equal(count(html, '<section class="slide">'), slides.length);
  assert.ok(html.includes(css), 'paper-surface.css inline');
  assert.doesNotMatch(html, /<link\b|<script\s+src=/, 'nothing fetched');
  assert.match(html, /<title>Notes that present themselves<\/title>/);
  assert.match(html, /addEventListener\('keydown'/);
  assert.match(html, /location\.hash/);
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-/);
  assert.match(html, /<section class="slide"><div class="bp-paper-surface"><h1[^>]*>[^<]*(?:<[^/][^>]*>)*Notes that present themselves/, 'the title slide opens with the title');
});

test('the example builds the deck render --format slides writes', async () => {
  const react = await import('@portable-doc/react');
  const { deck: cliDeck } = await import('../packages/cli/slides.js');
  assert.equal(deck(talk, { css }).html, cliDeck(talk, { react, css, title: 'PortableDoc slides' }).html);
});

test('headings without ids still make slides, named by their anchors', () => {
  const doc = [
    { type: 'heading', level: 1, text: 'Intro' },
    { type: 'paragraph', content: [{ type: 'text', value: 'one' }] },
    { type: 'heading', level: 1, text: 'Intro' },
    { type: 'paragraph', content: [{ type: 'text', value: 'two' }] },
  ];
  const { slides, html } = deck(doc, { css: '' });
  assert.deepEqual(slides.map((s) => s.anchor), ['intro', 'intro-2']);
  for (const [i, s] of slides.entries()) {
    assert.equal(s.html, renderPortableDocument(doc.slice(i * 2, i * 2 + 2)));
  }
  assert.equal(count(html, '<section class="slide">'), 2);
  assert.match(html, /<title>Intro<\/title>/);
});

test('a doc with no headings is one title slide; an empty doc is none', () => {
  const para = [{ type: 'paragraph', content: [{ type: 'text', value: 'only' }] }];
  assert.deepEqual(deck(para, { css: '' }).slides.map((s) => s.anchor), [null]);
  assert.equal(deck({ blocks: [] }, { css: '' }).slides.length, 0);
});
