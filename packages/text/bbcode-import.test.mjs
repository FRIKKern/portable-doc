// SPDX-License-Identifier: Apache-2.0
// fromBBCode reads a forum post into a doc: headings by size or [h1], marks, links, nested lists,
// named quotes, code, tables, images, spoilers; every shared case toBBCode writes comes back with its
// words; and a hostile post is cut by the import's one work meter. Synthetic posts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { fromBBCode, toBBCode, toPlainText } from './index.js';

const t = (value) => [{ type: 'text', value }];
const POST = `[size=150][b]Patch notes[/b][/size]

Some [B]bold[/b], [i]italic[/i], [code]x = 1[/code] and mc[sup]2[/sup], see [url=https://example.com/a]the site[/url].

[list=1]
[*]One
[list]
[*]Inner
[/list]
[*]Two
[/list]

[quote="Ana"]Try this:
[code=js]let x = 1;
[/code][/quote]

[table][tr][th]Name[/th][th]Age[/th][/tr][tr][td]Bo[/td][td]3[/td][/tr][/table]

[img]https://example.com/p.png[/img]
[spoiler]Hidden [color=red]red[/color] [COLOR=blue]blue[/COLOR] words[/spoiler]
[hr]`;

test('a forum post imports to headings, marks, a link, a nested list, a quote by Ana with its code, a table, an image, a spoiler and a divider', () => {
  const { doc, notices } = fromBBCode(POST);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, content: t('Patch notes') },
    {
      type: 'paragraph',
      content: [
        ...t('Some '), { type: 'strong', children: t('bold') }, ...t(', '), { type: 'em', children: t('italic') }, ...t(', '), { type: 'code', value: 'x = 1' },
        ...t(' and mc'), { type: 'text', value: '2', marks: ['sup'] }, ...t(', see '), { type: 'link', href: 'https://example.com/a', children: t('the site') }, ...t('.'),
      ],
    },
    { type: 'list', ordered: true, items: [{ content: t('One'), children: [{ type: 'list', ordered: false, items: [{ content: t('Inner') }] }] }, { content: t('Two') }] },
    { type: 'blockquote', content: t('Try this:'), cite: 'Ana' },
    { type: 'code', value: 'let x = 1;', lang: 'js' },
    { type: 'table', head: [t('Name'), t('Age')], rows: [[t('Bo'), t('3')]] },
    { type: 'image', src: 'https://example.com/p.png' },
    { type: 'expandable', summary: 'Spoiler', blocks: [{ type: 'paragraph', content: t('Hidden red blue words') }] },
    { type: 'divider' },
  ]);
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.count, n.line]), [['markup_kept_as_text', 'bbcode', 'color', 2, 20]]);
});

test("Steam's [h1], [olist] and a quote in a quote read too; a tag left open closes at its parent's end", () => {
  const { doc } = fromBBCode('[h1]Guide[/h1]\n[olist][*]a[*]b[/olist]\n[quote=Bob;123][quote=Cy]first[/quote]reply [b]open[/quote]\nafter');
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: t('Guide') },
    { type: 'list', ordered: true, items: [{ content: t('a') }, { content: t('b') }] },
    { type: 'blockquote', content: t('first'), cite: 'Cy' },
    { type: 'blockquote', content: [...t('reply '), { type: 'strong', children: t('open') }], cite: 'Bob' },
    { type: 'paragraph', content: t('after') },
  ]);
});

test('an unsafe link or image keeps no address, and nothing is fetched', () => {
  const { doc } = fromBBCode('[url=javascript:alert(1)]words[/url] [img]javascript:alert(1)[/img]');
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: t('words') }]);
  for (const input of [undefined, null, 42, '', '[', '[/b]', '[*]', '[list=1][/list]', '[table][/table]']) assert.ok(validate(fromBBCode(input).doc).ok, `${input}`);
});

test('every shared case toBBCode writes, in both flavours, imports back as a valid doc with the words it holds', async () => {
  const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
  const lost = [];
  for (const c of await fixtureCases()) {
    for (const flavor of ['phpbb', 'steam']) {
      const out = toBBCode({ blocks: c.blocks }, { flavor });
      const { doc } = fromBBCode(out);
      assert.ok(validate(doc).ok, `${c.folder}/${c.name} ${flavor}`);
      const back = new Set(wordsIn(toPlainText(doc)));
      // The words the post holds: an equation's TeX is written as code, so plain text's mc² is not among them.
      const held = new Set(wordsIn(out));
      for (const w of new Set(wordsIn(toPlainText({ blocks: c.blocks })))) if (held.has(w) && !back.has(w)) lost.push(`${c.folder}/${c.name} ${flavor}: ${w}`);
    }
  }
  assert.deepEqual(lost, []);
});

test('50,000 nested [quote], 100,000 unclosed [b] and a 1 MB [code] with no end each end with the budget notice in under 1 s', () => {
  const quotes = underBudget(1000, () => fromBBCode(`${'[quote]'.repeat(50_000)}deep${'[/quote]'.repeat(50_000)}`));
  const bolds = underBudget(1000, () => fromBBCode(`${'[b]'.repeat(100_000)}end`));
  // An open [code] runs to the text's end and is charged all of it, so a budget under its size cuts it.
  const code = underBudget(1000, () => fromBBCode(`[code]${'x = 1;\n'.repeat(150_000)}`, { budget: 500_000 }));
  for (const out of [quotes, bolds, code]) {
    assert.ok(validate(out.doc).ok);
    assert.equal(out.notices.at(-1).code, 'import_work_spent');
    assert.equal(out.notices.at(-1).rule, 'budget');
  }
  assert.deepEqual(quotes.doc.blocks.at(-1), { type: 'paragraph', content: t('deep') });
  assert.deepEqual(bolds.doc.blocks.at(-1), { type: 'paragraph', content: t('end') });
});

test('a link to an address past 256 characters, which toBBCode writes as [url=…]words[/url], reads back as that link', () => {
  const href = `https://example.com/search?${'tag=a&'.repeat(60)}end=1`;
  const blocks = [{ type: 'paragraph', content: [...t('see '), { type: 'link', href, children: t('the results') }, ...t('.')] }];
  for (const flavor of ['phpbb', 'steam']) {
    const out = toBBCode({ blocks }, { flavor });
    assert.equal(out, `see [url=${href}]the results[/url].\n`);
    assert.deepEqual(fromBBCode(out).doc.blocks, blocks, flavor);
  }
  // As long as a browser takes; a longer value is no tag, its words kept as text.
  const max = `https://e.com/${'x'.repeat(2048 - 14)}`;
  assert.deepEqual(fromBBCode(`[url=${max}]w[/url]`).doc.blocks, [{ type: 'paragraph', content: [{ type: 'link', href: max, children: t('w') }] }]);
  assert.deepEqual(fromBBCode(`[url=${max}x]w[/url]`).doc.blocks, [{ type: 'paragraph', content: t(`[url=${max}x]w`) }]);
});

test("an item that is only inline code, [*][code]…[/code] on the item's line, keeps it as the item's words; on a line under [*] it is a code block", () => {
  const blocks = [
    {
      type: 'list',
      ordered: false,
      items: [
        { content: [{ type: 'code', value: 'npm ci' }] },
        { content: t('then'), children: [{ type: 'code', value: 'npm test\nnpm run check' }] },
        { content: [], children: [{ type: 'code', value: 'npm run fences' }] },
      ],
    },
  ];
  for (const flavor of ['phpbb', 'steam']) {
    const out = toBBCode({ blocks }, { flavor });
    assert.equal(out, '[list]\n[*][code]npm ci[/code]\n[*]then\n[code]npm test\nnpm run check[/code]\n[*]\n[code]npm run fences[/code]\n[/list]\n');
    assert.deepEqual(fromBBCode(out).doc.blocks, blocks, flavor);
  }
  // A [code] on a line of its own, outside a list, is still a code block.
  assert.deepEqual(fromBBCode('[code]npm ci[/code]').doc.blocks, [{ type: 'code', value: 'npm ci' }]);
});

test('300,000 [ that open no tag and 500 values of 2,100 characters that never close are read whole, each charged what it read, in linear time', () => {
  const short = underBudget(1000, () => fromBBCode('[a '.repeat(300_000)));
  const values = [`[a=${'x'.repeat(2100)}`.repeat(500), `[url=${'x'.repeat(2100)}`.repeat(500), `[url=https://e.com/${'x'.repeat(2100)}]w`.repeat(500)];
  const long = values.map((post) => underBudget(1000, () => fromBBCode(post)));
  for (const out of [short, ...long]) {
    assert.ok(validate(out.doc).ok);
    assert.deepEqual(out.notices, []);
  }
  assert.deepEqual(short.doc.blocks, [{ type: 'paragraph', content: t('[a '.repeat(300_000).trimEnd()) }]);
  // Each a text of every character as written, none cut by the budget.
  for (const [k, out] of long.entries()) assert.deepEqual(out.doc.blocks, [{ type: 'paragraph', content: t(values[k]) }]);
});

test('20,000 inline [code], [url] or [img] of only spaces on one line are read in linear time', () => {
  // Each such tag asks whether its paragraph has words yet; the answer is kept as the paragraph grows, not read again
  // from every piece before it, which took seconds here.
  const n = 20_000;
  const code = underBudget(150, () => fromBBCode(`${'[code] [/code]'.repeat(n)}end`));
  const url = underBudget(150, () => fromBBCode(`${'[url] [/url]'.repeat(n)}end`));
  const img = underBudget(150, () => fromBBCode(`${' [img] [/img]'.repeat(n)}end`));
  for (const out of [code, url, img]) {
    assert.ok(validate(out.doc).ok);
    assert.deepEqual(out.notices, []);
  }
  // The first space is the paragraph's start, trimmed; every other is kept as code.
  assert.deepEqual(code.doc.blocks, [{ type: 'paragraph', content: [...Array.from({ length: n - 1 }, () => ({ type: 'code', value: ' ' })), ...t('end')] }]);
  for (const out of [url, img]) assert.deepEqual(out.doc.blocks, [{ type: 'paragraph', content: t('end') }]);
});

test('a code block whose source starts with blank lines, which fromBBCode would read one line end short, reads back with every one', () => {
  for (const value of ['\nlet x = 1;', '\n\n# Notes\nrun it', 'no blank line first']) {
    const blocks = [{ type: 'code', value }];
    for (const flavor of ['phpbb', 'steam']) {
      const out = toBBCode({ blocks }, { flavor });
      assert.equal(out, `[code]${value.startsWith('\n') ? '\n' : ''}${value}[/code]\n`, flavor);
      assert.deepEqual(fromBBCode(out).doc.blocks, blocks, flavor);
    }
  }
  // A [code] a forum post opens with a line end still reads without it.
  assert.deepEqual(fromBBCode('[code]\nnpm ci\n[/code]').doc.blocks, [{ type: 'code', value: 'npm ci' }]);
});

test('a heading holding a link or inline code, which toBBCode writes in [size=][b], reads back as that heading', () => {
  const link = { type: 'link', href: 'https://example.com/notes', children: t('the notes') };
  const blocks = [
    { type: 'heading', level: 1, content: [...t('Read '), link] },
    { type: 'heading', level: 2, content: [...t('The '), { type: 'code', value: 'init' }, ...t(' call')] },
    { type: 'heading', level: 3, content: [link] },
  ];
  const out = toBBCode({ blocks });
  assert.equal(
    out,
    '[size=200][b]Read [url=https://example.com/notes]the notes[/url][/b][/size]\n\n' +
      '[size=150][b]The [code]init[/code] call[/b][/size]\n\n' +
      '[size=120][b][url=https://example.com/notes]the notes[/url][/b][/size]\n',
  );
  assert.deepEqual(fromBBCode(out).doc.blocks, blocks);
  // A bold line with no [size=] that holds a link or code is still a paragraph, not a heading.
  assert.deepEqual(fromBBCode('[b]See [url=https://example.com/]this[/url][/b]').doc.blocks, [
    { type: 'paragraph', content: [{ type: 'strong', children: t('See ') }, { type: 'link', href: 'https://example.com/', children: [{ type: 'strong', children: t('this') }] }] },
  ]);
  // So is one in a [size=] smaller than a level 3 heading's, which toBBCode never writes for a heading.
  assert.deepEqual(fromBBCode('[size=100][b][url=https://example.com/]x[/url][/b][/size]').doc.blocks, [
    { type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/', children: [{ type: 'strong', children: t('x') }] }] },
  ]);
  assert.deepEqual(fromBBCode('[size=100][b][code]x[/code][/b][/size]').doc.blocks, [
    { type: 'paragraph', content: [{ type: 'strong', children: [{ type: 'code', value: 'x' }] }] },
  ]);
});

test('a quote with a cite, which toBBCode writes as a last line "— name", reads back with that cite, not the line as its words', () => {
  const cases = [
    [{ type: 'blockquote', content: t('Hello'), cite: 'Ann' }],
    [{ type: 'blockquote', content: [{ type: 'strong', children: t('Ship it') }, ...t('\nthen rest')], cite: 'Ann Lee' }],
    [{ type: 'blockquote', content: [], cite: 'Bo [ed.]' }],
    [{ type: 'list', ordered: false, items: [{ content: t('a'), children: [{ type: 'blockquote', content: t('Hi'), cite: 'Cy' }] }] }],
  ];
  for (const blocks of cases) {
    for (const flavor of ['phpbb', 'steam']) assert.deepEqual(fromBBCode(toBBCode({ blocks }, { flavor })).doc.blocks, blocks, flavor);
  }
  assert.equal(toBBCode({ blocks: cases[0] }), '[quote]\nHello\n— Ann\n[/quote]\n');
  // Only a plain line of its own in a quote with no name: a named quote's last line, a dash inside a line,
  // a marked line and a dash with no name after it stay words.
  assert.deepEqual(fromBBCode('[quote="Bo"]Hi\n— Ann[/quote]').doc.blocks, [{ type: 'blockquote', content: t('Hi\n— Ann'), cite: 'Bo' }]);
  assert.deepEqual(fromBBCode('[quote]a — Ann[/quote]').doc.blocks, [{ type: 'blockquote', content: t('a — Ann') }]);
  assert.deepEqual(fromBBCode('[quote][b]Hi[/b]— Ann[/quote]').doc.blocks, [{ type: 'blockquote', content: [{ type: 'strong', children: t('Hi') }, ...t('— Ann')] }]);
  assert.deepEqual(fromBBCode('[quote]Hi\n[b]— Ann[/b][/quote]').doc.blocks, [{ type: 'blockquote', content: [...t('Hi\n'), { type: 'strong', children: t('— Ann') }] }]);
  assert.deepEqual(fromBBCode('[quote]Hi\n— [/quote]').doc.blocks, [{ type: 'blockquote', content: t('Hi\n—') }]);
  // A post's own "— name" line, after a blank line too, is its quote's cite.
  assert.deepEqual(fromBBCode('[quote]Hi\n\n— Ann[/quote]').doc.blocks, [{ type: 'blockquote', content: t('Hi'), cite: 'Ann' }]);
});

test('a paragraph all in bold, which reads like a level 4 heading, comes back from toBBCode as that paragraph', () => {
  const Z = '​';
  const bold = (value) => ({ type: 'strong', children: t(value) });
  const blocks = [
    { type: 'heading', level: 4, content: t('Rules') },
    { type: 'paragraph', content: [bold('Read this first.')] },
    { type: 'paragraph', content: [bold('Two'), ...t(' '), { type: 'strong', children: [{ type: 'em', children: t('marks') }] }] },
    { type: 'paragraph', content: [...t(Z), bold('After a zero-width space')] },
    { type: 'paragraph', content: [bold('Half'), ...t(' plain')] },
    { type: 'blockquote', content: [bold('Quoted')] },
  ];
  for (const flavor of ['phpbb', 'steam']) {
    const out = toBBCode({ blocks }, { flavor });
    assert.deepEqual(fromBBCode(out).doc.blocks, blocks, flavor);
  }
  // The heading is bold alone; the paragraph has the zero-width space before it, and only it.
  assert.equal(
    toBBCode({ blocks: blocks.slice(0, 2) }),
    `[b]Rules[/b]\n\n${Z}[b]Read this first.[/b]\n`,
  );
  assert.equal(toBBCode({ blocks: [blocks[4]] }), '[b]Half[/b] plain\n');
  // A post's own bold line is still a heading, and a zero-width space before words not all bold is kept.
  assert.deepEqual(fromBBCode('[b]Rules[/b]').doc.blocks, [{ type: 'heading', level: 4, content: t('Rules') }]);
  assert.deepEqual(fromBBCode(`${Z}[b]a[/b] b`).doc.blocks, [{ type: 'paragraph', content: [...t(Z), bold('a'), ...t(' b')] }]);
});

test('a zero-width space is dropped only as toBBCode writes it: at the top, as plain text, one run right before the bold words', () => {
  const Z = '​';
  const bold = (value) => ({ type: 'strong', children: t(value) });
  // In a quote, in code, or as runs parted by a space, it is the doc's own text and stays.
  const posts = [
    [`[quote]${Z}[b]x[/b][/quote]`, [{ type: 'blockquote', content: [...t(Z), bold('x')] }]],
    [`[code]${Z}[/code][b]x[/b]`, [{ type: 'paragraph', content: [{ type: 'code', value: Z }, bold('x')] }]],
    [`${Z} ${Z}[b]x[/b]`, [{ type: 'paragraph', content: [...t(`${Z} ${Z}`), bold('x')] }]],
  ];
  for (const [post, blocks] of posts) {
    assert.deepEqual(fromBBCode(post).doc.blocks, blocks, post);
    // And toBBCode writes each so it reads back the same, adding no space of its own.
    for (const flavor of ['phpbb', 'steam']) {
      const out = toBBCode({ blocks }, { flavor });
      assert.ok(!out.startsWith(`${Z}${Z}`), `${flavor}: ${JSON.stringify(out)}`);
      assert.deepEqual(fromBBCode(out).doc.blocks, blocks, `${flavor}: ${post}`);
    }
  }
  // A list item's or a callout's bold paragraph is in [list] or [quote], where no bold line is a heading: no space.
  const nested = [
    { type: 'list', items: [{ content: t('a'), children: [{ type: 'paragraph', content: [bold('b')] }] }] },
    { type: 'callout', tone: 'note', content: [], slots: { body: [{ type: 'paragraph', content: [bold('c')] }] } },
  ];
  for (const flavor of ['phpbb', 'steam']) assert.ok(!toBBCode({ blocks: nested }, { flavor }).includes(Z), flavor);
});
