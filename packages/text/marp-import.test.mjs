// SPDX-License-Identifier: Apache-2.0
// fromMarp reads a Marp or Slidev deck (marp-import.js): one section per slide, its notes an expandable,
// directives and slide front matter left out with one notice each, plain Markdown never taken for a deck,
// no address fetched, and hostile decks stop on the import's work meter well under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { TEXT_READS, formatOf } from '../cli/import-formats.js';
import { IMPORT_WORK } from './import-work.js';
import { DECK_BACKGROUNDS_KEPT, MARP_DIRECTIVES_DROPPED, SLIDEV_FRONT_MATTER_DROPPED, fromMarp, isDeck } from './marp-import.js';

const t = (value) => ({ type: 'text', value });
const words = (b) => (b.content ?? []).map((c) => c.value ?? '').join('');
const headings = (doc) => doc.blocks.filter((b) => b.type === 'heading').map((b) => [b.level, words(b)]);
const codes = (notices) => notices.map((n) => n.code);

// Runs `read` with a fetch that fails the test when called.
function noFetch(read) {
  const was = globalThis.fetch;
  globalThis.fetch = (url) => assert.fail(`fetched ${url}`);
  try {
    return read();
  } finally {
    globalThis.fetch = was;
  }
}

const MARP = `---
marp: true
theme: gaia
paginate: true
title: Trail day
author: Ana Berg
date: 2026-12-04
---

<!-- _class: lead -->

# Trail day

Pack light.

---

## Water

Two litres each.

<!-- Fill up at the hut. -->

---

![bg left](./sky.png)

The view from the top.

<!--
Pause here.
Ask for questions.
-->

---

## Map

\`\`\`
---
not a break
\`\`\`
`;

test('a Marp deck: one section per slide, Slide n for one with no heading, notes as Notes, one directive notice', () => {
  const { doc, notices } = noFetch(() => fromMarp(MARP));
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Trail day');
  assert.deepEqual(doc.meta, { author: 'Ana Berg', date: '2026-12-04' });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'heading', 'paragraph', 'expandable', 'heading', 'image', 'paragraph', 'expandable', 'heading', 'code']);
  assert.deepEqual(headings(doc), [[2, 'Trail day'], [2, 'Water'], [2, 'Slide 3'], [2, 'Map']]);
  assert.deepEqual(doc.blocks[1], { type: 'paragraph', content: [t('Pack light.')] });
  const notes = doc.blocks.filter((b) => b.type === 'expandable');
  assert.deepEqual(notes.map((b) => b.summary), ['Notes', 'Notes']);
  assert.deepEqual(notes[0].blocks, [{ type: 'paragraph', content: [t('Fill up at the hut.')] }]);
  assert.match(words(notes[1].blocks[0]), /Pause here\.\s*Ask for questions\./);
  assert.equal(doc.blocks[6].src, './sky.png');
  assert.match(doc.blocks[10].value, /^---\nnot a break/);
  assert.deepEqual(codes(notices), [MARP_DIRECTIVES_DROPPED, DECK_BACKGROUNDS_KEPT]);
  assert.deepEqual(notices[0].keys.sort(), ['class', 'marp', 'paginate', 'theme']);
  assert.equal(notices[1].line, 26);
  // import takes the .md for a deck by its front matter, and reads it alike.
  assert.equal(formatOf('deck.md', MARP, TEXT_READS)?.id, 'marp');
  assert.deepEqual(importText('deck.md', MARP).doc, doc);
});

const SLIDEV = `---
theme: seriph
title: Trail day
---

# Trail day

---
layout: center
class: text-center
---

# Water

<!-- Fill up at the hut. -->

---

Just words.
`;

test('a Slidev deck imports alike: its slide front matter left out with one notice', () => {
  const { doc, notices } = fromMarp(SLIDEV);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Trail day');
  assert.deepEqual(headings(doc), [[2, 'Trail day'], [2, 'Water'], [2, 'Slide 3']]);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'expandable', 'heading', 'paragraph']);
  assert.deepEqual(doc.blocks[2].blocks, [{ type: 'paragraph', content: [t('Fill up at the hut.')] }]);
  assert.deepEqual(codes(notices), [SLIDEV_FRONT_MATTER_DROPPED]);
  assert.deepEqual(notices[0].keys.sort(), ['class', 'layout', 'theme']);
  assert.equal(formatOf('talk.md', SLIDEV, TEXT_READS)?.id, 'marp');
});

test('plain Markdown with --- rules is never a deck', () => {
  const plain = [
    '# Notes\n\nIntro.\n\n---\n\nMore.\n',
    '---\ntitle: Notes\n---\n\nIntro.\n\n---\n\nMore.\n',
    '---\nlayout: post\ntitle: Notes\n---\n\nIntro.\n\n---\n\nMore.\n',
    '---\ntheme: dark\n---\n\nNo slide break.\n',
    '---\nmarp: false\n---\n\nA\n\n---\n\nB\n',
  ];
  for (const text of plain) {
    assert.equal(isDeck(text), false, text);
    assert.equal(formatOf('notes.md', text, TEXT_READS)?.id, 'markdown', text);
  }
});

test('hostile decks end on the work meter under 1 s with a budget notice: 200,000 slide breaks, an unclosed fence across 1 MB, 100,000 nested comments', () => {
  const budgetEnd = (read) => {
    assert.ok(validate(read.doc).ok);
    assert.equal(read.notices.at(-1).code, IMPORT_WORK.notice);
    assert.equal(read.notices.at(-1).rule, 'budget');
    return read;
  };
  const head = '---\nmarp: true\n---\n\n# A\n\n';
  const breaks = `${head}${'---\n'.repeat(200_000)}`;
  const cut = budgetEnd(noFetch(() => underBudget(1000, () => fromMarp(breaks))));
  // The slide breaks past the budget keep their text as one plain paragraph.
  assert.equal(cut.doc.blocks.at(-1).type, 'paragraph');
  const fence = `${head}\`\`\`\n${'x = 1\n---\n'.repeat(100_000)}`;
  assert.ok(fence.length > 1_000_000);
  budgetEnd(underBudget(1000, () => fromMarp(fence, { budget: 200_000 })));
  // On the whole budget the fence is one code block, its --- lines in it; only the marp key is noticed.
  const whole = underBudget(1000, () => fromMarp(fence));
  assert.deepEqual(codes(whole.notices), [MARP_DIRECTIVES_DROPPED]);
  assert.deepEqual(whole.doc.blocks.map((b) => b.type), ['heading', 'code']);
  const nested = `${head}${'<!--'.repeat(100_000)}x${'-->'.repeat(100_000)}\n`;
  budgetEnd(underBudget(1000, () => fromMarp(nested, { budget: 200_000 })));
  const lines = `${head}${'<!-- a\n'.repeat(100_000)}-->\n`;
  budgetEnd(underBudget(1000, () => fromMarp(lines, { budget: 200_000 })));
});
