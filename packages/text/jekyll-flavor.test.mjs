import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMarkdown, readMarkdown, toMarkdown } from './index.js';

const JEKYLL = { flavor: 'jekyll' };
const text = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: text(value) });

const BLOCKS = [
  { type: 'heading', level: 2, id: 'setup', content: text('Setup') },
  { type: 'callout', tone: 'warning', title: 'Careful', content: text('Back up first.'), slots: { body: [para('Then run it.')] } },
  { type: 'code', lang: 'js', filename: 'a.js', value: 'let a = 1;\n' },
  para('Welcome to {{ site.title }}.'),
];
const DOC = { title: 'Setup', meta: { tags: ['a', 'b'] }, blocks: BLOCKS };

test('a doc with flavor jekyll writes YAML front matter, a kramdown callout and id, a Liquid highlight and its Liquid text in {% raw %}', () => {
  assert.equal(
    toMarkdown(DOC, JEKYLL),
    [
      '---\ntitle: Setup\nlayout: page\ntags: [a, b]\n---\n',
      '## Setup\n{: #setup }\n\n',
      '>\n> **Careful**\n>\n> Back up first.\n>\n> Then run it.\n{: .warning }\n\n',
      '**a.js**\n\n{% highlight js %}\nlet a = 1;\n{% endhighlight %}\n\n',
      'Welcome to {% raw %}{{ site.title }}.{% endraw %}\n',
    ].join(''),
  );
});

test('fromMarkdown reads flavor jekyll back: the callout, the code, the heading id, the Liquid words and the front matter', () => {
  const md = toMarkdown(DOC, JEKYLL);
  assert.deepEqual(fromMarkdown(md), [
    BLOCKS[0],
    BLOCKS[1],
    { type: 'paragraph', content: [{ type: 'strong', children: text('a.js') }] },
    { type: 'code', value: 'let a = 1;', lang: 'js' },
    BLOCKS[3],
  ]);
  assert.deepEqual(readMarkdown(md).front.keys, { title: 'Setup', layout: 'page', tags: ['a', 'b'] });
});

test('tones are Just the Docs classes, an untitled callout is a plain quote, code with no filename a fence, and the layout an option', () => {
  const callouts = ['info', 'success', 'danger', 'neutral'].map((tone) => ({ type: 'callout', tone, content: text(tone) }));
  assert.equal(
    toMarkdown(callouts, { ...JEKYLL, frontMatter: false }),
    '> info\n{: .note }\n\n> success\n{: .highlight }\n\n> danger\n{: .important }\n\n> neutral\n{: .note }\n',
  );
  assert.equal(toMarkdown([{ type: 'code', lang: 'js', value: 'x' }], { ...JEKYLL, frontMatter: false }), '```js\nx\n```\n');
  assert.equal(toMarkdown({ meta: { layout: 'post' }, blocks: [para('Hi.')] }, JEKYLL), '---\nlayout: post\n---\nHi.\n');
  assert.equal(toMarkdown({ meta: { layout: 'post' }, blocks: [para('Hi.')] }, { ...JEKYLL, jekyllLayout: 'docs' }), '---\nlayout: docs\n---\nHi.\n');
  assert.equal(toMarkdown([para('Hi.')], { ...JEKYLL, frontMatter: true }), '---\nlayout: page\n---\nHi.\n');
  for (const options of [{ jekyllLayout: 'post' }, { ...JEKYLL, jekyllLayout: 'a b' }, { ...JEKYLL, frontMatter: 'toml' }, { ...JEKYLL, callouts: 'github' }, { ...JEKYLL, mode: 'round-trip' }]) {
    assert.throws(() => toMarkdown(DOC, options), TypeError, JSON.stringify(options));
  }
});

// What Liquid 4 runs in a page, read as its tokenizer and raw tag do: the name of each live tag or
// output, and the page as Liquid hands it to kramdown, each {% raw %} body as its words.
function liquidReads(md) {
  const tokens = md.split(/(\{%[\s\S]*?%\}|\{\{[\s\S]*?\}\}?|\{%|\{\{)/);
  const live = [];
  let shown = '';
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (/^\{%-?\s*raw\s*-?%\}$/.test(t)) {
      for (i++; i < tokens.length; i++) {
        const end = /^([\s\S]*)\{%-?\s*(\w+)[\s\S]*%\}$/.exec(tokens[i]);
        if (end?.[2] === 'endraw') break;
        shown += tokens[i];
      }
      assert.ok(i < tokens.length, 'a raw block never closed');
      shown += /^([\s\S]*)\{%/.exec(tokens[i])[1];
    } else if (t.startsWith('{%') || t.startsWith('{{')) live.push(/^\{[{%]-?\s*([\w.]*)/.exec(t)[1]);
    else shown += t;
  }
  return { live, shown };
}

// Words that hold Liquid and kramdown markup, endraw too, in every place a doc keeps words.
const RUN = 'a {{ site.x }} {% include y %} {%- endraw -%} {{ b {% c %} | d $$e$$ {: .f} ^';
const hostile = (run) => ({
  title: run,
  blocks: [
    para(run),
    { type: 'heading', level: 2, id: 'h', content: text(run) },
    { type: 'list', items: [text(run)] },
    { type: 'table', head: [text(run)], rows: [[text(run)]] },
    { type: 'callout', tone: 'warning', title: run, content: text(run) },
    { type: 'code', filename: run, lang: 'liquid', value: `${run}\n{% endhighlight %}` },
    { type: 'code', filename: 'b.html', lang: 'html', value: run },
    { type: 'paragraph', content: [{ type: 'text', value: run, marks: [{ type: 'link', attrs: { href: 'https://example.com/{{x}}' } }] }] },
    { type: 'image', src: 'https://example.com/a.png', alt: run },
    para(`: ${run}\n^`),
  ],
});

test('Liquid in a doc\'s text, headings, cells, callouts, code, alt and addresses is inert: Jekyll runs only the highlight tags', () => {
  const md = toMarkdown(hostile(RUN), JEKYLL);
  const { live, shown } = liquidReads(md.replace(/^---\n[\s\S]*?\n---\n/, ''));
  assert.deepEqual(live, ['highlight', 'endhighlight'], md);
  // What kramdown then reads holds each place's words, as written.
  const words = JSON.stringify(fromMarkdown(shown));
  for (const w of ['{{ site.x }}', '{% include y %}', '{%- endraw -%}', '{{ b {% c %}', '| d $$e$$ {: .f} ^']) assert.equal(words.split(w).length - 1 >= 7, true, `${w}\n${md}`);
});

test('kramdown markup in the words is escaped: no table, maths, attribute list, definition or end-of-block mark', () => {
  const md = toMarkdown([para('a | b $$x$$ {: .c} ~d~ &amp;'), para(': def'), para('^')], { ...JEKYLL, frontMatter: false });
  assert.equal(md, 'a &#124; b \\$\\$x\\$\\$ \\{: .c} &#126;d&#126; &amp;amp;\n\n\\: def\n\n&#94;\n');
  assert.deepEqual(fromMarkdown(md).map((b) => b.content[0].value), ['a | b $$x$$ {: .c} ~d~ &amp;', ': def', '^']);
});

test('a 2 MB hostile doc writes for Jekyll in under 1 s', () => {
  const doc = hostile(`${RUN} ${'{{x}} {%y%} endraw | '.repeat(7_000)}`);
  assert.ok(JSON.stringify(doc).length > 2_000_000);
  const md = underBudget(1000, () => toMarkdown(doc, JEKYLL));
  assert.equal(liquidReads(md.replace(/^---\n[\s\S]*?\n---\n/, '')).live.length, 2);
});

test('code with a filename holding a long run of line breaks before its last line is written in linear time, its last breaks cut', () => {
  // /\n+$/ tried again from each break of the run, which took seconds here.
  const n = 100_000;
  const opts = { ...JEKYLL, frontMatter: false };
  const code = (value) => ({ blocks: [{ type: 'code', lang: 'js', filename: 'a.js', value }] });
  assert.equal(toMarkdown(code('x\n\n\ny\n\n'), opts), '**a.js**\n\n{% highlight js %}\nx\n\n\ny\n{% endhighlight %}\n');
  const md = underBudget(250, () => toMarkdown(code(`x${'\n'.repeat(n)}y${'\n'.repeat(n)}`), opts));
  assert.equal(md, `**a.js**\n\n{% highlight js %}\nx${'\n'.repeat(n)}y\n{% endhighlight %}\n`);
});
