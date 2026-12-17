// A Hugo site's shortcodes import as blocks: a figure as a figure or image, youtube and vimeo as an
// embed of the player's address, highlight as a code block, notice and its kin as a callout. Any
// other shortcode stays as written with a notice naming it, and in a fence nothing changes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readMarkdown, SHORTCODE_KEPT_AS_TEXT, SHORTCODE_OPTIONS_DROPPED } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const read = (md) => {
  const result = readMarkdown(md);
  assert.deepEqual(validate({ blocks: result.blocks }), { ok: true }, md);
  return result;
};

const NOTE = [
  '# Trip',
  '',
  '{{< figure src="/img/cat.png" alt="A cat" caption="Our cat" >}}',
  '',
  '{{< youtube w7Ft2ymGmfc >}}',
  '',
  '{{< highlight go "linenos=table,hl_lines=2" >}}',
  'package main',
  '',
  'func main() {}',
  '{{< /highlight >}}',
  '',
  '{{< notice warning >}}',
  'Mind the step.',
  '{{< /notice >}}',
  '',
  '{{< gist spf13 7896402 >}}',
].join('\n');

test('a figure, a youtube, a highlight go block and a notice warning: a figure, an embed of the player, a go code block and a warning callout; a gist stays text with its notice', () => {
  const { blocks, notices } = read(NOTE);
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Trip')] },
    { type: 'figure', child: { type: 'image', src: '/img/cat.png', alt: 'A cat' }, caption: 'Our cat' },
    { type: 'embed', target: 'https://www.youtube.com/embed/w7Ft2ymGmfc' },
    { type: 'code', value: 'package main\n\nfunc main() {}', lang: 'go' },
    { type: 'callout', tone: 'warning', content: [t('Mind the step.')] },
    p('{{< gist spf13 7896402 >}}'),
  ]);
  assert.deepEqual(notices, [
    { code: SHORTCODE_OPTIONS_DROPPED, path: '/blocks/3', line: 7, lines: 5, name: 'highlight', options: 'linenos=table,hl_lines=2' },
    { code: SHORTCODE_KEPT_AS_TEXT, path: '/blocks/5', line: 17, lines: 1, name: 'gist' },
  ]);
});

test('the same note in a fence stays code, with no notice', () => {
  const md = `\`\`\`md\n${NOTE}\n\`\`\``;
  const { blocks, notices } = read(md);
  assert.deepEqual(blocks, [{ type: 'code', value: NOTE, lang: 'md' }]);
  assert.deepEqual(notices, []);
});

test('an alert over paragraphs: its title and color, its first paragraph the content and the rest its body', () => {
  const md = ['{{% alert title="Heads up" color="danger" %}}', '', 'First line.', '', 'More words.', '{{% /alert %}}'].join('\n');
  const { blocks, notices } = read(md);
  assert.deepEqual(blocks, [{ type: 'callout', tone: 'danger', title: 'Heads up', content: [t('First line.')], slots: { body: [p('More words.')] } }]);
  assert.deepEqual(notices, []);
});

test('vimeo by a named id with a title is a captioned embed; a figure with no caption is an image, its bare src beside the page and its link named as dropped', () => {
  const { blocks, notices } = read('{{< vimeo id="146022717" title="A tour" >}}\n\n{{< figure src="a.png" width="640" link="/big.png" >}}');
  assert.deepEqual(blocks, [
    { type: 'figure', child: { type: 'embed', target: 'https://player.vimeo.com/video/146022717' }, caption: 'A tour' },
    { type: 'image', src: './a.png', width: 640 },
  ]);
  assert.deepEqual(notices, [{ code: SHORTCODE_OPTIONS_DROPPED, path: '/blocks/1', line: 3, lines: 1, name: 'figure', options: 'link=/big.png' }]);
});

test('a notice never closed reads as before: text, its lone line named', () => {
  const { blocks, notices } = read('{{< notice info >}}\n\nWords.');
  assert.deepEqual(blocks, [p('{{< notice info >}}'), p('Words.')]);
  assert.deepEqual(notices, [{ code: SHORTCODE_KEPT_AS_TEXT, path: '/blocks/0', line: 1, lines: 1, name: 'notice' }]);
});

test('many notices never closed, then as many closers of another name, pair in linear time, and a real pair after still reads', () => {
  const n = 30_000;
  const md = `${'{{< notice >}}\n\n'.repeat(n)}${'{{< /alert >}}\n\n'.repeat(n)}{{< alert warning >}}\n\nHi.\n\n{{< /alert >}}`;
  const { blocks, notices } = underBudget(1500, () => readMarkdown(md));
  assert.deepEqual(validate({ blocks }), { ok: true });
  assert.deepEqual(blocks, [
    ...Array.from({ length: n }, () => p('{{< notice >}}')),
    ...Array.from({ length: n }, () => p('{{< /alert >}}')),
    { type: 'callout', tone: 'warning', content: [t('Hi.')] },
  ]);
  assert.deepEqual(notices, Array.from({ length: n }, (_, i) => ({ code: SHORTCODE_KEPT_AS_TEXT, path: `/blocks/${i}`, line: 2 * i + 1, lines: 1, name: 'notice' })));
});
