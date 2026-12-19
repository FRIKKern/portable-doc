// SPDX-License-Identifier: Apache-2.0
// fromZim reads a Zim desktop wiki page (zim-import.js): the header, headings, marks, links to the docs beside
// it, images, nested lists, checklists, code and @tags import as their blocks; only a .txt with the Zim header
// is taken by import's row; no address is fetched; and hostile pages stop on the import's work meter under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { IMPORT_WORK } from './import-work.js';
import { fromZim } from './index.js';
import { toZim } from './zim.js';

const t = (value) => ({ type: 'text', value });
const HEAD = 'Content-Type: text/x-zim-wiki\nWiki-Format: zim 0.6\n';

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

test('a Zim page with its header, headings, every mark, links, an image, lists, a checklist, code and @tags imports as those blocks', () => {
  const page = [
    'Content-Type: text/x-zim-wiki',
    'Wiki-Format: zim 0.6',
    'Creation-Date: 2024-01-05T10:00:00+01:00',
    '',
    '====== Trip plan ======',
    'Created Friday 05 January 2024',
    '',
    '===== Gear =====',
    "Pack **boots**, //socks//, __maps__, ~~tent~~, ''rope'', m^{2} and H_{2}O. @hiking @summer",
    'See [[Places:Coast|the coast]], [[+Packing]] and [[https://example.com/tides|tides]].',
    '{{./shore.png?width=200}}',
    '',
    '==== Lists ====',
    '* water',
    '\t* bottle',
    '\t* filter',
    '1. leave',
    '2. walk',
    '[ ] book hut',
    '[*] buy map',
    '[x] rent car',
    '[>] call ranger',
    '',
    '{{{code: lang="python3" linenumbers="True"',
    'print("low tide")',
    '}}}',
    '\tKeep to the path.',
  ].join('\r\n');
  const { doc, notices } = noFetch(() => fromZim(page, undefined, { page: 'Trip_plan' }));
  assert.deepEqual(doc, {
    title: 'Trip plan',
    meta: { date: '2024-01-05T10:00:00+01:00', tags: ['hiking', 'summer'] },
    blocks: [
      { type: 'paragraph', content: [t('Created Friday 05 January 2024')] },
      { type: 'heading', level: 2, content: [t('Gear')] },
      {
        type: 'paragraph',
        content: [
          t('Pack '), { type: 'strong', children: [t('boots')] }, t(', '), { type: 'em', children: [t('socks')] }, t(', '),
          { type: 'text', value: 'maps', marks: ['highlight'] }, t(', '), { type: 'strike', children: [t('tent')] }, t(', '),
          { type: 'code', value: 'rope' }, t(', m'), { type: 'text', value: '2', marks: ['sup'] }, t(' and H'), { type: 'text', value: '2', marks: ['sub'] },
          t('O. '), { type: 'tag', name: 'hiking' }, t(' '), { type: 'tag', name: 'summer' },
          t('\nSee '), { type: 'link', href: './Places/Coast.json', children: [t('the coast')] }, t(', '),
          { type: 'link', href: './Trip_plan/Packing.json', children: [t('+Packing')] }, t(' and '),
          { type: 'link', href: 'https://example.com/tides', children: [t('tides')] }, t('.'),
        ],
      },
      { type: 'image', src: './shore.png', width: 200 },
      { type: 'heading', level: 3, content: [t('Lists')] },
      { type: 'list', ordered: false, items: [{ content: [t('water')], children: [{ type: 'list', ordered: false, items: [[t('bottle')], [t('filter')]] }] }] },
      { type: 'list', ordered: true, items: [[t('leave')], [t('walk')]] },
      {
        type: 'list',
        ordered: false,
        task: true,
        items: [
          { content: [t('book hut')], checked: false },
          { content: [t('buy map')], checked: true },
          { content: [{ type: 'strike', children: [t('rent car')] }], checked: false },
          { content: [t('call ranger')], checked: false },
        ],
      },
      { type: 'code', value: 'print("low tide")', lang: 'python3' },
      { type: 'blockquote', content: [t('Keep to the path.')] },
    ],
  });
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices, [{ code: 'markup_kept_as_text', importer: 'zim', path: '/blocks/7', line: 22, kind: 'moved', fix: 'a [>] moved item has no doc form; it is kept unchecked' }]);
  // import Trip_plan.txt reads it the same way, the page's name from the file's.
  assert.deepEqual(importText('notebook/Trip_plan.txt', page), { doc, notices });
});

test('a .txt without the Zim header is not claimed by the row, and stays a plain text note', () => {
  assert.equal(formatOf('Home.txt', `${HEAD}\nHi\n`)?.id, 'zim');
  for (const body of ['Pack water.\n', `Notes\n${HEAD}`, 'Content-Type: text/plain\n\nHi\n', '====== Hi ======\n']) assert.equal(formatOf('Home.txt', body)?.id, 'text', body);
});

test('unknown objects keep their words with one notice per kind; paths out of the folder and unsafe addresses keep only their words', () => {
  const page = `${HEAD}\n{{{equation: type="latex"\nE = mc^2\n}}}\n\n{{{equation:\na + b\n}}}\n\n[[../../etc/passwd|secrets]] [[javascript:alert(1)|click]] {{../up.png}} {{/etc/x.png}} {{~/x.png}} [[mailto:a@example.com|mail]] [[#part]]\n`;
  const { doc, notices } = noFetch(() => fromZim(page));
  assert.deepEqual(doc.blocks.slice(0, 2), [{ type: 'paragraph', content: [t('E = mc^2')] }, { type: 'paragraph', content: [t('a + b')] }]);
  const words = doc.blocks[2].content;
  assert.deepEqual(words.slice(0, 2), [t('secrets '), { type: 'link', href: './javascript/alert(1).json', children: [t('click')] }]);
  assert.deepEqual(words[2], t(' ../up.png /etc/x.png ~/x.png '));
  assert.equal(words[3].href, 'mailto:a@example.com');
  assert.equal(words.at(-1).href, '#part');
  assert.deepEqual(notices.map((n) => [n.kind, n.line, n.path]), [['equation', 4, '/blocks/0']]);
  assert.ok(validate(doc).ok);
});

test('a web address in //italic// stays in it: its :// closes nothing, as toZim writes it and Zim reads it', () => {
  const em = (...children) => ({ type: 'em', children });
  const url = (href) => ({ type: 'link', href, children: [t(href)] });
  const read = (s) => fromZim(`${HEAD}\n${s}\n`).doc;
  assert.deepEqual(read('See //the tide table at https://example.com/tides today// first.').blocks, [
    { type: 'paragraph', content: [t('See '), em(t('the tide table at '), url('https://example.com/tides'), t(' today')), t(' first.')] },
  ]);
  // Two addresses and http, its closer right after the last one; a // after a word still closes.
  assert.deepEqual(read('//http://a.example/x and https://b.example/y//').blocks[0].content, [em(url('http://a.example/x'), t(' and '), url('https://b.example/y'))]);
  // A : with no address after its // still closes: //Note:// is italic, as toZim writes it.
  assert.deepEqual(read('//Note:// read on and //see http:// then').blocks[0].content, [em(t('Note:')), t(' read on and '), em(t('see http:')), t(' then')]);
  // Italic text holding an address, as toZim writes it, reads back as that italic text, the address linked.
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'mirror at https://example.org/m/ now', marks: ['em'] }] }] };
  const back = fromZim(toZim(doc)).doc;
  assert.deepEqual(back.blocks, [{ type: 'paragraph', content: [em(t('mirror at '), url('https://example.org/m/'), t(' now'))] }]);
  assert.ok(validate(back).ok);
  // 100,000 addresses after an unclosed // read in linear time: the closer is looked for once.
  const many = `${HEAD}\n//x ${'https://e.example/p '.repeat(100_000)}\n`;
  assert.equal(underBudget(1000, () => fromZim(many)).doc.blocks[0].content.filter((n) => n.type === 'link').length, 100_000);
});

test('hostile pages end on the work meter under 1 s: 60,000 tab-nested list items, an unclosed \'\'\' of 4 MB, 100,000 unclosed ** runs', () => {
  const budgetEnd = (read) => {
    assert.ok(validate(read.doc).ok);
    assert.equal(read.notices.at(-1).code, IMPORT_WORK.notice);
    assert.equal(read.notices.at(-1).rule, 'budget');
    return read;
  };
  const items = `${HEAD}\n${Array.from({ length: 60_000 }, (_, i) => `${'\t'.repeat(i % 64)}* item ${i}`).join('\n')}\n`;
  budgetEnd(noFetch(() => underBudget(1000, () => fromZim(items, { budget: 1_000_000 }))));
  underBudget(1000, () => fromZim(items));
  const code = `${HEAD}\n'''\n${'x = 1\n'.repeat(700_000)}`;
  assert.ok(code.length > 4_000_000);
  budgetEnd(underBudget(1000, () => fromZim(code, { budget: 1_000_000 })));
  // On the whole budget the unclosed ''' is a paragraph, every line kept.
  const whole = underBudget(1000, () => fromZim(code));
  assert.deepEqual(whole.notices, []);
  assert.equal(whole.doc.blocks.length, 1);
  assert.ok(whole.doc.blocks[0].content[0].value.startsWith("'''\nx = 1\n"));
  const stars = `${HEAD}\n${'**open\n\n'.repeat(100_000)}`;
  const cut = budgetEnd(underBudget(1000, () => fromZim(stars, { budget: 200_000 })));
  assert.equal(cut.doc.blocks[0].content[0].value, '**open');
  underBudget(1000, () => fromZim(stars));
});

test("an ordered list's first number other than 1 is its start, so a list toZim writes from 3. reads back from 3", () => {
  const item = (s) => [t(s)];
  const doc = { blocks: [{ type: 'list', ordered: true, start: 3, items: [{ content: item('three'), children: [{ type: 'list', ordered: true, start: 7, items: [item('seven')] }] }, item('four')] }] };
  const out = toZim(doc);
  assert.equal(out, `${HEAD}\n3. three\n\t7. seven\n4. four\n`);
  const back = fromZim(out).doc;
  assert.deepEqual(back.blocks, [{ type: 'list', ordered: true, start: 3, items: [{ content: item('three'), children: [{ type: 'list', ordered: true, start: 7, items: [item('seven')] }] }, item('four')] }]);
  assert.ok(validate(back).ok);
  // A list from 1, a bullet list, a lettered list and a checklist carry no start; 0. is a start of 0.
  const read = (s) => fromZim(`${HEAD}\n${s}\n`).doc.blocks.map((b) => b.start);
  assert.deepEqual(read('1. a\n2. b\n\n* a\n\nb. a\n\n[ ] a\n\n0. a'), [undefined, undefined, undefined, undefined, 0]);
  // A first number past the safe integers is no start: the list reads from 1.
  assert.deepEqual(read('99999999999999999999. a'), [undefined]);
});

test('a quote\'s last line "— name", which toZim writes for its cite, reads back as that cite', () => {
  const doc = { blocks: [{ type: 'blockquote', content: [t('Less is more.')], cite: 'Mies **van** der Rohe' }] };
  const out = toZim(doc);
  assert.equal(out, `${HEAD}\n\tLess is more.\n\t— Mies ''**''van''**'' der Rohe\n`);
  const back = fromZim(out);
  assert.deepEqual(back.doc.blocks, doc.blocks);
  assert.deepEqual(back.notices, []);
  assert.ok(validate(back.doc).ok);
  // Words over two lines keep both; a quote with no cite reads as before.
  const read = (s) => fromZim(`${HEAD}\n${s}\n`).doc.blocks;
  assert.deepEqual(read('\tKeep to\n\tthe **path**.\n\t— A ranger'), [
    { type: 'blockquote', content: [t('Keep to\nthe '), { type: 'strong', children: [t('path')] }, t('.')], cite: 'A ranger' },
  ]);
  assert.deepEqual(read('\tKeep to the path.'), [{ type: 'blockquote', content: [t('Keep to the path.')] }]);
  // A lone "— name" line is the quote's words; a — with nothing after it, or one inside a line, is no cite.
  assert.deepEqual(read('\t— A ranger'), [{ type: 'blockquote', content: [t('— A ranger')] }]);
  assert.deepEqual(read('\tKeep out.\n\t— '), [{ type: 'blockquote', content: [t('Keep out.\n—')] }]);
  assert.deepEqual(read('\tKeep out.\n\tSo — they said'), [{ type: 'blockquote', content: [t('Keep out.\nSo — they said')] }]);
  // A long quote, a long cite and a cite line of spaces each read in linear time.
  const lines = `${HEAD}\n${'\tline\n'.repeat(200_000)}\t— ${'name '.repeat(200_000)}\n`;
  const long = underBudget(1000, () => fromZim(lines)).doc.blocks;
  assert.equal(long.length, 1);
  assert.equal(long[0].cite, `name ${'name '.repeat(199_998)}name`);
  const spaces = `${HEAD}\n\tKeep out.\n\t—${' '.repeat(1_000_000)}\n`;
  assert.equal(underBudget(1000, () => fromZim(spaces)).doc.blocks[0].cite, undefined);
});

test('a page holding 100,000 different @tags, in a quote cite or a paragraph, reads in linear time, each tag once in meta.tags', () => {
  const many = Array.from({ length: 100_000 }, (_, i) => `@t${i}`).join(' ');
  for (const page of [`${HEAD}\n\tOrd\n\t— ${many}\n`, `${HEAD}\n${many} @t0 @t99999\n`]) {
    const { doc } = underBudget(1000, () => fromZim(page));
    assert.equal(doc.meta.tags.length, 100_000);
    assert.deepEqual([doc.meta.tags[0], doc.meta.tags.at(-1)], ['t0', 't99999']);
  }
});

test('a web or mail address with a ?query, which toZim writes in [[ ]], reads back as that link', () => {
  const link = (value, href) => ({ type: 'link', href, children: [t(value)] });
  const doc = {
    blocks: [
      {
        type: 'paragraph',
        content: [
          link('search', 'https://example.com/find?q=beans&page=2'),
          t(' and '),
          link('mail', 'mailto:desk@example.com?subject=Hi'),
          t(' and '),
          link('https://example.com/?a=1', 'https://example.com/?a=1'),
        ],
      },
    ],
  };
  const out = toZim(doc);
  assert.equal(
    out,
    `${HEAD}\n[[https://example.com/find?q=beans&page=2|search]] and [[mailto:desk@example.com?subject=Hi|mail]] and [[https://example.com/?a=1]]\n`,
  );
  const back = noFetch(() => fromZim(out));
  assert.deepEqual(back.doc.blocks, doc.blocks);
  assert.deepEqual(back.notices, []);
  assert.ok(validate(back.doc).ok);
  // A ? in a page or file name still names nothing, an address safeUrl refuses keeps its words, and inside
  // a link's words an address with a query is words.
  const read = (s) => fromZim(`${HEAD}\n${s}\n`).doc.blocks[0].content;
  assert.deepEqual(read('[[Home?x|home]]'), [t('home')]);
  assert.deepEqual(read('[[./notes.txt?x|notes]]'), [t('notes')]);
  assert.deepEqual(read('[[+Child?x|child]]'), [t('child')]);
  assert.deepEqual(read('[[javascript://x?alert(1)|trap]]'), [t('trap')]);
  assert.deepEqual(read('[[https://example.com/a|see [[https://example.com/b?c=1|b]]]]').filter((n) => n.type === 'link').length, 1);
  // 100,000 such links read in linear time.
  const many = `${HEAD}\n${'[[https://e.example/p?q=1&r=2|w]] '.repeat(100_000)}\n`;
  assert.equal(underBudget(1000, () => fromZim(many)).doc.blocks[0].content.filter((n) => n.type === 'link').length, 100_000);
});
