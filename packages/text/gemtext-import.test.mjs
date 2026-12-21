// SPDX-License-Identifier: Apache-2.0
// fromGemtext reads a Gemini capsule's page (gemtext-import.js): each line type imports as its block, the
// links a paragraph lists after it land on its words, addresses are kept or dropped as the rules say, no
// address is fetched, and hostile pages stop on the import's work meter well under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { IMPORT_WORK } from './import-work.js';
import { toGemtext } from './gemtext.js';
import { fromGemtext } from './index.js';

const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
const list = (...items) => ({ type: 'list', ordered: false, items: items.map((item) => [item]) });

// Runs `read` with a fetch that records every call, and fails when there was one.
function noFetch(read) {
  const was = globalThis.fetch;
  const asked = [];
  globalThis.fetch = (url) => {
    asked.push(String(url));
    return Promise.reject(new Error('fetched'));
  };
  try {
    return read();
  } finally {
    globalThis.fetch = was;
    assert.deepEqual(asked, []);
  }
}

test('a capsule page with a title, two heading levels, a paragraph and its links, an image, a list, a quote and code imports as those blocks', () => {
  const page = [
    '# Tide notes',
    '',
    '## Gear',
    'Read the tide table and the moon guide before you go.',
    '=> gemini://example.org/tides.gmi tide table',
    '=> moon/guide.gmi moon guide',
    '=> images/shore.png The shore at low water',
    '### Pack',
    '* boots',
    '* a rope',
    '> The sea keeps',
    '> its own time.',
    '```python',
    'def low(t):',
    '',
    '    return t < 2',
    '```',
    'Bye.',
  ].join('\r\n');
  const { doc, notices } = noFetch(() => fromGemtext(page));
  assert.deepEqual(doc, {
    title: 'Tide notes',
    blocks: [
      { type: 'heading', level: 2, content: [t('Gear')] },
      { type: 'paragraph', content: [t('Read the '), link('gemini://example.org/tides.gmi', 'tide table'), t(' and the '), link('moon/guide.gmi', 'moon guide'), t(' before you go.')] },
      { type: 'image', src: 'images/shore.png', alt: 'The shore at low water' },
      { type: 'heading', level: 3, content: [t('Pack')] },
      list(t('boots'), t('a rope')),
      { type: 'blockquote', content: [t('The sea keeps\nits own time.')] },
      { type: 'code', value: 'def low(t):\n\n    return t < 2', lang: 'python' },
      { type: 'paragraph', content: [t('Bye.')] },
    ],
  });
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices, []);
  // import page.gmi and page.gemini read it the same way.
  assert.deepEqual(importText('page.gmi', page), { doc, notices });
  assert.deepEqual(importText('page.GEMINI', page), { doc, notices });
});

test('links whose words are not in the paragraph, or that stand alone, are a list; unsafe and out-of-folder addresses keep their words', () => {
  const { doc } = noFetch(() =>
    fromGemtext('Some words.\n=> https://example.com/a Elsewhere\n=> gemini://example.org/\n\n=> javascript:alert(1) Click\n=> ../../etc/passwd Secrets\n=> //host/x Far\n=> mailto:a@example.com Mail\n\n=> javascript:x.png Pic\n```ascii art of a cat\n=^.^=\n'),
  );
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('Some words.')] },
    list(link('https://example.com/a', 'Elsewhere'), link('gemini://example.org/', 'gemini://example.org/')),
    list(t('Click'), t('Secrets'), t('Far'), link('mailto:a@example.com', 'Mail')),
    { type: 'paragraph', content: [t('Pic')] },
    // An alt of more than one word is no language; a ``` left open runs to the end.
    { type: 'code', value: '=^.^=' },
  ]);
  assert.ok(validate(doc).ok);
});

test('a line toGemtext escaped with a zero-width space reads back as its words, the space gone; any other one stays', () => {
  const Z = '\u200b';
  const said = ['=> https://example.com/x go', '# not a heading', '* not an item', '> not a quote', '```', `${Z}# held`, `${Z}plain`, `a ${Z}# b`];
  const blocks = said.map((value) => ({ type: 'paragraph', content: [t(value)] }));
  const page = toGemtext({ blocks });
  assert.equal(page, [`${Z}=> https://example.com/x go`, `${Z}# not a heading`, `${Z}* not an item`, `${Z}> not a quote`, `${Z}\`\`\``, `${Z}${Z}# held`, `${Z}plain`, `a ${Z}# b`].join('\n\n') + '\n');
  const { doc, notices } = fromGemtext(page);
  assert.deepEqual(doc.blocks, blocks);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  // The escaped paragraph still takes the links listed after it on its words.
  assert.deepEqual(fromGemtext(`${Z}# Bed notes\n=> https://example.com/bed Bed\n`).doc.blocks, [
    { type: 'paragraph', content: [t('# '), link('https://example.com/bed', 'Bed'), t(' notes')] },
  ]);
  // A long run of zero-width spaces before syntax loses one, in linear time.
  const run = Z.repeat(2_000_000);
  const read = underBudget(1000, () => fromGemtext(`${run}#\n${run}x\n`));
  assert.deepEqual(read.doc.blocks, [{ type: 'paragraph', content: [t(`${run.slice(1)}#`)] }, { type: 'paragraph', content: [t(`${run}x`)] }]);
});

test('hostile pages end on the work meter under 1 s: 1,000,000 => lines, an unclosed ``` of 4 MB, one 4 MB line', () => {
  const budgetEnd = (read) => {
    assert.ok(validate(read.doc).ok);
    assert.equal(read.notices.at(-1).code, IMPORT_WORK.notice);
    assert.equal(read.notices.at(-1).rule, 'budget');
    return read;
  };
  const links = `Words.\n${'=> gemini://example.org/a a\n'.repeat(1_000_000)}`;
  const many = budgetEnd(noFetch(() => underBudget(1000, () => fromGemtext(links))));
  assert.equal(many.doc.blocks[1].type, 'list');
  const code = `\`\`\`\n${'x = 1\n'.repeat(700_000)}`;
  assert.ok(code.length > 4_000_000);
  budgetEnd(underBudget(1000, () => fromGemtext(code, { budget: 1_000_000 })));
  // On the whole budget it is one code block, every line kept.
  const whole = underBudget(1000, () => fromGemtext(code));
  assert.deepEqual(whole.notices, []);
  assert.equal(whole.doc.blocks[0].value.length, code.length - 5);
  const long = `# ${'w '.repeat(2_000_000)}\n`;
  const one = budgetEnd(underBudget(1000, () => fromGemtext(long, { budget: 1_000_000 })));
  // The line the meter stopped at is kept as written, as one paragraph.
  assert.deepEqual(one.doc.blocks, [{ type: 'paragraph', content: [t(long.trim())] }]);
  assert.equal(one.notices.at(-1).line, 1);
});
