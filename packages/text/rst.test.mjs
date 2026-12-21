import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toRst } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const linkTo = (href) => [{ type: 'link', attrs: { href } }];

const DOC = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 1, id: 'start', content: [t('Getting started')] },
    p(t('Read '), t('this', ['bold']), t(' and '), t('that', ['italic']), t(', run '), t('pip install', ['code']), t(', see '), t('the docs', linkTo('https://example.com/docs')), t(' or '), t('setup', linkTo('#setup')), t('.[1]')),
    { type: 'heading', level: 2, id: 'setup', content: [t('Set up')] },
    { type: 'list', ordered: false, items: [{ content: [t('One')], children: [{ type: 'list', ordered: true, items: [[t('First')], [t('Second')]] }] }, [t('Two')]] },
    { type: 'code', lang: 'python', value: 'print("hi")\n' },
    { type: 'heading', level: 3, content: [t('Install the tool')] },
    { type: 'table', head: [[t('Name')], [t('Size')]], rows: [[[t('a.txt')], [t('2')]]] },
    { type: 'callout', tone: 'warning', title: 'Mind', content: [t('Back up first.')] },
    { type: 'divider' },
    { type: 'figure', caption: 'The tool at work', child: { type: 'image', src: 'shot.png', alt: 'A screenshot', width: 300 } },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'equation', tex: 'a^2' },
    p(t('Two notes.[2]')),
    { type: 'footnote', notes: [{ text: 'First note.' }, { text: 'Second note.' }] },
  ],
};

const WANT = [
  '===========\nField guide\n===========',
  '.. _start:',
  'Getting started\n===============',
  'Read **this** and *that*, run ``pip install``, see `the docs <https://example.com/docs>`__ or :ref:`setup <setup>`.\\ [#note-1]_',
  '.. _setup:',
  'Set up\n------',
  '* One\n\n  #. First\n  #. Second\n\n* Two',
  '.. code-block:: python\n\n   print("hi")',
  'Install the tool\n~~~~~~~~~~~~~~~~',
  '.. list-table::\n   :header-rows: 1\n\n   * - Name\n     - Size\n   * - a.txt\n     - 2',
  '.. warning::\n\n   **Mind**\n\n   Back up first.',
  '----',
  '.. figure:: shot.png\n   :alt: A screenshot\n   :width: 300px\n\n   The tool at work',
  '.. math::\n\n   E = mc^2',
  ':math:`a^2`',
  'Two notes.\\ [#note-2]_',
  '.. [#note-1] First note.',
  '.. [#note-2] Second note.',
].join('\n\n');

test('a doc with a title, three heading levels, an id and a :ref:, a nested list, code, a table, a warning, a figure, equations and two footnotes writes rst', () => {
  assert.equal(toRst(DOC), `${WANT}\n`);
});

test('text rst reads as markup is escaped: *stars*, a leading .., a list mark, a closing :: and a backslash', () => {
  const out = toRst([p(t('*stars* and snake_case')), p(t('.. not a directive')), p(t('- not a list')), p(t('1. not a list')), p(t('see this::')), p(t('back\\slash |x|'))]);
  assert.equal(out, ['\\*stars\\* and snake_case', '\\.. not a directive', '\\- not a list', '\\1. not a list', 'see this:\\:', 'back\\\\slash \\|x\\|'].join('\n\n') + '\n');
});

test('the title is left out when the first heading says it or title is false; its bars as wide as its text; a start kept; a heading in a callout is a rubric', () => {
  assert.equal(toRst({ title: 'Guide', blocks: [{ type: 'heading', level: 1, content: [t('Guide')] }] }), 'Guide\n=====\n');
  assert.equal(toRst({ title: 'Guide', blocks: [p(t('x'))] }, { title: false }), 'x\n');
  assert.equal(toRst({ title: '日本語', blocks: [] }), '======\n日本語\n======\n');
  assert.equal(toRst([{ type: 'list', ordered: true, start: 3, items: [[t('c')], [t('d')]] }]), '3. c\n4. d\n');
  const tip = { type: 'callout', tone: 'tip', content: [t('Hi')], slots: { body: [{ type: 'heading', level: 2, id: 'deep', content: [t('Inside')] }] } };
  assert.equal(toRst([tip]), '.. tip::\n\n   Hi\n\n   .. rubric:: Inside\n      :name: deep\n');
});

test('a mark rst cannot nest is written as its words, with a line in lost', () => {
  const lost = [];
  assert.equal(toRst([p(t('x', ['bold', { type: 'link', attrs: { href: 'https://example.com/' } }]))], { lost }), '`x <https://example.com/>`__\n');
  assert.deepEqual(lost, ['a mark inside a link is written as its words']);
});

test('a run holding 100,000 spaces between its words, plain or bold, is written in linear time', () => {
  // Each run's white space at its ends was cut with /^(\s*)([\s\S]*?)(\s*)$/, which tried every space inside the
  // run against the rest of it: seconds here. The spaces fold to one, as in any paragraph.
  const gap = ' '.repeat(100_000);
  const plain = underBudget(150, () => toRst([p(t(`a${gap}b`))]));
  const bold = underBudget(150, () => toRst([p(t('a '), t(` x${gap}\t\ny${gap}`, ['bold']), t(' b'))]));
  assert.equal(plain, 'a b\n');
  assert.equal(bold, 'a **x y** b\n');
});

test('render --format rst prints the doc as reStructuredText', () => {
  const bin = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-rst-'));
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, JSON.stringify({ title: 'Guide', blocks: [{ type: 'heading', level: 1, content: [t('Guide')] }, p(t('*stars* and .. dots'))] }));
  const r = spawnSync(process.execPath, [bin, 'render', file, '--format', 'rst'], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'Guide\n=====\n\n\\*stars\\* and .. dots\n');
});

test('code, a diff or a code tab holding 100,000 line ends is written in linear time', () => {
  // code() cut the line ends at the end with /\n+$/, which tried every run of them inside the code against the
  // rest of it: about a second for 50,000 and four for 100,000. A walk back from the end cuts the same ones.
  const run = '\n'.repeat(100_000);
  const kept = `   a${run}   b`;
  const code = underBudget(250, () => toRst([{ type: 'code', lang: 'python', value: `a${run}b${run}` }]));
  const crlf = underBudget(250, () => toRst([{ type: 'code', value: `a${'\r\n'.repeat(100_000)}b\r\n\r\n` }]));
  const cr = underBudget(250, () => toRst([{ type: 'code', value: `a${'\r'.repeat(100_000)}b\r` }]));
  const diff = underBudget(250, () => toRst([{ type: 'diff', diff: `a${run}b${run}` }]));
  const tab = underBudget(250, () => toRst([{ type: 'code-tabs', tabs: [{ label: 'one', language: 'sh', value: `a${run}b\n` }] }]));
  assert.equal(code, `.. code-block:: python\n\n${kept}\n`);
  assert.equal(crlf, `.. code-block:: text\n\n${kept}\n`);
  assert.equal(cr, `.. code-block:: text\n\n${kept}\n`);
  assert.equal(diff, `.. code-block:: diff\n\n${kept}\n`);
  assert.equal(tab, `**one**\n\n.. code-block:: sh\n\n${kept}\n`);
});

test('code cut at its end keeps all but its trailing line ends, as it did', () => {
  const code = (value) => toRst([{ type: 'code', value }]);
  assert.equal(code(''), '');
  assert.equal(code('\n'), '');
  assert.equal(code('\r\n\r\n\n\r'), '');
  assert.equal(code(' \n\t\n'), '');
  assert.equal(code('\n\nx'), '.. code-block:: text\n\n\n\n   x\n');
  assert.equal(code('x \n'), '.. code-block:: text\n\n   x\n');
  assert.equal(code('x\u2028\n\u2029\n\n'), '.. code-block:: text\n\n   x\n');
  // A first tab's code is followed by the next, so white space at its end that is no line end shows.
  const tabs = toRst([{ type: 'code-tabs', tabs: [{ label: 'one', value: 'x \n\u2028\u2029\n\t\n\n\r\n' }, { label: 'two', value: 'y' }] }]);
  assert.equal(tabs, '**one**\n\n.. code-block:: text\n\n   x \n   \u2028\u2029\n   \t\n\n**two**\n\n.. code-block:: text\n\n   y\n');
});
