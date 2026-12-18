// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { format } from './formats/marp.js';
import { DECK_BACKGROUND_IMAGE, DECK_DIRECTIVES_DROPPED, SLIDE_FRONT_MATTER_DROPPED, deckKind, fromMarp } from './marp-import.js';

const words = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(words).join('') : v && typeof v === 'object' ? words(v.value ?? v.text ?? v.content ?? '') : '');
const headings = (doc) => doc.blocks.filter((b) => b.type === 'heading').map((b) => words(b.content));
const codes = (notices) => notices.map((n) => n.code);

const MARP = `---
marp: true
theme: gaia
title: Trip plan
author: Ada Field
date: 30 November 2026
---

# Trip plan

A weekend in the hills.

---

## Packing

- water
- map

<!-- Ask who has a stove. -->

---

<!-- _class: lead -->
<!-- paginate: false -->

Leave at *noon*.

\`\`\`text
---
not a break
\`\`\`

<!--
Say the bus leaves
from the square.
-->

---

## Views

![bg left](https://example.com/hills.jpg)
`;

test('a Marp deck imports as one section per slide, its notes as Notes expandables and one directive notice', () => {
  const { doc, notices } = fromMarp(MARP);
  assert.equal(doc.title, 'Trip plan');
  assert.equal(doc.meta.author, 'Ada Field');
  assert.equal(doc.meta.date, '2026-11-30');
  assert.deepEqual(headings(doc), ['Trip plan', 'Packing', 'Slide 3', 'Views']);
  const notes = doc.blocks.filter((b) => b.type === 'expandable');
  assert.deepEqual(notes.map((b) => b.summary), ['Notes', 'Notes']);
  assert.match(words(notes[0].blocks), /Ask who has a stove\./);
  assert.match(words(notes[1].blocks), /Say the bus leaves\s*from the square\./);
  const code = doc.blocks.find((b) => b.type === 'code');
  assert.equal(code.value, '---\nnot a break');
  assert.ok(JSON.stringify(doc.blocks).includes('"src":"https://example.com/hills.jpg"'), 'the background is an image');
  assert.doesNotMatch(JSON.stringify(doc.blocks), /_class|paginate|bg left/);
  assert.deepEqual(codes(notices), [DECK_DIRECTIVES_DROPPED, DECK_BACKGROUND_IMAGE]);
  assert.deepEqual(notices[0].keys, ['marp', 'theme', '_class', 'paginate']);
  assert.equal(notices[1].count, 1);
  assert.deepEqual(validate(doc), { ok: true });
});

test('a Slidev deck imports alike, its slide front matter left out with one notice', () => {
  const deck = '---\ntheme: seriph\ntitle: Launch\n---\n\n# Launch\n\n<!-- Smile. -->\n\n---\nlayout: center\nclass: text-xl\n---\n\n## Why\n\nBecause.\n\n---\nlayout: end\n---\n\nThanks.\n';
  assert.equal(deckKind(deck), 'slidev');
  const { doc, notices } = fromMarp(deck);
  assert.equal(doc.title, 'Launch');
  assert.deepEqual(headings(doc), ['Launch', 'Why', 'Slide 3']);
  assert.equal(doc.blocks.filter((b) => b.type === 'expandable').length, 1);
  assert.doesNotMatch(JSON.stringify(doc.blocks), /layout|text-xl/);
  assert.deepEqual(codes(notices), [SLIDE_FRONT_MATTER_DROPPED]);
  assert.deepEqual(notices[0].keys, ['theme', 'layout', 'class']);
});

test('plain Markdown with --- rules or front matter is not claimed; a deck is', () => {
  const plain = ['# Notes\n\nOne.\n\n---\n\nTwo.\n', '---\ntitle: Notes\n---\n\nOne.\n\n---\n\nTwo.\n', '---\nlayout: post\ntitle: A post\n---\n\nOne.\n\n---\n\nTwo.\n', '---\ntheme: seriph\n---\n\nNo slide breaks.\n'];
  for (const text of plain) {
    assert.equal(deckKind(text), null, text);
    assert.equal(format.root(text, 'md'), false, text);
    assert.equal(formatOf('notes.md', text).id, 'markdown', text);
  }
  assert.equal(formatOf('deck.md', MARP).id, 'marp');
  assert.equal(formatOf('deck.md', format.sample).id, 'marp');
  assert.equal(formatOf('deck.marp', '').id, 'marp');
});

test('hostile decks end under 1 s with the budget notice', () => {
  const spent = (out) => out.notices.some((n) => n.code === 'import_work_spent');
  const breaks = underBudget(1000, () => fromMarp(`---\nmarp: true\n---\n${'---\n'.repeat(200_000)}`));
  assert.ok(spent(breaks));
  const filled = underBudget(1000, () => fromMarp(`---\nmarp: true\n---\n${'x\n---\n'.repeat(200_000)}`));
  assert.ok(spent(filled));
  const fence = `---\nmarp: true\n---\n\`\`\`\n${'---\nline\n'.repeat(100_000)}`;
  assert.equal(underBudget(1000, () => fromMarp(fence)).doc.blocks.filter((b) => b.type === 'heading').length, 1, 'no break inside the open fence');
  assert.ok(spent(underBudget(1000, () => fromMarp(fence, { budget: 500_000 }))));
  const comments = `---\nmarp: true\n---\n${'<!--\n'.repeat(100_000)}`;
  assert.ok(spent(underBudget(1000, () => fromMarp(comments, { budget: 300_000 }))));
  underBudget(1000, () => fromMarp(`---\nmarp: true\n---\n${'<!--'.repeat(100_000)}-->`));
});

test('a quoted front matter value reads with its escapes: the title toMarp writes reads back as the doc said it', async () => {
  const { toMarp } = await import('./marp.js');
  for (const title of ['Say "hi"', 'C:\\temp\\new', 'Tab \\t is not a tab', 'é 😀 \u2028 kept']) {
    const deck = toMarp({ title, blocks: [{ type: 'heading', level: 2, content: [{ type: 'text', value: 'One' }] }] });
    assert.equal(fromMarp(deck).doc.title, title.replace(/\s+/g, ' ').trim(), deck);
  }
  const deck = `---
marp: true
title: "Line\\x21 \\u00e9\\U0001F600 \\"q\\" \\\\ \\/"
author:
  - "Ada \\"Countess\\" Lovelace"
  - 'O''Brien'
date: '1 May'
---

# Start
`;
  const { doc } = fromMarp(deck);
  assert.equal(doc.title, 'Line! é😀 "q" \\ /');
  assert.deepEqual(doc.meta.author, ['Ada "Countess" Lovelace', "O'Brien"]);
  assert.equal(doc.meta.date, '1 May');
  assert.deepEqual(validate(doc), { ok: true });
});
