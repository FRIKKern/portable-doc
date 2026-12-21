import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { hugoHighlight, hugoText } from './hugo-flavor.js';
import { fromMarkdown, readMarkdown, toMarkdown } from './index.js';

const HUGO = { flavor: 'hugo' };
const text = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: text(value) });

// What fromMarkdown reads back as the same blocks.
const BLOCKS = [
  { type: 'figure', caption: 'The map', child: { type: 'image', src: './map.png', alt: 'A "big" map', width: 640 } },
  { type: 'video', src: 'https://www.youtube.com/embed/abc123' },
  { type: 'video', src: 'https://player.vimeo.com/video/76979871' },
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
  assert.equal(md, '{{< youtube abc123 >}}\n\n{{< vimeo id="76979871" title="A talk" >}}\n\n[Video](https://example.com/clip.mp4)\n');
  assert.deepEqual(fromMarkdown(md).slice(0, 2), [
    { type: 'video', src: 'https://www.youtube.com/embed/abc123' },
    { type: 'figure', caption: 'A talk', child: { type: 'video', src: 'https://player.vimeo.com/video/76979871' } },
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
    { flavor: 'pelican' },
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
      // Its arguments up to its closer, as Hugo's lexer reads them: "…" ends at a " with no \ just
      // before it (Hugo has no \\ escape: a \ before the closing quote makes it a word), `…` at the next `.
      let k = at + 3;
      while (k < page.length && !page.startsWith(right, k)) {
        if (page[k] === '`') k = page.indexOf('`', k + 1) + 1 || page.length;
        else if (page[k] === '"') {
          k++;
          while (k < page.length && page[k] !== '"') k += page[k] === '\\' && page[k + 1] === '"' ? 2 : 1;
          k++;
        } else k++;
      }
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

test('a shortcode argument ending in a backslash, or holding one and a backtick, stays one argument, as Hugo 0.139.4 reads it (the review cases)', () => {
  const EVIL = 'k=v >}} {{< pwn >}} {{< param secret >}} z';
  const Z = '\u200b';
  const SAFE = `"k=v >${Z}}} {{${Z}< pwn >${Z}}} {{${Z}< param secret >${Z}}} z"`;
  const figure = (alt, caption = EVIL) => toMarkdown({ blocks: [{ type: 'figure', caption, child: { type: 'image', src: './a.png', alt } }] }, HUGO);
  // Hugo built each of these to the figure with the alt and caption as words, no shortcode run.
  assert.equal(figure('x\\'), `{{< figure src="./a.png" alt=\`x\\\` caption=${SAFE} >}}\n`);
  assert.equal(figure('x\\`'), `{{< figure src="./a.png" alt="x\`" caption=${SAFE} >}}\n`);
  assert.equal(figure('a\\" b=`q\\', 'c\\"d'), '{{< figure src="./a.png" alt="a\\" b=`q" caption=`c\\"d` >}}\n');
  const callout = (title) => toMarkdown({ blocks: [{ type: 'callout', tone: 'warning', title, content: text('body') }] }, HUGO);
  assert.equal(callout('C:\\'), '{{< notice warning `C:\\` >}}\n\nbody\n\n{{< /notice >}}\n');
  assert.equal(callout('C:\\` " >}} {{< pwn >}}'), `{{< notice warning "C:\` \\" >${Z}}} {{${Z}< pwn >${Z}}}" >}}\n\nbody\n\n{{< /notice >}}\n`);
  // A titled player names its id: Hugo fails a shortcode mixing positional and named arguments.
  assert.equal(toMarkdown({ blocks: [{ type: 'figure', caption: 'T\\', child: { type: 'video', src: 'https://youtu.be/abc123' } }] }, HUGO), '{{< youtube id="abc123" title=`T\\` >}}\n');
  assert.equal(toMarkdown({ blocks: [{ type: 'code', filename: 'a\\', lang: 'js', value: 'x' }] }, { ...HUGO, hugoHighlight: true }), '{{< highlight js `title=a\\` >}}\nx\n{{< /highlight >}}\n');
  // A ref whose address holds a \ stays a Markdown link.
  assert.equal(toMarkdown({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'r', marks: [{ type: 'link', attrs: { href: './a.json#x\\' } }] }] }] }, HUGO), '[r](./a.json#x\\\\)\n');
  for (const md of [figure('x\\'), figure('x\\`'), callout('C:\\'), callout('C:\\` " >}} {{< pwn >}}')]) assert.deepEqual(hugoReads(md).live.filter((n) => n === 'pwn' || n === 'param'), [], md);
  // The figure shortcode reads back with its alt and caption.
  assert.deepEqual(fromMarkdown(figure('x\\')), [{ type: 'figure', caption: EVIL.replace(/(?<=\{\{)(?=<)|(?<=>)(?=\}\})/g, Z), child: { type: 'image', src: './a.png', alt: 'x\\' } }]);
});

test('a paragraph of 100,000 {{< or {{% that never close, or that close with none of the other kind, is written in linear time', () => {
  // Each opener searched to the text's end for its closer and for the next {{% (or {{<), which took seconds here.
  const Z = '\u200b';
  const n = 25_000;
  const cases = [
    ['{{< '.repeat(n), `{{${Z}< `.repeat(n)],
    ['{{% '.repeat(n), `{{${Z}% `.repeat(n)],
    ['a {{< b >}} '.repeat(n / 3), 'a {{</* b */>}} '.repeat(n / 3)],
    ['a {{% b %}} '.repeat(n / 3), 'a {{%/* b */%}} '.repeat(n / 3)],
  ];
  for (const [value, shown] of cases) {
    const md = underBudget(150, () => toMarkdown({ blocks: [para(`x ${value}y`)] }, HUGO));
    assert.equal(md, `x ${shown}y\n`);
  }
});

test('hugoText writes every short run of { < % > } and words as before: an opener closed before the next opener in comment form, else broken', () => {
  // The search hugoText kept before it read its text once, as the reference.
  const nextOpen = (s, from) => {
    const a = s.indexOf('{{<', from);
    const b = s.indexOf('{{%', from);
    return a === -1 ? b : b === -1 ? a : Math.min(a, b);
  };
  const reference = (s) => {
    let out = '';
    let i = 0;
    for (let at = nextOpen(s, 0); at !== -1; at = nextOpen(s, i)) {
      const d = s[at + 2];
      const close = s.indexOf(`${d === '<' ? '>' : '%'}}}`, at + 3);
      const next = nextOpen(s, at + 3);
      if (close === -1 || (next !== -1 && next < close)) {
        out += `${s.slice(i, at)}{{\u200b${d}`;
        i = at + 3;
      } else {
        out += `${s.slice(i, at)}{{${d}/*${s.slice(at + 3, close)}*/${d === '<' ? '>' : '%'}}}`;
        i = close + 3;
      }
    }
    return out + s.slice(i);
  };
  const ABC = ['{', '<', '%', '>', '}', 'a'];
  let tried = 0;
  const walk = (s) => {
    if (s.length) {
      assert.equal(hugoText(s), reference(s), s);
      tried++;
    }
    if (s.length < 7) for (const c of ABC) walk(s + c);
  };
  walk('');
  assert.equal(tried, (6 ** 8 - 6) / 5);
  for (const s of ['{{<{{%>}}%}}', '{{%{{<%}}>}}', '{{< a {{% b %}} >}}', '{{{<<>}}}', '{{%%}}}']) assert.equal(hugoText(s), reference(s), s);
});

test('code with a filename holding a long run of line breaks before its last line is written in linear time, its last breaks cut', () => {
  // /\n+$/ tried again from each break of the run, which took seconds here.
  const n = 100_000;
  const code = (value) => ({ blocks: [{ type: 'code', lang: 'js', filename: 'a.js', value }] });
  const opts = { ...HUGO, hugoHighlight: true };
  assert.equal(toMarkdown(code('x\n\n\ny\n\n'), opts), '{{< highlight js "title=a.js" >}}\nx\n\n\ny\n{{< /highlight >}}\n');
  const md = underBudget(250, () => toMarkdown(code(`x${'\n'.repeat(n)}y${'\n'.repeat(n)}`), opts));
  assert.equal(md, `{{< highlight js "title=a.js" >}}\nx${'\n'.repeat(n)}y\n{{< /highlight >}}\n`);
});

test('a shortcode argument holding a backtick and a long run of backslashes is written in linear time, a run before a quote, a backtick or the end dropped', () => {
  // /\\+(?=["`]|$)/g tried each backslash of a run that something else follows as a start, which took seconds here.
  const n = 100_000;
  const figure = (caption) => toMarkdown({ blocks: [{ type: 'figure', caption, child: { type: 'image', src: './a.png' } }] }, HUGO);
  const callout = (title) => toMarkdown({ blocks: [{ type: 'callout', tone: 'warning', title, content: text('body') }] }, HUGO);
  assert.equal(figure('`\\\\\\x'), '{{< figure src="./a.png" caption="`\\\\\\x" >}}\n');
  assert.equal(figure('`x\\\\\\'), '{{< figure src="./a.png" caption="`x" >}}\n');
  assert.equal(callout('a\\\\\\"`b\\\\`'), '{{< notice warning "a\\"`b`" >}}\n\nbody\n\n{{< /notice >}}\n');
  const run = '\\'.repeat(n);
  assert.equal(underBudget(250, () => figure(`\`${run}x`)), `{{< figure src="./a.png" caption="\`${run}x" >}}\n`);
  assert.equal(underBudget(250, () => figure(`\`x${run}`)), '{{< figure src="./a.png" caption="`x" >}}\n');
  assert.equal(underBudget(250, () => callout(`a${run}"\`b${run}c${run}\``)), `{{< notice warning "a\\"\`b${run}c\`" >}}\n\nbody\n\n{{< /notice >}}\n`);
});

test('hugoHighlight given a String object holding a long run of line breaks writes it in linear time; another source keeps its replace and its TypeError', () => {
  // A String object's built-in replace ran /\n+$/ too, a square in the run.
  const n = 100_000;
  const ctx = { options: { hugoHighlight: true } };
  const shown = (source) => hugoHighlight({ filename: 'a.js' }, ctx, source, 'js').replace(/[̀-ͯ]/g, '');
  assert.equal(shown(new String('x\n\ny\n\n')), '{{< highlight js "title=a.js" >}}\nx\n\ny\n{{< /highlight >}}');
  const md = underBudget(250, () => shown(new String(`x${'\n'.repeat(n)}y${'\n'.repeat(n)}`)));
  assert.equal(md, `{{< highlight js "title=a.js" >}}\nx${'\n'.repeat(n)}y\n{{< /highlight >}}`);
  // A replace of its own is called once, on the source, with the same regex and replacement.
  const calls = [];
  const own = { replace(...args) { calls.push([this === own, ...args.map(String)]); return 'own'; }, toString: () => 'own' };
  assert.equal(shown(own), '{{< highlight js "title=a.js" >}}\nown\n{{< /highlight >}}');
  assert.deepEqual(calls, [[true, '/\\n+$/', '']]);
  assert.throws(() => shown(5), { name: 'TypeError', message: 'source.replace is not a function' });
  assert.throws(() => shown(null), { name: 'TypeError', message: "Cannot read properties of null (reading 'replace')" });
});
