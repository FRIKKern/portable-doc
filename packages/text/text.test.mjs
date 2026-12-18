import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BLOCK_TYPES, FENCE_TYPES, fromMarkdown, toMarkdown, toPlainText } from './index.js';
import { readBlockSchema } from '../validate/spec-schema.js';
import { MIN_BLOCK_GOLDENS } from '../../scripts/lib/pack.mjs';
import { movedOut } from '../../scripts/lib/app-pack-types.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const jsonIn = (dir) => fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.json')).sort().map((f) => `${dir}/${f}`);
const spec = readBlockSchema();
const asDoc = (input) => (Array.isArray(input) || Array.isArray(input?.blocks) ? input : [input]);

test('every block type and alias in the spec has its own text handler', () => {
  const specTypes = [...Object.keys(spec.definitions.blocks), ...Object.keys(spec.definitions.aliases)].sort();
  assert.deepEqual(specTypes.filter((t) => !BLOCK_TYPES.includes(t)), [], 'spec types with no handler');
  // A handler for a type Barkpark moved to an app pack (scripts/lib/app-pack-types.mjs) stays while docs may hold it.
  assert.deepEqual(BLOCK_TYPES.filter((t) => !specTypes.includes(t) && !movedOut(t, spec)), [], 'handlers for types the spec does not name');
  // An alias renders exactly as its type with the fields the spelling forces.
  for (const [alias, def] of Object.entries(spec.definitions.aliases)) {
    const target = def['x-alias-of'];
    const { input } = read(`goldens/blocks/${target}.golden.json`);
    const canonical = { ...input, ...def['x-set'] };
    for (const render of [toMarkdown, toPlainText]) {
      assert.equal(render([{ ...input, type: alias }]), render([canonical]), `${alias} renders as ${target}`);
    }
  }
});

// goldens/limits holds the limit goldens (*.golden.json) and value-too-deep.json, the validator's
// value-depth cases: each case whose expect is empty is a valid doc, so it is rendered here too.
const VALUE_DEPTH = 'goldens/limits/value-too-deep.json';
const docs = [
  ...[
    ...jsonIn('goldens/blocks'),
    ...jsonIn('goldens/limits').filter((f) => f.endsWith('.golden.json')),
    ...jsonIn('fixtures/valid'),
    'goldens/nested-list-carriers.json',
  ].map((file) => {
    const json = read(file);
    return { file, doc: asDoc('input' in json ? json.input : json) };
  }),
  ...read(VALUE_DEPTH)
    .cases.filter((c) => c.expect.length === 0)
    .map((c) => ({ file: `${VALUE_DEPTH}: ${c.name}`, doc: asDoc(c.doc) })),
];

test('every golden and valid doc renders to clean, non-empty, deterministic text', () => {
  // Every block golden, at least MIN_BLOCK_GOLDENS of them, and at least 60 other docs (140 with 80 goldens
  // before Barkpark's split).
  const goldens = jsonIn('goldens/blocks').length;
  assert.ok(goldens >= MIN_BLOCK_GOLDENS, `only ${goldens} block goldens`);
  assert.ok(docs.length >= goldens + 60, `only ${docs.length} docs`);
  for (const { file, doc } of docs) {
    for (const render of [toMarkdown, toPlainText]) {
      const out = render(doc);
      assert.equal(render(doc), out, `${file}: ${render.name} is not deterministic`);
      if ((Array.isArray(doc) ? doc : doc.blocks).length === 0) {
        assert.equal(out, '', `${file}: a doc with no blocks renders to ''`);
        continue;
      }
      assert.ok(out.trim() !== '', `${file}: ${render.name} is empty`);
      assert.ok(out.endsWith('\n') && !out.endsWith('\n\n'), `${file}: ${render.name} must end with one newline`);
      for (const bad of ['[object Object]', 'undefined', 'NaN', '{"']) {
        assert.ok(!out.includes(bad), `${file}: ${render.name} contains ${bad}:\n${out}`);
      }
    }
  }
});

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });

test('lineage shows a unit only with a value, including zero', () => {
  const blocks = [{ type: 'lineage', nodes: [{ title: 'Planned', unit: ' kg ' }, { title: 'Measured', value: 0, unit: ' kg ' }] }];
  assert.equal(toPlainText(blocks), '1. Planned\n2. Measured — 0 kg\n');
  assert.equal(toMarkdown(blocks), '1. **Planned**\n2. **Measured** — 0 kg\n');
});

test('literal angle-bracketed email addresses do not become Markdown links', () => {
  const value = 'Compare <3@x.example> and <.x@y.example> when 1 < 2.';
  const blocks = [{ type: 'paragraph', content: [text(value)] }];
  assert.deepEqual(fromMarkdown(toMarkdown(blocks)), blocks);
});

test('headings, marks and links come out as Markdown and as plain text', () => {
  const doc = {
    blocks: [
      { type: 'heading', level: 2, text: 'The render path' },
      {
        type: 'paragraph',
        content: [
          text('Read '),
          text('this', [{ type: 'bold' }]),
          text(', '),
          text('that', [{ type: 'italic' }, { type: 'strike' }]),
          text(' and '),
          text('run()', [{ type: 'code' }]),
          text(' in '),
          { type: 'link', href: 'https://example.com/docs', children: [text('the docs')] },
          text('.'),
        ],
      },
    ],
  };
  assert.equal(toMarkdown(doc), '## The render path\n\nRead **this**, *~~that~~* and `run()` in [the docs](https://example.com/docs).\n');
  assert.equal(toPlainText(doc), 'The render path\n\nRead this, that and run() in the docs (https://example.com/docs).\n');
});

test('nested lists keep their numbering and indentation', () => {
  const doc = [
    {
      type: 'list',
      ordered: true,
      start: 3,
      items: [
        { text: 'Plan', children: [{ type: 'list', items: ['Draft', { content: [text('Review', [{ type: 'bold' }])] }] }] },
        'Ship',
      ],
    },
    { type: 'list', task: true, items: [{ text: 'Done', checked: true }, { text: 'Next' }] },
  ];
  assert.equal(toMarkdown(doc), '3. Plan\n   - Draft\n   - **Review**\n4. Ship\n\n- [x] Done\n- [ ] Next\n');
  assert.equal(toPlainText(doc), '3. Plan\n   - Draft\n   - Review\n4. Ship\n\n- [x] Done\n- [ ] Next\n');
});

for (const start of [-3, 12345678901, 0, 999999999]) {
  for (const preset of ['commonmark', 'default']) {
    test(`ordered list starting at ${start} keeps both items under markdown-it (${preset})`, async () => {
      const { default: MarkdownIt } = await import('markdown-it');
      const doc = [{ type: 'list', ordered: true, start, items: ['Plan', 'Ship'] }];
      const md = toMarkdown(doc);
      const open = start === 0 || start === 999999999 ? `<ol start="${start}">` : '<ol>';
      assert.equal(new MarkdownIt(preset).render(md), `${open}\n<li>Plan</li>\n<li>Ship</li>\n</ol>\n`, md);
      assert.equal(toPlainText(doc), `${start}. Plan\n${start + 1}. Ship\n`);
    });
  }
}

test('a table becomes a GFM table, with a pipe in a cell escaped', () => {
  const doc = [{ type: 'table', head: [[text('Key')], [text('Value')]], rows: [[[text('a|b')], [text('1')]], [[text('long key')], [text('22')]]] }];
  assert.equal(toMarkdown(doc), '| Key | Value |\n| --- | --- |\n| a\\|b | 1 |\n| long key | 22 |\n');
  assert.equal(toPlainText(doc), 'Key       Value\n--------  -----\na|b       1\nlong key  22\n');
});

test('a hard break in a table cell is <br> in Markdown and reads back as the break; plain text keeps a space', () => {
  const doc = [{ type: 'table', rows: [[[text('a\nb')]]] }];
  const md = toMarkdown(doc);
  assert.equal(md, '| |\n| --- |\n| a<br>b |\n');
  assert.equal(toPlainText(doc), 'a b\n');
  const cell = fromMarkdown(md).find((b) => b.type === 'table').rows[0][0];
  assert.equal(cell.map((n) => n.value ?? n.text).join(''), 'a\nb');
});

test('a plain-text table measures a cell by graphemes, so a combining accent is one column', () => {
  const doc = [{ type: 'table', rows: [[[text('e\u0301')], [text('1')]], [[text('x')], [text('2')]]] }];
  assert.equal(toPlainText(doc), 'e\u0301  1\nx  2\n');
});

test('a plain-text table counts a wide CJK character or emoji as two columns', () => {
  const doc = [{ type: 'table', rows: [[[text('漢字')], [text('1')]], [[text('ab')], [text('2')]], [[text('🙂')], [text('3')]]] }];
  assert.equal(toPlainText(doc), '漢字  1\nab    2\n🙂    3\n');
});

test('a table skips 1x1 spans, so a later span still blanks the cell it covers', () => {
  const ones = [0, 1].flatMap((row) => [0, 1].map((col) => ({ row, col, colspan: 1, rowspan: 1 })));
  const doc = [{ type: 'table', rows: [[[text('a')], [text('b')]], [[text('c')], [text('d')]]], spans: [...ones, { row: 0, col: 0, colspan: 2 }] }];
  assert.equal(toPlainText(doc), 'a\nc  d\n');
});

test('a code block is fenced with its language, longer than any fence inside it', () => {
  const doc = [{ type: 'code', lang: 'md', value: 'Use ```js fences```\n  indented' }];
  assert.equal(toMarkdown(doc), '````md\nUse ```js fences```\n  indented\n````\n');
  assert.equal(toPlainText(doc), 'Use ```js fences```\n  indented\n');
});

test('Markdown-special characters in prose are escaped; plain text keeps them', () => {
  const doc = [{ type: 'paragraph', text: '# not a heading\n*stars* and _under_ [brackets]\n1. not a list' }];
  assert.equal(toMarkdown(doc), '\\# not a heading\\\n\\*stars\\* and \\_under\\_ \\[brackets\\]\\\n1\\. not a list\n');
  assert.equal(toPlainText(doc), '# not a heading\n*stars* and _under_ [brackets]\n1. not a list\n');
});

test('inline code holding a line break of any kind stays one code span', () => {
  for (const value of ['a\r\nb', 'a\rb', 'a\nb']) {
    assert.equal(toMarkdown([{ type: 'paragraph', content: [{ type: 'code', value }] }]), '`a b`\n', JSON.stringify(value));
  }
});

test('a // a reader could link as a protocol-relative address is escaped; a // between words or in http:// is not', () => {
  // A reader that links bare URLs links //host after anything but a letter, a digit, _, : or /.
  const para = (value) => [{ type: 'paragraph', content: [{ type: 'text', value }] }];
  assert.equal(toMarkdown(para('see //evil.example/x')), 'see /\\/evil.example/x\n');
  assert.equal(toMarkdown(para('//a.example, (//b.example) and x.//c.example')), '/\\/a.example, (/\\/b.example) and x./\\/c.example\n');
  for (const text of ['a // b', 'http://example.com/a', 'abc//def.example', 'a ///x.example', 'see //']) assert.equal(toMarkdown(para(text)), `${text}\n`, text);
  // Import gives the same text back (it links a bare http:// URL, so that one is left out here).
  for (const text of ['see //evil.example/x', '(//b.example)', '//a.example', 'a // b']) assert.deepEqual(fromMarkdown(toMarkdown(para(text))), para(text), text);
});

test('a link with a disallowed scheme renders as its text only', () => {
  const doc = [{ type: 'paragraph', content: [text('click', [{ type: 'link', href: 'javascript:alert(1)' }]), text(' or '), { type: 'link', href: ' data:text/html,x', children: [text('here')] }] }];
  assert.equal(toMarkdown(doc), 'click or here\n');
  assert.equal(toPlainText(doc), 'click or here\n');
  assert.equal(toMarkdown([{ type: 'image', src: 'javascript:x', alt: 'Cover' }]), 'Cover\n');
});

test('a leaf with two link marks links the first, as the HTML anchor does; a refused first links nothing', () => {
  const a = { type: 'link', href: 'https://a.example' };
  const b = { type: 'link', href: 'https://b.example' };
  assert.equal(toMarkdown([{ type: 'paragraph', content: [text('x', [a, b])] }]), '[x](https://a.example)\n');
  assert.equal(toMarkdown([{ type: 'paragraph', content: [text('x', [{ type: 'link', href: 'javascript:x' }, b])] }]), 'x\n');
});

test('plain text writes an image address once when the alt is that address', () => {
  const src = 'https://e.example/a.png';
  assert.equal(toPlainText([{ type: 'image', src, alt: src }]), `Image: ${src}\n`);
  assert.equal(toPlainText([{ type: 'image', src, alt: 'Cover' }]), `Image: Cover (${src})\n`);
});

test('an entity in a link or image URL stays literal, so /&#47;host never becomes //host', () => {
  const doc = [{ type: 'paragraph', content: [text('x', [{ type: 'link', href: '/&#47;evil.example/p?a=1&b=2' }])] }];
  assert.equal(toMarkdown(doc), '[x](/\\&#47;evil.example/p?a=1\\&b=2)\n');
  assert.equal(toMarkdown([{ type: 'image', src: '/&sol;evil.example/a.png', alt: 'a' }]), '![a](/\\&sol;evil.example/a.png)\n');
});

test('a link right after "!" stays a link, not an image', () => {
  const href = 'https://e.com';
  for (const doc of [
    [{ type: 'paragraph', content: [text('Wow!'), { type: 'link', href, children: [text('here')] }] }],
    [{ type: 'paragraph', content: [text('Wow!'), text('here', [{ type: 'link', href }])] }],
  ]) {
    const md = toMarkdown(doc);
    assert.equal(md, 'Wow\\![here](https://e.com)\n');
    const back = JSON.stringify(fromMarkdown(md));
    assert.ok(back.includes('"link"') && back.includes('"here"') && !back.includes('"image"'), back);
  }
});

test('non-ASCII whitespace in a link URL is percent-encoded as UTF-8 bytes', () => {
  const doc = [{ type: 'paragraph', content: [text('x', [{ type: 'link', href: 'https://e.com/a\u3000b\u2028c\u00a0d e' }])] }];
  assert.equal(toMarkdown(doc), '[x](https://e.com/a%E3%80%80b%E2%80%A8c%C2%A0d%20e)\n');
});

test('a link with no label shows its URL escaped like any text', () => {
  const doc = [{ type: 'action', label: '', href: 'https://a.example/[x](javascript:alert(1))<img>' }];
  assert.equal(toMarkdown(doc), '[https://a.example/\\[x\\](javascript:alert(1))\\<img>](https://a.example/[x]%28javascript:alert%281%29%29%3Cimg%3E)\n');
});

test('equation TeX sits in a math fence or code span, never as raw HTML or markup', () => {
  assert.equal(toMarkdown([{ type: 'equation', tex: '<script>x</script>\n\n# H', display: true }]), '```math\n<script>x</script>\n\n# H\n```\n');
  assert.equal(toMarkdown([{ type: 'equation', tex: 'a<img src=x>' }]), '$`a<img src=x>`$\n');
  assert.equal(toPlainText([{ type: 'equation', tex: 'E = mc^2' }]), 'E = mc²\n');
});

test('a heading that is only # keeps its text, and prose cannot become a table', () => {
  assert.equal(toMarkdown([{ type: 'heading', level: 2, text: '#' }]), '## \\#\n');
  assert.equal(toMarkdown([{ type: 'paragraph', text: 'a | b\n--- | ---' }]), 'a | b\\\n\\--- | ---\n');
  assert.equal(toMarkdown([{ type: 'paragraph', text: 'a | b\n|:--|' }]), 'a | b\\\n\\|:--|\n');
});

test('embeds that cycle or double stay small; huge inputs still render; a code language is one token', () => {
  const self = { me: [{ type: 'paragraph', text: 'x' }, { type: 'embed', target: 'me' }] };
  assert.equal(toMarkdown([{ type: 'embed', target: 'me' }], { embeds: self }), 'x\n\n↪ me\n');
  const embeds = { t30: [{ type: 'paragraph', text: 'leaf' }] };
  for (let k = 0; k < 30; k++) embeds[`t${k}`] = [{ type: 'embed', target: `t${k + 1}` }, { type: 'embed', target: `t${k + 1}` }];
  assert.ok(toMarkdown([{ type: 'embed', target: 't0' }], { embeds }).length < 5000);
  assert.notEqual(toMarkdown([{ type: 'code', value: '`a '.repeat(200000) }]), '');
  assert.equal(toMarkdown([{ type: 'code', lang: 'js onerror=x', value: 'x' }]), '```js\nx\n```\n');
});

test('notes, cards and pipelines skip an item with nothing to show', () => {
  assert.equal(toPlainText([{ type: 'notes', items: [{}, { label: 'A' }] }]), '- A:\n');
  assert.equal(toPlainText([{ type: 'cards', items: [{}, { title: 'B' }, 'x'] }]), '- B\n');
  assert.equal(toPlainText([{ type: 'pipeline', nodes: [{}, { title: 'C' }] }]), '1. C\n');
});

test('an embed shows the document it names when one is given, else its target', () => {
  const doc = [{ type: 'embed', target: 'Field notes' }];
  assert.equal(toMarkdown(doc), '↪ Field notes\n');
  assert.equal(toMarkdown(doc, { embeds: { 'Field notes': [{ type: 'heading', level: 3, text: 'Notes' }] } }), '### Notes\n');
});

test('a tool diff with a blank file path leaves the name out, not an empty code span', () => {
  const doc = [{ type: 'chat-tool-diff', input: { file_path: '', content: 'a' } }];
  assert.ok(toMarkdown(doc).startsWith('Write (+1 −0)'));
  assert.ok(toPlainText(doc).startsWith('Write (+1 −0)'));
});

test('a tool diff whose rows come from content says Write, even with an empty edits list or a stray old_string', () => {
  assert.ok(toPlainText([{ type: 'chat-tool-diff', input: { file_path: 'a', content: 'x\ny', edits: [] } }]).startsWith('Write a (+2 −0)'));
  assert.ok(toPlainText([{ type: 'chat-tool-diff', input: { file_path: 'a', content: 'x', old_string: null } }]).startsWith('Write a (+1 −0)'));
  assert.ok(toPlainText([{ type: 'chat-tool-diff', input: { file_path: 'a', old_string: 'x', new_string: 'y' } }]).startsWith('Edit a (+1 −1)'));
});

test('an in-progress todo keeps the renderer\'s active_form line under its item', () => {
  const doc = [{ type: 'chat-todo', todos: [{ content: 'Run tests', status: 'in_progress', active_form: 'Running tests' }, { content: 'Ship', active_form: 'Shipping' }] }];
  assert.ok(toPlainText(doc).includes('→ Running tests'));
  assert.ok(toMarkdown(doc).includes('→ Running tests'));
  assert.ok(!toPlainText(doc).includes('Shipping'));
});

test('a chat-question skips a question with nothing to show instead of a bare bullet', () => {
  const lines = toPlainText([{ type: 'chat-question', questions: [null, { question: 'Q' }] }]).split('\n');
  assert.ok(lines.includes('- Q'));
  assert.ok(!lines.some((l) => /^\s*-\s*$/.test(l)));
  assert.ok(toPlainText([{ type: 'chat-question', questions: [null, {}] }]).includes('no question'));
});

test('task-detail leaves out a priority with no digits, as the renderer does', () => {
  const lines = toPlainText([{ type: 'task-detail', title: 'T', priority: 'high', status: 'done' }]).split('\n');
  assert.ok(lines.includes('done'));
  assert.ok(!lines.join('\n').includes('P?'));
  assert.ok(toPlainText([{ type: 'task-detail', title: 'T', priority: 'p2', status: 'done' }]).includes('done · P2'));
});

test('task-detail counts a dependency only when it is a finite whole number', () => {
  const out = toPlainText([{ type: 'task-detail', title: 'T', blocks: Infinity }]);
  assert.ok(!out.includes('Dependencies'), out);
  assert.ok(!out.includes('Infinity'), out);
  assert.ok(!toPlainText([{ type: 'task-detail', title: 'T', blocks: 1.5, blocked_by: 2.5 }]).includes('Dependencies'));
  assert.ok(toPlainText([{ type: 'task-detail', title: 'T', blocks: 2, blocked_by: 1 }]).includes('Dependencies: blocks 2 tasks · blocked by 1'));
});

test('roadmap escapes an unknown status and a scale label in Markdown, as it does the title', () => {
  const md = toMarkdown([{ type: 'roadmap', scale: ['[a](b)'], snapshot: [{ title: 'T', left: 0, status: '*x*' }] }]);
  assert.ok(md.includes('- T — \\*x\\* — \\[a\\](b)'), md);
});

test('roadmap places a row by its start and end dates inside the block span, as the renderer does', () => {
  const row = { title: 'Build', start: '2026-01-10', end: '2026-02-01', status: 'done' };
  const block = { type: 'roadmap', start: '2026-01-01', end: '2026-03-01', snapshot: [row] };
  const plain = toPlainText([block]);
  assert.ok(!plain.includes('No schedule to place these items on.'), plain);
  assert.ok(plain.includes('2026-01-10–2026-02-01'), plain);
  const scaled = toPlainText([{ ...block, scale: ['Jan', 'Feb'] }]);
  assert.ok(scaled.includes('Build') && scaled.includes('Jan–Feb'), scaled);
  // With no span the dates place nothing.
  assert.ok(toPlainText([{ ...block, start: undefined }]).includes('No schedule to place these items on.'));
});

test('unknown block types never throw and show only their text', () => {
  const doc = [{ type: 'mystery', text: 'Kept text' }, { type: 'mystery', data: { a: 1 } }, null, 42];
  assert.equal(toMarkdown(doc), 'Kept text\n');
  assert.equal(toPlainText({ blocks: [] }), '');
  assert.equal(toPlainText('nonsense'), '');
});

test('FENCE_TYPES is the frozen, sorted list the README names under Round trip', () => {
  assert.ok(Object.isFrozen(FENCE_TYPES));
  const readme = fs.readFileSync(path.join(here, 'README.md'), 'utf8');
  const line = readme.split('\n').find((l) => l.startsWith('- in their own Markdown or a portabledoc fence:'));
  assert.ok(line, 'README round-trip-types list');
  assert.deepEqual(FENCE_TYPES, [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]));
  assert.equal(FENCE_TYPES.length, 14);
});

test('plain text drops a mailto or tel address equal to an action label, as inline links do', () => {
  assert.equal(toPlainText([{ type: 'action', label: 'a@b.c', href: 'mailto:a@b.c' }]), 'a@b.c\n');
  assert.equal(toPlainText([{ type: 'action', label: '+4712345678', href: 'tel:+4712345678' }]), '+4712345678\n');
  assert.equal(toPlainText([{ type: 'action', label: 'Mail', href: 'mailto:a@b.c' }]), 'Mail (mailto:a@b.c)\n');
});

test('a toc reads a fractional or hex heading level as level 1, as React does', () => {
  const doc = (levels) => [{ type: 'toc', numbered: true, items: levels.map((level, i) => ({ text: `H${i}`, level })) }];
  const want = doc([1, 1, 2, 1]);
  const got = doc([1, 1.5, '2', '0x2']);
  assert.equal(toPlainText(got), toPlainText(want));
  assert.equal(toMarkdown(got), toMarkdown(want));
  assert.ok(toPlainText(got).includes('2.1. H2'));
});

test('a heading reads a hex, boolean, array or padded level as level 2', () => {
  for (const level of ['0x3', true, [3], ' 3 ', '3.0']) {
    assert.equal(toMarkdown([{ type: 'heading', level, text: 'T' }]), '## T\n', String(level));
  }
  assert.equal(toMarkdown([{ type: 'heading', level: '3', text: 'T' }]), '### T\n');
  assert.equal(toMarkdown([{ type: 'heading', level: 4, text: 'T' }]), '#### T\n');
});

test('a chart names an unlabelled series by its place among the series with points, as React does', () => {
  const out = toPlainText([{ type: 'chart', series: [{ points: [] }, { points: [1] }] }]);
  assert.ok(out.includes('series 1'), out);
  assert.ok(!out.includes('series 2'), out);
});

test('a chart skips a point React cannot draw (beyond 1e100), leaving one row', () => {
  const out = toPlainText([{ type: 'chart', series: [{ label: 'S', points: [1e200, 5] }] }]);
  assert.ok(!out.includes('e+200'), out);
  assert.ok(out.includes('5'), out);
  assert.ok(!/\b2\b/.test(out.split('\n').slice(1).join('\n')), out);
});

test('stat dots count shows only when React draws them: whole numbers, of 1 to 50', () => {
  const text = (dots) => toPlainText([{ type: 'stat', value: '7', label: 'runs', dots }]);
  for (const dots of [{ of: '0x5', on: 1 }, { of: 60, on: 1 }, { of: 5, on: '' }, { of: 0, on: 0 }, { of: 2.5, on: 1 }]) {
    assert.ok(!text(dots).includes(' of '), JSON.stringify(dots));
  }
  assert.ok(text({ of: ' 50 ', on: '+3' }).includes('(3 of 50)'));
  assert.ok(text({ of: 5, on: 9 }).includes('(5 of 5)'));
});

test('a field-number shows every digit of its value, as React does', () => {
  assert.equal(toPlainText([{ type: 'field-number', label: 'Pi', value: 3.14159265 }]), 'Pi: 3.14159265\n');
  assert.ok(toPlainText([{ type: 'field-number', label: 'Total', value: '1234.5678', unit: 'kg' }]).includes('1234.5678 kg'));
});

test('a table cell shows every digit of a number, as React does', () => {
  const out = toPlainText([{ type: 'table', rows: [[3.14159265]] }]);
  assert.ok(out.includes('3.14159265'), out);
});

test('a sheet cell and head show every digit of a number, as React does', () => {
  const out = toPlainText([{ type: 'sheet', snapshot: { head: [2.71828182], rows: [[3.14159265]] } }]);
  assert.ok(out.includes('3.14159265'), out);
  assert.ok(out.includes('2.71828182'), out);
});

test("a sheet's 1x1 merges use none of the budget, so a later real merge still covers its cells", () => {
  const merges = [[0, 0, 1, 1], [0, 1, 1, 1], [1, 0, 1, 1], [1, 1, 1, 1], [0, 0, 1, 2]];
  const out = toPlainText([{ type: 'sheet', snapshot: { rows: [['alpha', 'beta'], ['gamma', 'delta']], merges } }]);
  assert.ok(!out.includes('beta'), out);
  assert.ok(out.includes('alpha') && out.includes('delta'), out);
});

test('a fractional stat of a million or more keeps its whole digits', () => {
  const out = toPlainText([{ type: 'stat', value: 1234567.5, label: 'total' }]);
  assert.ok(out.includes('1234568') || out.includes('1234567.5'), out);
  assert.ok(!out.includes('1234570'), out);
});

test('a diagram or figure caption with a blank line stays one emphasised line in Markdown', () => {
  assert.ok(toMarkdown([{ type: 'diagram', source: 'graph TD', caption: 'a\n\nb' }]).trimEnd().endsWith('\n\n*a b*'));
  assert.ok(toMarkdown([{ type: 'figure', caption: 'a\n\nb' }]).includes('*a b*'));
});

test('a video whose address is refused writes nothing, as the renderer shows none', () => {
  for (const src of ['javascript:x', '//evil.example/a.mp4']) {
    assert.equal(toMarkdown([{ type: 'video', src }]), '');
    assert.equal(toPlainText([{ type: 'video', src }]), '');
  }
});

test('an asciicast with no caption and a refused address writes nothing; a caption is still written', () => {
  for (const src of [undefined, '', 'javascript:x', '//evil.example/a.cast']) {
    assert.equal(toMarkdown([{ type: 'asciicast', src }]), '');
    assert.equal(toPlainText([{ type: 'asciicast', src }]), '');
  }
  assert.equal(toPlainText([{ type: 'asciicast', src: 'javascript:x', caption: 'Demo' }]), 'Terminal recording: Demo\n');
});

test('a diff names its file and +N −M tally in plain text, not counting header lines, as the renderer does; Markdown writes a ```diff fence', () => {
  const block = { type: 'diff', file: 'a.js', diff: 'diff --git a/a.js b/a.js\nindex 1..2\n--- a\n+++ b\n-x\n+y\n+z' };
  assert.ok(toPlainText([block]).startsWith('a.js · +2 −1\n'), toPlainText([block]));
  assert.ok(toMarkdown([{ ...block, lang: 'js' }]).startsWith('```diff title="a.js"\ndiff --git'), toMarkdown([{ ...block, lang: 'js' }]));
});

test('a delta cell writes every digit after its glyph, as the renderer does', () => {
  const out = toPlainText([{ type: 'table', cols: [{ type: 'delta' }], rows: [[0.12345678]] }]);
  assert.ok(out.includes('▲ 0.12345678'), out);
});

// A closing ** after punctuation, right before a letter, is not right-flanking: CommonMark and
// markdown-it leave it literal. The letter after it is written as a character reference.
test('a strong span ending in punctuation directly before a letter is <strong> under commonmark and markdown-it', async () => {
  const { default: MarkdownIt } = await import('markdown-it');
  const cases = [
    [[text('Note:', [{ type: 'strong' }]), text('next')], '<strong>Note:</strong>next'],
    [[text('Wait!', [{ type: 'strong' }]), text('ålen')], '<strong>Wait!</strong>ålen'],
    [[text('see (a)', [{ type: 'italic' }]), text('b')], '<em>see (a)</em>b'],
  ];
  for (const [children, html] of cases) {
    const doc = [{ type: 'paragraph', content: children }];
    const md = toMarkdown(doc);
    for (const parser of [new MarkdownIt('commonmark'), new MarkdownIt()]) {
      assert.equal(parser.render(md), `<p>${html}</p>\n`, md);
    }
    assert.equal(toMarkdown(fromMarkdown(md)), md, `${md} round-trips`);
  }
  assert.equal(toPlainText([{ type: 'paragraph', content: cases[0][0] }]), 'Note:next\n');
});
