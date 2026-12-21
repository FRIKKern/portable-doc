import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromWikitext, toWikitext } from './index.js';

const t = (value) => ({ type: 'text', value });

test('a MediaWiki page reads as a valid doc: a title, nested headings, marks, a wikilink, a framed file, a table, a nested list, refs, code, an infobox noticed and a category as a tag', () => {
  const wiki = [
    '= Field Guide =',
    '{{Infobox',
    '| name = Beds',
    '| rows = 4',
    '}}',
    "'''Gardens''' grow ''slowly'' and '''''well'''''.<ref>First note.</ref>",
    '',
    '== Planting ==',
    'See [[Soil care|the soil page]] and [[Compost]].',
    '',
    '[[File:Beds.png|thumb|left|Raised beds in spring]]',
    '',
    '=== Rows ===',
    '{| class="wikitable"',
    '! Name !! Rows',
    '|-',
    '| Bean || 4',
    '|-',
    '| Pea || 2',
    '|}',
    '',
    '* Dig',
    '*# Turn',
    '*# Rake',
    '* Plant',
    '',
    '<syntaxhighlight lang="python">',
    'def bed():',
    '    return 4',
    '</syntaxhighlight>',
    '',
    'Water daily.<ref name="w">Twice in summer.</ref>',
    '',
    '== Notes ==',
    '<references/>',
    '',
    '[[Category:Docs]]',
  ].join('\n');
  const { doc, notices } = fromWikitext(wiki);
  assert.deepEqual(doc, {
    title: 'Field Guide',
    meta: { tags: ['Docs'] },
    blocks: [
      { type: 'paragraph', content: [t('Infobox')] },
      {
        type: 'paragraph',
        content: [
          { type: 'strong', children: [t('Gardens')] },
          t(' grow '),
          { type: 'em', children: [t('slowly')] },
          t(' and '),
          { type: 'strong', children: [{ type: 'em', children: [t('well')] }] },
          t('.[1]'),
        ],
      },
      { type: 'heading', level: 2, content: [t('Planting')] },
      {
        type: 'paragraph',
        content: [
          t('See '),
          { type: 'wikilink', target: 'Soil care', children: [t('the soil page')] },
          t(' and '),
          { type: 'wikilink', target: 'Compost', children: [t('Compost')] },
          t('.'),
        ],
      },
      { type: 'figure', child: { type: 'image', src: 'Beds.png', alt: 'Raised beds in spring' }, caption: 'Raised beds in spring' },
      { type: 'heading', level: 3, content: [t('Rows')] },
      {
        type: 'table',
        head: [[t('Name')], [t('Rows')]],
        rows: [
          [[t('Bean')], [t('4')]],
          [[t('Pea')], [t('2')]],
        ],
      },
      {
        type: 'list',
        ordered: false,
        items: [{ content: [t('Dig')], children: [{ type: 'list', ordered: true, items: [[t('Turn')], [t('Rake')]] }] }, [t('Plant')]],
      },
      { type: 'code', value: 'def bed():\n    return 4', lang: 'python' },
      { type: 'paragraph', content: [t('Water daily.[2]')] },
      { type: 'heading', level: 2, content: [t('Notes')] },
      { type: 'footnote', notes: [{ text: 'First note.' }, { text: 'Twice in summer.' }] },
    ],
  });
  assert.deepEqual(
    notices.map(({ code, name, path, line }) => ({ code, name, path, line })),
    [{ code: 'wikitext_template_kept', name: 'Infobox', path: '/blocks/0', line: 2 }],
  );
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('a toc, definitions, nowiki, external and bare links, a divider, space-led and <pre> code, and a named ref used twice with its notes at the end', () => {
  const wiki = [
    '__TOC__',
    '; Term : Its meaning',
    '; Other',
    ': Second meaning',
    "<nowiki>''not italic''</nowiki> and [https://example.com the site] or https://example.org/a.",
    '----',
    ' indented code',
    ' second line',
    '<pre>raw &amp; text</pre>',
    'Again.<ref name="a">Once.</ref> More.<ref name="a" />',
  ].join('\n');
  const { doc, notices } = fromWikitext(wiki);
  assert.deepEqual(doc, {
    blocks: [
      { type: 'toc' },
      {
        type: 'list',
        ordered: false,
        items: [
          [{ type: 'strong', children: [t('Term')] }, t(': Its meaning')],
          [{ type: 'strong', children: [t('Other')] }, t(': Second meaning')],
        ],
      },
      {
        type: 'paragraph',
        content: [
          t("''not italic'' and "),
          { type: 'link', href: 'https://example.com', children: [t('the site')] },
          t(' or '),
          { type: 'link', href: 'https://example.org/a', children: [t('https://example.org/a')] },
          t('.'),
        ],
      },
      { type: 'divider' },
      { type: 'code', value: 'indented code\nsecond line' },
      { type: 'code', value: 'raw & text' },
      { type: 'paragraph', content: [t('Again.[1] More.[1]')] },
      { type: 'footnote', notes: [{ text: 'Once.' }] },
    ],
  });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
});

test('each template name is noticed once, its plain arguments kept as words; a page with no = heading has no title', () => {
  const { doc, notices } = fromWikitext('== Words ==\nSay {{lang|fr|bonjour}} and {{lang|de|hallo}}.\n');
  assert.deepEqual(doc, {
    blocks: [
      { type: 'heading', level: 2, content: [t('Words')] },
      { type: 'paragraph', content: [t('Say lang: fr, bonjour and lang: de, hallo.')] },
    ],
  });
  assert.deepEqual(
    notices.map(({ name, path, line }) => ({ name, path, line })),
    [{ name: 'lang', path: '/blocks/1', line: 2 }],
  );
});

test('anything at all reads without throwing', () => {
  for (const s of [undefined, '', '{{', '[[', '{|', "'''", '<ref>', '=', '*#;:'.repeat(50), '{{a|{{b|{{c}}}}}}', '[[File:]]']) {
    const { doc } = fromWikitext(s);
    assert.ok(validate(doc).ok, String(s));
  }
});

test('nested templates, many template names and unclosed tags are each read in one pass: 200 kB of each finishes in under 1 s', () => {
  const n = 50_000;
  const nested = underBudget(1000, () => fromWikitext(`${'{{'.repeat(n)}a${'}}'.repeat(n)}`));
  assert.deepEqual(nested.doc.blocks, [{ type: 'paragraph', content: [t('a')] }]);
  assert.deepEqual(nested.notices.map((x) => [x.name, x.line]), [['a', 1]]);
  const distinct = underBudget(1000, () => fromWikitext(Array.from({ length: 20_000 }, (_, k) => `{{t${k}}}\n`).join('')));
  assert.equal(distinct.notices.length, 20_000);
  assert.deepEqual(distinct.notices.at(-1), { code: 'wikitext_template_kept', name: 't19999', path: '/blocks/0', line: 20_000, fix: 'the {{t19999}} template has no doc form; its name and plain arguments are kept as text' });
  const page = (unit) => unit.repeat(Math.ceil(200_000 / unit.length));
  for (const unit of ['<ref>', '<ref ', '<pre>', '<source>', '<nowiki>', '<references>', '<code>', '<tt>', '[http://a ', "''''''a ", "''''a ", '{{a|']) {
    const { doc } = underBudget(1000, () => fromWikitext(page(unit)));
    assert.equal(validate(doc).ok, true, unit);
  }
  // A template's notice comes in the order the rounds met it: the inner ones first, then by place.
  assert.deepEqual(fromWikitext('{{outer|{{inner}}}} {{later}}').notices.map((x) => x.name), ['inner', 'later', 'outer']);
});

test('refs are read in one pass, their numbers after: many <ref> and one close, and the fn-n numbering, each in under 1 s', () => {
  underBudget(1000, () => fromWikitext(`${'<ref>'.repeat(40_000)}a</ref>`));
  underBudget(1000, () => fromWikitext(`${'<ref name="fn-1">'.repeat(20_000)}a</ref>`));
  const { doc } = fromWikitext('b<ref name="fn-2">two</ref> a<ref name="fn-1">one</ref> x\n<references/>');
  assert.deepEqual(doc.blocks.at(-1), { type: 'footnote', notes: [{ text: 'one' }, { text: 'two' }] });
  assert.match(JSON.stringify(doc.blocks[0]), /b\[2\] a\[1\] x/);
});

test('nothing in the text can stand for a ref read before its number: refs are kept out of the text until numbered', () => {
  // Every private-use character from U+E005 to U+F8FF, then what a held ref once looked like past them.
  let all = '';
  for (let c = 0xe005; c <= 0xf8ff; c++) all += String.fromCharCode(c);
  const page = `${all} 豈${'0'}豈 x<ref>one</ref>\n`;
  const { doc } = fromWikitext(page);
  assert.match(JSON.stringify(doc), /\\uf9000\\uf900|豈0豈/i);
  // A forged mark with an index in range copies no ref: it stays as written, and the one ref is note 1.
  const forged = fromWikitext('a0 b<ref>real</ref>\n').doc;
  assert.deepEqual(forged.blocks.at(-1), { type: 'footnote', notes: [{ text: 'real' }] });
  assert.match(JSON.stringify(forged.blocks[0]), /0|\\ue0050\\ue005/i);
});

test("a <nowiki/> parts the quote runs on each side of it: '''a'''<nowiki/>'''b''' is two strong runs", () => {
  const read = (s) => fromWikitext(s).doc.blocks;
  const strong = (v) => ({ type: 'strong', children: [t(v)] });
  const em = (v) => ({ type: 'em', children: [t(v)] });
  assert.deepEqual(read("'''a'''<nowiki/>'''b'''"), [{ type: 'paragraph', content: [strong('a'), strong('b')] }]);
  assert.deepEqual(read("''a''<nowiki />'''b'''<NOWIKI/>''c''"), [{ type: 'paragraph', content: [em('a'), strong('b'), em('c')] }]);
  assert.deepEqual(read('x<nowiki/>y'), [{ type: 'paragraph', content: [t('xy')] }]);
  assert.deepEqual(read('<nowiki/>* not a list'), [{ type: 'paragraph', content: [t('* not a list')] }]);
});

test('a held piece (<nowiki/>, <nowiki>…</nowiki>, a ref) ends an address, a page name holding one is text, and no hold mark reaches the doc', () => {
  const read = (s) => {
    const { doc } = fromWikitext(s);
    assert.equal(/[-]/.test(JSON.stringify(doc)), false, s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks;
  };
  const para = (...content) => [{ type: 'paragraph', content }];
  const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
  assert.deepEqual(read('http://example.com<nowiki/>s'), para(link('http://example.com', 'http://example.com'), t('s')));
  assert.deepEqual(read('http://example.com<nowiki>x</nowiki>s'), para(link('http://example.com', 'http://example.com'), t('xs')));
  assert.deepEqual(read('[http://example.com<nowiki/>s label]'), para(link('http://example.com', 's label')));
  assert.deepEqual(read('[http://example.com<ref>n</ref>]'), [...para(link('http://example.com', '[1]')), { type: 'footnote', notes: [{ text: 'n' }] }]);
  assert.deepEqual(read('[[Pa<nowiki/>ge]]'), para(t('[[Page]]')));
  assert.deepEqual(read('[[Category:A<nowiki/>b]] and [[File:A<nowiki/>.png|cap]]'), para(t('[[Category:Ab]] and [[File:A.png|cap]]')));
  assert.deepEqual(read('[[A|b [[C<nowiki/>D]] e]]'), para({ type: 'wikilink', target: 'A', children: [t('b [[CD]] e')] }));
  assert.deepEqual(read('[[File:A.png|alt=x<nowiki/>y|thumb|cap]]'), [{ type: 'figure', child: { type: 'image', src: 'A.png', alt: 'xy' }, caption: 'cap' }]);
  assert.deepEqual(read("'''<nowiki/>'''"), para({ type: 'strong', children: [] }));
});

test('[url words] reads its words before it falls back, and a template name or space-led code holding a held piece shows its words', () => {
  const read = (s) => {
    const r = fromWikitext(s);
    assert.equal(/[-]/.test(JSON.stringify(r)), false, s);
    assert.equal(validate(r.doc).ok, true, s);
    return r;
  };
  const para = (...content) => [{ type: 'paragraph', content }];
  assert.deepEqual(read('[ftp://example.com<nowiki/>s]').doc.blocks, para(t('s')));
  assert.deepEqual(read('[http://example.com<nowiki/>]').doc.blocks, para({ type: 'link', href: 'http://example.com', children: [t('http://example.com')] }));
  const template = read('{{A<nowiki/>B}}');
  assert.deepEqual(template.doc.blocks, para(t('AB')));
  assert.deepEqual(template.notices, [{ code: 'wikitext_template_kept', name: 'AB', path: '/blocks/0', line: 1, fix: 'the {{AB}} template has no doc form; its name and plain arguments are kept as text' }]);
  assert.deepEqual(read(' x<ref>n</ref>').doc.blocks, [{ type: 'code', value: 'x[1]' }, { type: 'footnote', notes: [{ text: 'n' }] }]);
});

test('an address reads its entities as MediaWiki does, so a query string toWikitext writes as &amp; comes back as &', () => {
  const para = (...content) => [{ type: 'paragraph', content }];
  const link = (href, words = href) => ({ type: 'link', href, children: [t(words)] });
  const read = (s) => {
    const { doc } = fromWikitext(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks;
  };
  const url = 'https://example.com/?a=1&b=2';
  // A bare address, its words, and the words of [url words] that are an address.
  assert.deepEqual(read('see https://example.com/?a=1&amp;b=2 now'), para(t('see '), link(url), t(' now')));
  assert.deepEqual(read('[https://example.com/?a=1&amp;b=2 q]'), para(link(url, 'q')));
  assert.deepEqual(read('[https://example.com/?a=1&amp;b=2]'), para(link(url)));
  assert.deepEqual(read('[https://example.com/?a=1&b=2 https://example.com/?a=1&amp;b=2]'), para(link(url)));
  assert.deepEqual(read('https://example.com/?a=1&#38;b=2'), para(link(url)));
  // What toWikitext writes reads back with the address it had.
  for (const content of [[t(`see ${url} now`)], [link(url)], [link(url, 'q')]]) {
    const back = read(toWikitext({ blocks: para(...content) }));
    const links = back[0].content.filter((n) => n.type === 'link');
    assert.deepEqual(links, content.filter((n) => n.type === 'link').length ? content : [link(url)], JSON.stringify(content));
  }
});

test("an address keeps the ; of an entity at its end, and what an entity makes that no address holds is written as %XX, as MediaWiki's cleanUrl writes it", () => {
  const para = (...content) => [{ type: 'paragraph', content }];
  const link = (href, words = href) => ({ type: 'link', href, children: [t(words)] });
  const read = (s) => {
    const { doc } = fromWikitext(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks;
  };
  // A ; that ends an entity is the address's; any other ; at its end is the sentence's.
  assert.deepEqual(read('https://example.com/?a=1&amp;'), para(link('https://example.com/?a=1&')));
  assert.deepEqual(read('https://example.com/?a=1&#38;.'), para(link('https://example.com/?a=1&'), t('.')));
  assert.deepEqual(read('https://example.com/?a=1&#x26;; b'), para(link('https://example.com/?a=1&'), t('; b')));
  assert.deepEqual(read('see https://example.com/a; b'), para(t('see '), link('https://example.com/a'), t('; b')));
  // A line break, a space or a quote an entity makes is no raw character in the address, bare or in [ ].
  assert.deepEqual(read('https://example.com/a&#x0a;b'), para(link('https://example.com/a%0Ab')));
  assert.deepEqual(read('https://example.com/a&#32;b'), para(link('https://example.com/a%20b')));
  assert.deepEqual(read('https://example.com/a&quot;b'), para(link('https://example.com/a%22b')));
  assert.deepEqual(read('[https://example.com/a&#10;b q]'), para(link('https://example.com/a%0Ab', 'q')));
  // A bare address goes through safeUrl as [url words] does: one it drops is its words.
  assert.deepEqual(read('ftp://example.com/a'), para(t('ftp://example.com/a')));
});

test('<s> and <u>, which toWikitext writes for strikethrough and underline, read back as those marks, not as words holding their tags', () => {
  const read = (s) => {
    const { doc } = fromWikitext(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks;
  };
  const para = (...content) => [{ type: 'paragraph', content }];
  const s = (...children) => ({ type: 'strikethrough', children });
  const u = (...children) => ({ type: 'underline', children });
  assert.deepEqual(read('a <s>gone</s> and <u>under</u> z'), para(t('a '), s(t('gone')), t(' and '), u(t('under')), t(' z')));
  assert.deepEqual(read("<s>'''b''' <code>c</code></s>"), para(s({ type: 'strong', children: [t('b')] }, t(' '), { type: 'code', value: 'c' })));
  assert.deepEqual(read('[https://example.com/ <u>words</u>]'), para({ type: 'link', href: 'https://example.com/', children: [u(t('words'))] }));
  // What toWikitext writes, the marks nested, comes back as it was.
  const blocks = para(t('a '), s(t('gone')), t(' '), u({ type: 'em', children: [t('both')] }), t(' '), s(u(t('two'))));
  assert.deepEqual(read(toWikitext({ blocks })), blocks);
  // A tag never closed, an empty pair, and words toWikitext escaped stay as they read before.
  assert.deepEqual(read('a <s>never closed'), para(t('a <s>never closed')));
  assert.deepEqual(read('a <s></s>b'), para(t('a b')));
  assert.deepEqual(read('a <u>one\ntwo</u>'), para(t('a '), u(t('one two'))));
  assert.deepEqual(read(toWikitext({ blocks: para(t('<s>x</s> <u>y</u>')) })), para(t('<s>x</s> <u>y</u>')));
  // Many opened and one close, or none, read in one pass.
  for (const unit of ['<s>', '<u>', '<s>a</s>']) underBudget(1000, () => fromWikitext(`${unit.repeat(40_000)}a</s>`));
});

test('<s> and <u> close where they balance, not at the first close: a nested pair marks the whole outer span', () => {
  const read = (s) => {
    const { doc } = fromWikitext(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks;
  };
  const para = (...content) => [{ type: 'paragraph', content }];
  const s = (...children) => ({ type: 'strikethrough', children });
  const u = (...children) => ({ type: 'underline', children });
  assert.deepEqual(read('<s>a<s>b</s>c</s>'), para(s(t('a'), s(t('b')), t('c'))));
  assert.deepEqual(read('<u>a<u>b</u>c</u>'), para(u(t('a'), u(t('b')), t('c'))));
  assert.deepEqual(read('<s>a<u>b<s>c</s>d</u>e</s> z'), para(s(t('a'), u(t('b'), s(t('c')), t('d')), t('e')), t(' z')));
  // An open never closed is words, and so is a close with nothing open.
  assert.deepEqual(read('<s>a<s>b</s>'), para(t('<s>a'), s(t('b'))));
  assert.deepEqual(read('a</u> <u>b</u>'), para(t('a</u> '), u(t('b'))));
  // In code they stay its words, as before <s> and <u> were read.
  assert.deepEqual(read('<code><s>x</s></code>'), para({ type: 'code', value: '<s>x</s>' }));
  assert.deepEqual(read("<tt>''<u>x</u>''</tt>"), para({ type: 'code', value: '<u>x</u>' }));
});

test('<s> and <u> opened without end read in one pass, and nested without end stop at MAX_DEPTH, a valid doc', () => {
  // Every open looks up its close in one table made once per run: no open rescans the run.
  for (const tag of ['<s>', '<u>', '<s><u>']) {
    const { doc } = underBudget(1000, () => fromWikitext(`${tag.repeat(40_000)}a`));
    assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t(`${tag.repeat(40_000)}a`)] }]);
  }
  // Balanced to any depth: marks to MAX_DEPTH (100) levels, the rest words, each run read once a level.
  const depthOf = (n) => (n.children ? 1 + Math.max(0, ...n.children.map(depthOf)) : 0);
  for (const n of [150, 20_000]) {
    const { doc } = underBudget(1000, () => fromWikitext(`${'<s>'.repeat(n)}a${'</s>'.repeat(n)}`));
    assert.equal(validate(doc).ok, true);
    assert.ok(depthOf({ children: doc.blocks[0].content }) <= 101, `${n}`);
  }
});

test("<b> and <i>, which toWikitext writes for bold or italic words with an edge ', read back as those marks, so bold italic words come back whole", () => {
  const read = (s) => {
    const { doc } = fromWikitext(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks;
  };
  const para = (...content) => [{ type: 'paragraph', content }];
  const b = (...children) => ({ type: 'strong', children });
  const i = (...children) => ({ type: 'em', children });
  // toWikitext writes these through <b> or <i>: a mark whose words start or end in another mark's quotes, as bold italic always does.
  const cases = [
    [para(t('a '), b(i(t('both'))), t(' z')), "a <b>''both''</b> z"],
    [para(i(b(t('x'))), t(' '), b(t('y '), i(t('z')))), "<i>'''x'''</i> <b>y ''z''</b>"],
    [para({ type: 'link', href: 'https://example.com/', children: [b(i(t('go')))] }), "[https://example.com/ <b>''go''</b>]"],
    [para(t('a'), { type: 'text', value: 'bold italic', marks: ['bold', 'italic'] }, t('b')), "a<b>''bold italic''</b>b"],
  ];
  for (const [blocks, written] of cases) {
    assert.equal(toWikitext({ blocks }), `${written}\n`);
    const back = blocks[0].content.map((n) => (n.marks ? b(i(t(n.value))) : n));
    assert.deepEqual(read(written), para(...back), written);
  }
  // Nested pairs close where they balance; a tag never closed, a close with nothing open, an empty pair and code stay as before.
  assert.deepEqual(read('<b>a<b>b</b>c</b>'), para(b(t('a'), b(t('b')), t('c'))));
  assert.deepEqual(read('<i>a <b>b</b></i>'), para(i(t('a '), b(t('b')))));
  assert.deepEqual(read('a <b>never closed'), para(t('a <b>never closed')));
  assert.deepEqual(read('a</i> <i>b</i>'), para(t('a</i> '), i(t('b'))));
  assert.deepEqual(read('a <b></b>b'), para(t('a b')));
  assert.deepEqual(read('a<br>b <br/>c'), para(t('a\nb\nc')));
  assert.deepEqual(read('<code><b>x</b></code>'), para({ type: 'code', value: '<b>x</b>' }));
  // Words holding the tags toWikitext escaped stay words.
  assert.deepEqual(read(toWikitext({ blocks: para(t('<b>x</b> <i>y</i>')) })), para(t('<b>x</b> <i>y</i>')));
  // Many opened and one close read in one pass.
  for (const unit of ['<b>', '<i>', '<b>a</b>']) underBudget(1000, () => fromWikitext(`${unit.repeat(40_000)}a</b>`));
});

test('a close inside <code> or <tt> is the code\'s words, so it never ends a <b>, <i>, <s> or <u> opened before the code', () => {
  const read = (s) => {
    const { doc } = fromWikitext(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks;
  };
  const para = (...content) => [{ type: 'paragraph', content }];
  const code = (value) => ({ type: 'code', value });
  const types = { b: 'strong', i: 'em', s: 'strikethrough', u: 'underline' };
  for (const [tag, type] of Object.entries(types)) {
    for (const held of ['code', 'tt']) {
      const src = `<${tag}>left <${held}></${tag}></${held}> right</${tag}>`;
      assert.deepEqual(read(src), para({ type, children: [t('left '), code(`</${tag}>`), t(' right')] }), src);
    }
    // <nowiki> is held before marks are read: its close is words too.
    assert.deepEqual(read(`<${tag}>left <nowiki></${tag}></nowiki> right</${tag}>`), para({ type, children: [t(`left </${tag}> right`)] }));
  }
  // An opener inside code is its words as well; a code tag never closed holds nothing, so a close after it still counts.
  assert.deepEqual(read('<code><b></code>x</b>'), para(code('<b>'), t('x</b>')));
  assert.deepEqual(read('<b>a <code>never</b>'), para({ type: 'strong', children: [t('a <code>never')] }));
  assert.deepEqual(read('<code><tt></code></tt><b>z</b>'), para(code('<tt>'), t('</tt>'), { type: 'strong', children: [t('z')] }));
  // Many code tags opened without end, or one close for all, read in one pass.
  for (const unit of ['<code>', '<tt><code>', '<code></b>']) underBudget(1000, () => fromWikitext(`<b>${unit.repeat(40_000)}a</code></b>`));
});

test('a <code> that quotes or a link read as their words opens no code, so it never hides a <b>, <i>, <s> or <u> after it', () => {
  const read = (s) => {
    const { doc } = fromWikitext(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks;
  };
  const para = (...content) => [{ type: 'paragraph', content }];
  const code = (value) => ({ type: 'code', value });
  const em = (...children) => ({ type: 'em', children });
  const types = { b: 'strong', i: 'em', s: 'strikethrough', u: 'underline' };
  for (const [tag, type] of Object.entries(types)) {
    const marked = { type, children: [t('y')] };
    // The '' run takes <code>x as its words: the <code> holds nothing, and the mark after it reads.
    assert.deepEqual(read(`''<code>x'' and <${tag}>y</${tag}> and <code>z</code>`), para(em(t('<code>x')), t(' and '), marked, t(' and '), code('z')));
    // So does a link's words.
    assert.deepEqual(read(`[https://x.org a <code>] <${tag}>y</${tag}> <code>z</code>`), para({ type: 'link', href: 'https://x.org', children: [t('a <code>')] }, t(' '), marked, t(' '), code('z')));
  }
  // Inside a mark too: the quotes hold the <code>, so the first </b> is the bold's close.
  assert.deepEqual(read("<b>x ''<code>'' </b> y</code> z</b>"), para({ type: 'strong', children: [t('x '), em(t('<code>')), t(' ')] }, t(' y</code> z</b>')));
  // A code whole inside quotes or a link's words still holds its close.
  assert.deepEqual(read("<b>''a <code></b></code>''</b>"), para({ type: 'strong', children: [em(t('a '), code('</b>'))] }));
  assert.deepEqual(read('<b>[https://x.org a <code></b></code>]</b>'), para({ type: 'strong', children: [{ type: 'link', href: 'https://x.org', children: [t('a '), code('</b>')] }] }));
  // Addresses, links, code and quotes running past their run's close read in one pass.
  for (const unit of ['http://', '[https:', '<code>', "'''a "]) underBudget(1000, () => fromWikitext(`<b>'' ${unit.repeat(30_000)}'' x]</code>'''</b>`));
});

test("a quote run's words are read for code as their own string: a [ with no ] before the run's close is a character, and a code after it still holds its close", () => {
  const { doc } = fromWikitext("<b>''[https://x.org <code></b></code>'' ]</b>");
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [{ type: 'strong', children: [
    { type: 'em', children: [t('['), { type: 'link', href: 'https://x.org', children: [t('https://x.org')] }, t(' '), { type: 'code', value: '</b>' }] },
    t(' ]'),
  ] }] }]);
  // Many quote runs each holding a [ whose only ] is past them all read in one pass.
  underBudget(300, () => fromWikitext(`<b>${"''[https:x'' ".repeat(40_000)}]</b>`));
});

test("a [[ ]]'s words are read for code as wiki() reads them, so a close in a <code> in a wikilink's words or a file's caption never ends a mark", () => {
  const read = (s) => {
    const { doc } = fromWikitext(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks;
  };
  const para = (...content) => [{ type: 'paragraph', content }];
  const code = (value) => ({ type: 'code', value });
  const wikilink = (target, ...children) => ({ type: 'wikilink', target, children });
  assert.deepEqual(read('<b>[[Page|<code></b></code>]]</b>'), para({ type: 'strong', children: [wikilink('Page', code('</b>'))] }));
  assert.deepEqual(read('<i>[[Page|a <tt></i></tt>]]s</i>'), para({ type: 'em', children: [wikilink('Page', t('a '), code('</i>'), t('s'))] }));
  assert.deepEqual(read('<s>[[Page|<code></s></code>]]</s>'), para({ type: 'strikethrough', children: [wikilink('Page', code('</s>'))] }));
  assert.deepEqual(read('<u>[[<code></u></code>]]</u>'), para({ type: 'underline', children: [wikilink('<code></u></code>', code('</u>'))] }));
  // A file in a mark is its caption's words, the code's among them.
  assert.deepEqual(read('<b>[[File:x.png|thumb|<code></b></code>]]</b>'), para({ type: 'strong', children: [t('</b>')] }));
  assert.deepEqual(read('<b>[[File:x.png|thumb|left|cap <code></b></code>|200px]]</b>'), para({ type: 'strong', children: [t('cap </b>')] }));
  assert.deepEqual(read("<b>''[[P|<code></b></code>]]''</b>"), para({ type: 'strong', children: [{ type: 'em', children: [wikilink('P', code('</b>'))] }] }));
  // A <code> a wikilink's words swallow holds nothing past them.
  assert.deepEqual(read('<b>[[P|<code>]] y</b> <code>z</code>'), para({ type: 'strong', children: [wikilink('P', t('<code>')), t(' y')] }, t(' '), code('z')));
  for (const unit of ['[[P|a <code>]] ', '[[File:x.png|thumb|<tt>|b]] ']) underBudget(1000, () => fromWikitext(`<b>${unit.repeat(20_000)}</code></b>`));
});

test("a link in a link's words, and a [[ ]] with no page, are words as inline and wiki() read them, so no <code> in them hides a mark's close", () => {
  const read = (s) => {
    const { doc } = fromWikitext(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks;
  };
  const para = (...content) => [{ type: 'paragraph', content }];
  const strong = (...children) => ({ type: 'strong', children });
  // In a wikilink's words a [url words] link is its words: its <code> opens nothing, so the first </b> is the bold's.
  assert.deepEqual(read('<b>[[Page|x [https://b.org <code></b></code>] y</b>]]'), para(
    strong(t('[[Page|x ['), { type: 'link', href: 'https://b.org', children: [t('https://b.org')] }, t(' <code>')),
    t('</code>] y</b>]]'),
  ));
  assert.deepEqual(read('<b>[[Page|x [[Q|<code></b></code>]] y</b>]]'), para(strong(t('[[Page|x [[Q|<code>')), t('</code>]] y</b>]]')));
  // A [[ ]] with no page is written as words: nothing in it is read.
  assert.deepEqual(read('<b>[[|<code></b></code>]]</b>'), para(strong(t('[[|<code>')), t('</code>]]</b>')));
  assert.deepEqual(read('<b>[[:|<code></b></code>]]</b>'), para(strong(t('[[:|<code>')), t('</code>]]</b>')));
  // A link's own words still read their code.
  assert.deepEqual(read('<b>[https://a.org <code></b></code>]</b>'), para(strong({ type: 'link', href: 'https://a.org', children: [{ type: 'code', value: '</b>' }] })));
});

test('a file option of upright and many spaces with no number after them is read in linear time, and upright = 1.5 is still an option', () => {
  underBudget(100, () => fromWikitext(`[[File:x.png|upright${' '.repeat(50_000)}x|cap]]`));
  for (const opt of ['upright', 'upright=1.5', 'upright = 1.5', 'upright 2']) assert.deepEqual(fromWikitext(`[[File:x.png|${opt}|cap]]`).doc.blocks, [{ type: 'image', src: 'x.png', alt: 'cap' }], opt);
});
