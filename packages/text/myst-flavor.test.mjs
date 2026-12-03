import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toMarkdown } from './index.js';

const MYST = { flavor: 'myst' };
const text = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: text(value) });
const linked = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });

test('flavor myst writes callouts, code captions, figures, maths, targets and links as MyST directives and roles', () => {
  const doc = [
    { type: 'heading', level: 2, id: 'setup', content: text('Setup') },
    { type: 'callout', tone: 'warning', title: 'Careful', content: text('Back up first.'), slots: { body: [para('Then run it.')] } },
    { type: 'callout', tone: 'success', content: text('All done.') },
    { type: 'code', lang: 'js', filename: 'app.js', value: 'let a = 1;\n' },
    { type: 'figure', caption: 'The map', child: { type: 'image', src: './map.png', alt: 'A map: north', width: 640 } },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'equation', tex: 'x_i' },
    { type: 'paragraph', content: [{ type: 'text', value: 'See ' }, linked('the setup', '#setup'), { type: 'text', value: ' and ' }, linked('the guide', '../guide/intro.json'), { type: 'text', value: '.' }] },
  ];
  assert.equal(
    toMarkdown(doc, MYST),
    [
      '(setup)=\n## Setup\n\n',
      '```{admonition} Careful\n:class: warning\nBack up first.\n\nThen run it.\n```\n\n',
      '```{tip}\nAll done.\n```\n\n',
      '```{code-block} js\n:caption: app.js\nlet a = 1;\n```\n\n',
      '```{figure} ./map.png\n:alt: "A map: north"\n:width: "640px"\nThe map\n```\n\n',
      '```{math}\nE = mc^2\n```\n\n',
      '{math}`x_i`\n\n',
      'See {ref}`the setup <setup>` and {doc}`the guide <../guide/intro>`.\n',
    ].join(''),
  );
});

test('a directive fence outgrows the backticks inside, and a body MyST would read as options starts after a blank line', () => {
  const md = toMarkdown([{ type: 'code', lang: 'md', filename: 'a.md', value: ':key: v\n````\nx\n````' }], MYST);
  assert.equal(md, '`````{code-block} md\n:caption: a.md\n\n:key: v\n````\nx\n````\n`````\n');
  const inner = toMarkdown([{ type: 'callout', tone: 'info', content: text('Hi'), slots: { body: [{ type: 'code', filename: 'b.py', value: '```' }] } }], MYST);
  assert.match(inner, /^`````\{note\}\nHi\n\n````\{code-block\}\n:caption: b\.py\n```\n````\n`````\n$/);
});

test('doc text is escaped for MyST: roles, targets, comments, maths, fences and option values never run', () => {
  const evil = 'a `b` {ref}`x` (t)= % $y$ ::: +++';
  const md = toMarkdown(
    [
      { type: 'heading', id: 'bad id', content: text('No target') },
      { type: 'callout', tone: 'danger', title: 'T `x` :y', content: text(evil) },
      { type: 'code', lang: 'js`x', filename: 'a: "b"\nc', value: 'x' },
      { type: 'figure', caption: evil, child: { type: 'image', src: 'https://e.example/a b.png', alt: 'x' } },
      { type: 'equation', tex: 'a`b' },
      { type: 'paragraph', content: [linked('w `x` <y>', '#nowhere'), { type: 'text', value: ' ' }, linked('`q', '#ok')] },
      { type: 'heading', id: 'ok', content: text('Ok') },
    ],
    MYST,
  );
  assert.doesNotMatch(md, /\(bad id\)=/, 'an id that is no label gets no target');
  assert.match(md, /^```\{admonition\} T &#96;x&#96; :y\n:class: danger\n/m);
  assert.ok(md.includes('a \\`b\\` \\{ref}\\`x\\` (t)\\= \\% \\$y\\$ \\::: \\+++'), md);
  assert.match(md, /^```\{code-block\} jsx\n:caption: "a: \\"b\\" c"\nx\n```$/m);
  assert.doesNotMatch(md, /\{figure\}/, 'an address with a space is no figure');
  assert.ok(md.includes('{math}``a`b``'));
  assert.ok(md.includes('[w \\`x\\` \\<y>](#nowhere) {ref}`` `q <ok>``'), 'only a heading id is a {ref}');
  assert.match(md, /^\(ok\)=\n## Ok$/m);
});

test('flavor myst takes no callouts, and round-trip mode refuses it', () => {
  assert.throws(() => toMarkdown([], { flavor: 'myst', callouts: 'github' }), /callouts or flavor/);
  assert.throws(() => toMarkdown([], { flavor: 'myst', mode: 'round-trip' }), /round-trip mode cannot take flavor: 'myst'/);
  assert.throws(() => toMarkdown([], { flavor: 'sphinx' }), /'hugo', 'myst' or 'obsidian'/);
});

test('a 2 MB hostile doc is written as MyST in under 1 s of CPU', () => {
  const evil = '`{x}` (a)= % $ ::: ``` <b> ';
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 400) {
    blocks.push(
      { type: 'heading', id: `h${i}`, content: text(evil) },
      { type: 'callout', tone: 'warning', title: evil, content: [linked(evil, `#h${i}`), { type: 'text', value: evil }] },
      { type: 'code', filename: evil, value: '````' },
    );
  }
  const md = underBudget(1000, () => toMarkdown(blocks, MYST));
  assert.ok(md.includes(`(h${blocks.length / 3 - 1})=`));
});
