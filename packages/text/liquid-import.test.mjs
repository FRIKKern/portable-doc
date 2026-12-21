// Jekyll and GitBook Liquid tags import as blocks (liquid-import.js): highlight as code, hint as a
// callout, tabs as a tabs block, code title= as a code block's filename, an image include as a
// figure, a quote with kramdown's {: .note } as a callout. Any other tag stays as written with one
// notice per name, raw keeps its words as written, and in a fence nothing changes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { LIQUID_TAG_KEPT_AS_TEXT, readMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const read = (md) => {
  const result = readMarkdown(md);
  assert.deepEqual(validate({ blocks: result.blocks }), { ok: true }, md);
  return result;
};

const NOTE = [
  '# Setup',
  '',
  '{% highlight python linenos %}',
  'print("hi")',
  '{% endhighlight %}',
  '',
  '{% hint style="warning" %}',
  'Mind these:',
  '',
  '* one',
  '* two',
  '{% endhint %}',
  '',
  '{% tabs %}',
  '{% tab title="npm" %}',
  'npm install a',
  '{% endtab %}',
  '',
  '{% tab title="yarn" %}',
  'yarn add a',
  '{% endtab %}',
  '{% endtabs %}',
  '',
  '{% code title="a.js" %}',
  '```js',
  'let a = 1;',
  '```',
  '{% endcode %}',
  '',
  '{% include image.html src="/img/cat.png" alt="A cat" caption="Our cat" %}',
  '',
  '> Remember the milk.',
  '{: .note }',
  '',
  '{% gist abc123 %}',
].join('\n');

test('highlight, a warning hint over a list, two tabs, code title=, an image include, a quote with {: .note } and a gist: code, a warning callout, tabs, a code block with filename, a figure, an info callout and a gist notice', () => {
  const { blocks, notices } = read(NOTE);
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Setup')] },
    { type: 'code', value: 'print("hi")', lang: 'python' },
    {
      type: 'callout',
      tone: 'warning',
      content: [t('Mind these:')],
      slots: { body: [{ type: 'list', ordered: false, items: [[t('one')], [t('two')]] }] },
    },
    {
      type: 'tabs',
      tabs: [
        { label: 'npm', blocks: [p('npm install a')] },
        { label: 'yarn', blocks: [p('yarn add a')] },
      ],
    },
    { type: 'code', value: 'let a = 1;', lang: 'js', filename: 'a.js' },
    { type: 'figure', child: { type: 'image', src: '/img/cat.png', alt: 'A cat' }, caption: 'Our cat' },
    { type: 'callout', tone: 'info', content: [t('Remember the milk.')] },
    p('{% gist abc123 %}'),
  ]);
  assert.deepEqual(notices, [{ code: LIQUID_TAG_KEPT_AS_TEXT, path: '/blocks', line: 35, lines: 1, name: 'gist' }]);
});

test('the same note in a fence stays code, with no notice', () => {
  const md = `~~~~md\n${NOTE}\n~~~~`;
  const { blocks, notices } = read(md);
  assert.deepEqual(blocks, [{ type: 'code', value: NOTE, lang: 'md' }]);
  assert.deepEqual(notices, []);
});

test('raw keeps its words as written, and a tag in inline code stays code, with no notice', () => {
  const { blocks, notices } = read('Use {% raw %}{{ page.title }} and {% if x %}{% endraw %} or `{% gist x %}` here.');
  assert.deepEqual(blocks, [{ type: 'paragraph', content: [t('Use {{ page.title }} and {% if x %} or '), { type: 'code', value: '{% gist x %}' }, t(' here.')] }]);
  assert.deepEqual(notices, []);
});

test('raw ends at its endraw, as Liquid reads it, though a {% in the words before it is never closed', () => {
  // Liquid ends raw at the first endraw tag, whatever comes before it: the {% x and the \\ are words.
  const { blocks, notices } = read('a {% raw %}{% x{% endraw %} b {% raw %}{% y \\\\{% endraw %} c {% raw %}{{% endraw %} d');
  assert.deepEqual(blocks, [p('a {% x b {% y \\ c { d')]);
  assert.deepEqual(notices, []);
});

test("a {% or {{ in the words reads back from toMarkdown's jekyll flavor as written, endraw and all", () => {
  for (const words of ['endraw {% x', 'a { {% b', 'a {% raw', '{% endraw %}', '{% raw %}x{% endraw %}', '{% endRaw %} q', '{{ a }} {% b {{ c', 'x {% a\\']) {
    const md = toMarkdown({ title: 'T', blocks: [p(words)] }, { flavor: 'jekyll' });
    const { blocks, notices } = read(md);
    assert.deepEqual(blocks, [p(words)], md);
    assert.deepEqual(notices, [], md);
  }
});

test('a {% embed %} of a YouTube address is a video of its player, never fetched; another address is a link', () => {
  const { blocks } = read('{% embed url="https://www.youtube.com/watch?v=abc123" %}\n\n{% embed url="https://example.com/page" %}');
  assert.deepEqual(blocks[0], { type: 'video', src: 'https://www.youtube.com/embed/abc123' });
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[1].content[0].type, 'link');
  assert.equal(blocks[1].content[0].href, 'https://example.com/page');
});

test('{: .warning } on the line before a quote makes it a warning callout', () => {
  assert.deepEqual(read('{: .warning }\n> Careful.').blocks, [{ type: 'callout', tone: 'warning', content: [t('Careful.')] }]);
});

test('other tags get one notice per name, their end tags none', () => {
  const { notices } = read('{% assign x = 1 %}\n\n{% if x %}\nYes\n{% endif %}\n\n{% if y %}');
  assert.deepEqual(notices.map((n) => [n.code, n.name, n.line]), [
    [LIQUID_TAG_KEPT_AS_TEXT, 'assign', 1],
    [LIQUID_TAG_KEPT_AS_TEXT, 'if', 3],
  ]);
});
