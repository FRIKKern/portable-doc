// SPDX-License-Identifier: Apache-2.0
// MyST Markdown (Jupyter Book, Sphinx with myst-parser) imports as callouts, code, figures, equations,
// a toc block and links (myst-import.js), within the import's one work meter.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toneOf } from './admonition-import.js';
import { workMeter } from './import-work.js';
import { readMarkdown } from './index.js';
import { MYST_DIRECTIVE_KEPT, MYST_INCLUDE_NOT_FOLLOWED, MYST_TOCTREE, mystToMarkdown } from './myst-import.js';

const t = (value) => ({ type: 'text', value });
// Every link in `value`, as [href, its words].
function links(value, out = []) {
  if (Array.isArray(value)) for (const v of value) links(v, out);
  else if (value && typeof value === 'object') {
    if (value.type === 'link') out.push([value.href, value.children.map((c) => c.value).join('')]);
    for (const v of Object.values(value)) links(v, out);
  }
  return out;
}

const DOC = [
  '(setup)=', '# Setup', '',
  'Read {ref}`setup` and {ref}`the guide <setup>`, then {doc}`intro` and {doc}`the API <../api/index.md>`.', '',
  '```{warning}', '- one', '- two', '```', '',
  '```{code-block} python', ':caption: setup.py', 'print(1)', '```', '',
  '```{figure} images/plot.png', ':alt: A plot', '', 'The plot.', '```', '',
  '```{literalinclude} ../src/main.py', ':lines: 1-5', '```',
].join('\n');

test('a warning, a captioned code-block, a figure, a (label)= heading and its {ref} import as a callout, code, a figure, a heading id and #links; a literalinclude stays text', () => {
  const { blocks, notices } = readMarkdown(DOC);
  assert.ok(validate({ blocks }).ok);
  assert.equal(blocks.length, 6);
  assert.deepEqual(blocks[0], { type: 'heading', level: 1, id: 'setup', content: [t('Setup')] });
  assert.deepEqual(links(blocks[1]), [
    ['#setup', 'Setup'],
    ['#setup', 'the guide'],
    ['./intro.json', 'intro'],
    ['../api/index.json', 'the API'],
  ]);
  assert.deepEqual(blocks[2], { type: 'callout', tone: 'warning', content: [], slots: { body: [{ type: 'list', ordered: false, items: [[t('one')], [t('two')]] }] } });
  assert.deepEqual(blocks[3], { type: 'code', value: 'print(1)', lang: 'python', filename: 'setup.py' });
  assert.deepEqual(blocks[4], { type: 'figure', child: { type: 'image', src: './images/plot.png', alt: 'A plot' }, caption: 'The plot.' });
  // Never followed: the directive's lines stay, as inline code, and the notice names what it would read.
  assert.equal(blocks[5].type, 'paragraph');
  assert.ok(JSON.stringify(blocks[5]).includes('{literalinclude} ../src/main.py'));
  assert.deepEqual(notices, [{ code: MYST_INCLUDE_NOT_FOLLOWED, path: '/blocks', line: 22, lines: 3, name: 'literalinclude', target: '../src/main.py' }]);
});

test('colon fences nest by their colons, {admonition} takes its title, {math} is an equation, {toctree} a toc block, and another directive stays code', () => {
  const md = [
    '::::{note}', ':class: dropdown', ':::{tip}', 'Inner.', ':::', '::::', '',
    '```{admonition} Read this', 'Body.', '```', '',
    '```{math}', ':label: euler', 'e^{i\\pi} + 1 = 0', '```', '',
    '```{toctree}', ':maxdepth: 2', 'intro', 'usage', '```', '',
    ':::{mermaid}', 'graph TD', ':::', '',
    'Inline {math}`x^2` here.',
  ].join('\n');
  const { blocks, notices } = readMarkdown(md);
  assert.ok(validate({ blocks }).ok);
  assert.deepEqual(blocks.slice(0, 4), [
    { type: 'callout', tone: toneOf('note'), content: [], slots: { body: [{ type: 'callout', tone: toneOf('tip'), content: [t('Inner.')] }] } },
    { type: 'callout', tone: toneOf('note'), title: 'Read this', content: [t('Body.')] },
    { type: 'equation', tex: 'e^{i\\pi} + 1 = 0', display: true },
    { type: 'toc' },
  ]);
  assert.equal(blocks[4].type, 'code');
  assert.equal(blocks[4].value, 'graph TD');
  assert.ok(JSON.stringify(blocks[5]).includes('x^2'));
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[MYST_TOCTREE, 17], [MYST_DIRECTIVE_KEPT, 23]]);
  assert.deepEqual(notices[0].entries, ['intro', 'usage']);
  assert.equal(notices[1].name, 'mermaid');
  // An inline equation alone in its paragraph is an equation block, as $`x`$ reads.
  assert.deepEqual(readMarkdown('{math}`a+b`').blocks, [{ type: 'equation', tex: 'a+b' }]);
});

test('text with no MyST in it is left alone, and a ```toc fence or a role in code stays code', () => {
  assert.equal(mystToMarkdown('# Plain\n\nNo directives {here}.'), null);
  assert.deepEqual(readMarkdown('```toc\nintro\n```').blocks, [{ type: 'code', value: 'intro', lang: 'toc' }]);
  assert.deepEqual(readMarkdown('```md\n{ref}`setup`\n```').blocks, [{ type: 'code', value: '{ref}`setup`', lang: 'md' }]);
});

test('10,000 nested ::: fences and long hostile lines are cut by the shared meter well within a second', () => {
  const nested = `${':::{note}\n'.repeat(10_000)}${':::\n'.repeat(10_000)}`;
  const meter = workMeter();
  mystToMarkdown(nested, meter);
  assert.ok(meter.spent > 0 && meter.stop < 20_000, 'the pass draws from the meter and stops where it ran out');
  const read = underBudget(1000, () => readMarkdown(nested));
  assert.ok(validate({ blocks: read.blocks }).ok);
  assert.ok(read.notices.some((n) => n.code === 'import_work_spent'));
  const spaces = ' '.repeat(200_000);
  for (const md of [`(a)=\n# a\n${'{ref}`a` '.repeat(20_000)}`, `\`\`\`{note}\n:a:${spaces}\u2028x\n\`\`\``, `{ref}\`a${spaces}<b\` `.repeat(3), `\`\`\`{code-block}${spaces}x\n\`\`\``]) {
    const { blocks } = underBudget(1000, () => readMarkdown(md));
    assert.ok(validate({ blocks }).ok);
  }
});
