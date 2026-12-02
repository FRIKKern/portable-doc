import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, readMarkdown, toMarkdown } from './index.js';

const HUGO = { flavor: 'hugo' };
const text = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: text(value) });

// What fromMarkdown reads back as the same blocks.
const BLOCKS = [
  { type: 'figure', caption: 'The map', child: { type: 'image', src: './map.png', alt: 'A "big" map', width: 640 } },
  { type: 'embed', target: 'https://www.youtube.com/embed/abc123' },
  { type: 'embed', target: 'https://player.vimeo.com/video/76979871' },
  { type: 'callout', tone: 'warning', title: 'Careful', content: text('Back up first.'), slots: { body: [para('Then run it.')] } },
  para('The end.'),
];
const DOC = { title: 'Setup', meta: { date: '2026-12-01', draft: true, tags: ['a', 'b'], weight: 10 }, blocks: BLOCKS };

test('a doc with flavor hugo writes +++ TOML front matter and figure, youtube, vimeo and notice shortcodes', () => {
  assert.equal(
    toMarkdown(DOC, HUGO),
    [
      '+++\ntitle = "Setup"\ndate = 2026-12-01\ndraft = true\ntags = ["a", "b"]\nweight = 10\n+++\n',
      '{{< figure src="./map.png" alt="A \\"big\\" map" caption="The map" width="640" >}}\n\n',
      '{{< youtube abc123 >}}\n\n{{< vimeo 76979871 >}}\n\n',
      '{{< notice warning "Careful" >}}\n\nBack up first.\n\nThen run it.\n\n{{< /notice >}}\n\nThe end.\n',
    ].join(''),
  );
});

test('fromMarkdown reads flavor hugo back to the same blocks, and the front matter to the same title and meta', () => {
  const md = toMarkdown(DOC, HUGO);
  assert.deepEqual(fromMarkdown(md), BLOCKS);
  assert.deepEqual(readMarkdown(md).front.keys, { title: 'Setup', ...DOC.meta, frontMatterForm: 'toml' });
});

test('a YouTube or Vimeo video block, and a figure of one, are its player shortcode, the caption its title', () => {
  const md = toMarkdown([
    { type: 'video', src: 'https://youtu.be/abc123' },
    { type: 'figure', caption: 'A talk', child: { type: 'video', src: 'https://vimeo.com/76979871' } },
    { type: 'video', src: 'https://example.com/clip.mp4' },
  ], HUGO);
  assert.equal(md, '{{< youtube abc123 >}}\n\n{{< vimeo 76979871 title="A talk" >}}\n\n[Video](https://example.com/clip.mp4)\n');
  assert.deepEqual(fromMarkdown(md).slice(0, 2), [
    { type: 'embed', target: 'https://www.youtube.com/embed/abc123' },
    { type: 'figure', caption: 'A talk', child: { type: 'embed', target: 'https://player.vimeo.com/video/76979871' } },
  ]);
});

test('a link to a relative .json doc is a ref shortcode, its anchor kept; other links stay', () => {
  const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
  const gap = { type: 'text', value: ' ' };
  const md = toMarkdown({ blocks: [{ type: 'paragraph', content: [link('Other', './other.json'), gap, link('Install', '../guide/a.json#install'), gap, link('Site', 'https://example.com/x.json')] }] }, HUGO);
  assert.equal(md, '[Other]({{< ref "other.md" >}}) [Install]({{< ref "../guide/a.md#install" >}}) [Site](https://example.com/x.json)\n');
});

test('hugoNotice names the shortcode, tones map to notice types, and hugoHighlight titles code with its filename', () => {
  const callouts = ['info', 'success', 'danger', 'neutral'].map((tone) => ({ type: 'callout', tone, content: text(tone) }));
  assert.equal(
    toMarkdown(callouts, { ...HUGO, hugoNotice: 'alert' }),
    '{{< alert info >}}\n\ninfo\n\n{{< /alert >}}\n\n{{< alert tip >}}\n\nsuccess\n\n{{< /alert >}}\n\n{{< alert danger >}}\n\ndanger\n\n{{< /alert >}}\n\n{{< alert note >}}\n\nneutral\n\n{{< /alert >}}\n',
  );
  assert.deepEqual(fromMarkdown(toMarkdown(callouts, { ...HUGO, hugoNotice: 'alert' })).map((b) => b.tone), ['info', 'success', 'danger', 'info']);
  const code = [{ type: 'code', lang: 'js', filename: 'a.js', value: 'let a = 1;\n' }];
  assert.equal(toMarkdown(code, HUGO), '```js\nlet a = 1;\n```\n');
  assert.equal(toMarkdown(code, { ...HUGO, hugoHighlight: true }), '{{< highlight js "title=a.js" >}}\nlet a = 1;\n{{< /highlight >}}\n');
  assert.deepEqual(fromMarkdown(toMarkdown(code, { ...HUGO, hugoHighlight: true })), [{ type: 'code', lang: 'js', value: 'let a = 1;' }]);
});

test("frontMatter 'yaml' writes ---, false writes none, and a doc with no title or meta gets none", () => {
  const doc = { title: 'Setup', meta: { weight: 10 }, blocks: [para('Body.')] };
  assert.equal(toMarkdown(doc, { ...HUGO, frontMatter: 'yaml' }), '---\ntitle: Setup\nweight: 10\n---\nBody.\n');
  assert.equal(toMarkdown(doc, { ...HUGO, frontMatter: false }), 'Body.\n');
  assert.equal(toMarkdown({ blocks: [para('Body.')] }, HUGO), 'Body.\n');
  assert.equal(toMarkdown(doc, { frontMatter: 'toml' }), '+++\ntitle = "Setup"\nweight = 10\n+++\nBody.\n');
});

test('a bad flavor, callouts beside it, hugo options without it, and round-trip mode with it are TypeErrors', () => {
  for (const options of [
    { flavor: 'jekyll' },
    { flavor: 'hugo', callouts: 'github' },
    { hugoNotice: 'notice' },
    { flavor: 'hugo', hugoNotice: 'box' },
    { hugoHighlight: true },
    { flavor: 'hugo', frontMatter: 'json' },
    { flavor: 'hugo', mode: 'round-trip' },
  ]) assert.throws(() => toMarkdown(DOC, options), TypeError, JSON.stringify(options));
});

// What Hugo runs in a page, read as its lexer does past the front matter: each {{< or {{% not
// opening a /* comment */ (its name), and the page as Hugo shows it, each comment as its words.
function hugoReads(md) {
  const page = md.replace(/^\+\+\+\n[\s\S]*?\n\+\+\+\n/, '');
  const live = [];
  let shown = '';
  let i = 0;
  for (let at = page.search(/\{\{[<%]/); at !== -1; at = page.slice(i).search(/\{\{[<%]/), at = at === -1 ? -1 : at + i) {
    const right = `${page[at + 2] === '<' ? '>' : '%'}}}`;
    shown += page.slice(i, at + 3);
    if (page.startsWith('/*', at + 3)) {
      const end = page.indexOf(`*/${right}`, at + 5);
      assert.notEqual(end, -1, 'a comment never closed');
      shown += page.slice(at + 5, end) + right;
      i = end + 2 + right.length;
    } else {
      live.push(/^\s*(\/?[\w.-]*)/.exec(page.slice(at + 3))[1]);
      // Its arguments up to its closer; a quoted one may hold anything, \" its quote.
      let k = at + 3;
      while (k < page.length && !page.startsWith(right, k)) k = page[k] === '"' ? /^"(?:[^"\\]|\\[\s\S])*"?/.exec(page.slice(k))[0].length + k : k + 1;
      shown += page.slice(at + 3, k + right.length);
      i = k + right.length;
    }
  }
  return { live, shown: shown + page.slice(i) };
}

test('shortcode syntax in a doc\'s text, headings, cells, links, alt, code and addresses is written as words Hugo shows, not as a shortcode it runs', () => {
  const RUN = 'x {{< param "s" >}} y {{% x %}} z';
  const tx = (value, marks) => [{ type: 'text', value, ...(marks ? { marks } : {}) }];
  const doc = {
    title: RUN,
    blocks: [
      para(RUN),
      { type: 'heading', level: 2, content: text(RUN) },
      { type: 'code', value: '{{% x %}}\n{{< y >}}\n{{<z' },
      { type: 'code', filename: 'a.js', lang: 'js', value: '{{< param "s" >}}' },
      { type: 'paragraph', content: [...tx('a '), ...tx('{{< c >}}', ['code']), ...tx(' b '), ...tx(RUN, [{ type: 'link', attrs: { href: 'https://e.com/{{< p >}}' } }])] },
      { type: 'paragraph', content: [...tx('{'), ...tx('{< split >'), ...tx('}} lone {{< and {{%')] },
      { type: 'table', head: [text(RUN)], rows: [[text('{{<x>}}')]] },
      { type: 'list', items: [text(RUN)] },
      { type: 'quote', content: text(RUN) },
      { type: 'image', src: 'https://e.com/{{% q %}}.png', alt: RUN },
      { type: 'figure', caption: RUN, child: { type: 'image', src: './a.png', alt: RUN } },
      { type: 'callout', tone: 'warning', title: RUN, content: text(RUN) },
      { type: 'paragraph', content: tx('ref', [{ type: 'link', attrs: { href: './other.json' } }]) },
    ],
  };
  for (const options of [HUGO, { ...HUGO, hugoHighlight: true }, { ...HUGO, width: 30 }]) {
    const md = toMarkdown(doc, options);
    const { live, shown } = hugoReads(md);
    assert.deepEqual(live, options.hugoHighlight ? ['highlight', '/highlight', 'figure', 'notice', '/notice', 'ref'] : ['figure', 'notice', '/notice', 'ref'], md);
    assert.ok(shown.includes('```\n{{% x %}}\n{{< y >}}\n{{​<z\n```'), md);
    assert.ok(shown.includes('`{{< c >}}`'), md);
  }
  // Hugo shows the comment form as the words, in text and code alike.
  const { shown } = hugoReads(toMarkdown({ blocks: [para('x {{< param "s" >}}'), { type: 'code', value: '{{% x %}}' }] }, HUGO));
  assert.equal(shown, 'x {{< param "s" >}}\n\n```\n{{% x %}}\n```\n');
});
