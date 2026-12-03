import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toMarkdown } from './index.js';

const MYST = { flavor: 'myst' };
const text = (value) => [{ type: 'text', value }];
const linked = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const para = (...content) => ({ type: 'paragraph', content });

test('flavor myst writes callouts, code captions, figures, equations, (id)= targets and {ref} and {doc} roles', () => {
  const md = toMarkdown(
    [
      { type: 'heading', level: 2, id: 'setup', content: text('Set up') },
      para({ type: 'text', value: 'See ' }, linked('the setup', '#setup'), { type: 'text', value: ' and ' }, linked('the guide', './guide.json'), { type: 'text', value: '.' }),
      { type: 'callout', tone: 'warning', title: 'Careful', content: text('Back up first.'), slots: { body: [para({ type: 'text', value: 'Then run it.' })] } },
      { type: 'callout', tone: 'success', content: text('It works.') },
      { type: 'code', lang: 'js', filename: 'app.js', value: 'run();\n' },
      { type: 'figure', caption: 'The map', child: { type: 'image', src: './map.png', alt: 'A map', width: 640 } },
      { type: 'equation', display: true, tex: 'e = mc^2' },
      { type: 'equation', tex: 'x^2' },
    ],
    MYST,
  );
  assert.equal(
    md,
    [
      '(setup)=\n## Set up',
      'See {ref}`the setup <setup>` and {doc}`the guide <guide>`.',
      '```{admonition} Careful\n:class: warning\n\nBack up first.\n\nThen run it.\n```',
      '```{tip}\nIt works.\n```',
      '```{code-block} js\n:caption: app.js\n\nrun();\n```',
      '```{figure} ./map.png\n:alt: A map\n:width: 640px\n\nThe map\n```',
      '```{math}\ne = mc^2\n```',
      '{math}`x^2`',
    ].join('\n\n') + '\n',
  );
});

test('a directive whose content holds ``` takes a longer fence, and a title holding a backtick takes ~~~', () => {
  const md = toMarkdown(
    [
      { type: 'callout', tone: 'info', content: text('Fenced:'), slots: { body: [{ type: 'code', lang: 'md', value: '```\nx\n````' }] } },
      { type: 'code', lang: 'md', filename: 'a.md', value: '```js\nx\n```' },
      { type: 'callout', tone: 'danger', title: 'Run `rm`', content: text('Never.') },
    ],
    MYST,
  );
  assert.equal(
    md,
    [
      '``````{note}\nFenced:\n\n`````md\n```\nx\n````\n`````\n``````',
      '````{code-block} md\n:caption: a.md\n\n```js\nx\n```\n````',
      '~~~{admonition} Run \\`rm\\`\n:class: danger\n\nNever.\n~~~',
    ].join('\n\n') + '\n',
  );
});

test("a doc's words never become a role, a directive or its options", () => {
  const md = toMarkdown(
    [
      para({ type: 'text', value: '{ref}`evil <x>` and {math}`y`' }),
      { type: 'callout', tone: 'info', content: text(':class: hijack') },
      { type: 'callout', tone: 'info', slots: { body: [{ type: 'divider' }] } },
      { type: 'code', lang: 'js', filename: 'a.js\n:emphasize-lines: 1', value: ':linenos:\n' },
      { type: 'equation', display: true, tex: ':label: x\nx' },
      { type: 'equation', tex: 'a`b' },
      { type: 'figure', caption: ':width: 1px', child: { type: 'image', src: './a b.png', alt: 'A' } },
      { type: 'heading', level: 2, id: 'has space', content: text('Spaced') },
      para(linked('to `code`', '#ok'), { type: 'text', value: ', ' }, linked('a <b>', '#ok'), { type: 'text', value: ', ' }, linked('nowhere', '#none'), { type: 'text', value: ', ' }, linked('spaced', '#has space')),
      { type: 'heading', level: 2, id: 'ok', content: text('OK') },
    ],
    MYST,
  );
  assert.ok(md.includes('{ref}\\`evil \\<x>\\` and {math}\\`y\\`'), md);
  assert.ok(md.includes('```{note}\n\\:class: hijack\n```'), md);
  assert.ok(md.includes('```{note}\n\\---\n```'), md);
  assert.ok(md.includes('```{code-block} js\n:caption: a.js :emphasize-lines: 1\n\n:linenos:\n```'), md);
  assert.ok(md.includes('```{math}\n :label: x\nx\n```'), md);
  assert.ok(md.includes('{math}``a`b``'), md);
  // An address with a space is no directive argument: the figure stays an image and its caption.
  assert.ok(!md.includes('{figure}'), md);
  assert.ok(!md.includes('(has space)='), md);
  assert.ok(md.includes('(ok)=\n## OK'), md);
  // Words a role cannot hold, an id no heading has and one MyST cannot take stay Markdown links.
  assert.ok(md.includes('[to \\`code\\`](#ok), [a \\<b>](#ok), [nowhere](#none), [spaced](#has%20space)'), md);
  assert.equal((md.match(/\{ref\}`/g) ?? []).length, 0, md);
});

test('a repeated heading id takes one (id)= target, and flavor myst takes no callouts nor round-trip mode', () => {
  const twice = toMarkdown([{ type: 'heading', id: 'a', content: text('A') }, { type: 'heading', id: 'a', content: text('B') }], MYST);
  assert.equal(twice, '(a)=\n## A\n\n## B\n');
  assert.throws(() => toMarkdown([], { flavor: 'myst', callouts: 'github' }), TypeError);
  assert.throws(() => toMarkdown([], { flavor: 'myst', mode: 'round-trip' }), TypeError);
  assert.throws(() => toMarkdown([], { flavor: 'rst' }), /'hugo', 'obsidian' or 'myst'/);
});

test('a 2 MB doc of sections, links, callouts holding long backtick runs and equations finishes in under 1 s', () => {
  const blocks = [];
  for (let i = 0; i < 800; i++) {
    blocks.push(
      { type: 'heading', id: `s${i}`, content: text(`Part ${i}`) },
      para(linked(`part ${i}`, `#s${(i * 7) % 800}`), { type: 'text', value: ` ${'`:{ref}<x> '.repeat(100)}` }),
      { type: 'callout', tone: 'warning', title: `T${i}`, content: text(':a: '.repeat(100)), slots: { body: [{ type: 'code', lang: 'sh', filename: 'x.sh', value: '`'.repeat(1000) }] } },
      { type: 'equation', display: i % 2 === 0, tex: '`'.repeat(200) },
    );
  }
  assert.ok(JSON.stringify(blocks).length > 2_000_000);
  const md = underBudget(1000, () => toMarkdown(blocks, MYST));
  assert.equal((md.match(/^\(s\d+\)=$/gm) ?? []).length, 800);
  assert.equal((md.match(/\{ref\}`part \d+ <s\d+>`/g) ?? []).length, 800);
});
