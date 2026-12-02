// toMarkdown's flavor 'hugo' writes a Hugo content page: +++ TOML front matter, figures, players and
// callouts as shortcodes, doc links as {{< ref >}}; and fromMarkdown reads the page back as the same blocks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from '../cli/index.js';
import { fromMarkdown, readMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const HUGO = { flavor: 'hugo' };

const BLOCKS = [
  { type: 'heading', level: 2, content: [t('Upgrade')] },
  { type: 'paragraph', content: [t('Read '), { type: 'link', href: './other.json', children: [t('the other doc')] }, t(' first.')] },
  { type: 'figure', child: { type: 'image', src: './board.png', alt: 'The board' }, caption: 'The new board' },
  { type: 'embed', target: 'https://www.youtube.com/embed/w7Ft2ymGmfc' },
  { type: 'figure', child: { type: 'embed', target: 'https://player.vimeo.com/video/76979871' }, caption: 'Demo' },
  { type: 'callout', tone: 'warning', title: 'Back up', content: [t('Copy the folder first.')], slots: { body: [p('Then run the upgrade.')] } },
  { type: 'code', value: 'npm i', lang: 'sh' },
];
const DOC = { title: 'Release notes', meta: { date: '2026-12-01', draft: false, tags: ['release', 'hugo'], weight: 10 }, blocks: BLOCKS };

test('a figure, players, a warning callout, a link to ./other.json and meta.tags are Hugo shortcodes under +++ TOML front matter', () => {
  const md = toMarkdown(DOC, HUGO);
  assert.ok(md.startsWith('+++\ntitle = "Release notes"\ndate = 2026-12-01\ndraft = false\ntags = ["release", "hugo"]\nweight = 10\n+++\n'), md);
  assert.ok(md.includes('Read [the other doc]({{< ref "other.md" >}}) first.'), md);
  assert.ok(md.includes('\n{{< figure src="./board.png" alt="The board" caption="The new board" >}}\n'), md);
  assert.ok(md.includes('\n{{< youtube w7Ft2ymGmfc >}}\n'), md);
  assert.ok(md.includes('\n{{< vimeo 76979871 title="Demo" >}}\n'), md);
  assert.ok(md.includes('\n{{< notice warning "Back up" >}}\nCopy the folder first.\n\nThen run the upgrade.\n\n{{< /notice >}}\n'), md);
  assert.ok(md.includes('\n```sh\nnpm i\n```\n'), md);
});

test('the page reads back as the same blocks, its front matter as the title and meta', () => {
  const md = toMarkdown(DOC, HUGO);
  assert.deepEqual(fromMarkdown(md), BLOCKS);
  assert.deepEqual(readMarkdown(md).front.keys, { title: 'Release notes', date: '2026-12-01', draft: false, tags: ['release', 'hugo'], weight: 10, frontMatterForm: 'toml' });
  const yaml = toMarkdown(DOC, { ...HUGO, hugo: { frontMatter: 'yaml' } });
  assert.ok(yaml.startsWith('---\ntitle: Release notes\n'), yaml);
  assert.deepEqual(fromMarkdown(yaml), BLOCKS);
});

test('a YouTube video block is its shortcode, read back as the embed of its player', () => {
  const md = toMarkdown([{ type: 'video', src: 'https://youtu.be/w7Ft2ymGmfc' }], HUGO);
  assert.equal(md, '{{< youtube w7Ft2ymGmfc >}}\n');
  assert.deepEqual(fromMarkdown(md), [{ type: 'embed', target: 'https://www.youtube.com/embed/w7Ft2ymGmfc' }]);
});

test('hugo.callouts names the shortcode, its type the tone in the words that theme knows', () => {
  const danger = { type: 'callout', tone: 'danger', content: [t('Stop.')] };
  assert.equal(toMarkdown([danger], { ...HUGO, hugo: { callouts: 'hint' } }), '{{< hint danger >}}\nStop.\n\n{{< /hint >}}\n');
  assert.deepEqual(fromMarkdown(toMarkdown([danger], { ...HUGO, hugo: { callouts: 'admonition' } })), [danger]);
  assert.equal(toMarkdown([{ ...danger, tone: 'success' }], HUGO), '{{< notice tip >}}\nStop.\n\n{{< /notice >}}\n');
});

test('a code block with a filename is a highlight shortcode only when hugo.highlight asks', () => {
  const code = [{ type: 'code', value: 'let a = 1', lang: 'js', filename: 'a.js' }];
  assert.equal(toMarkdown(code, { ...HUGO, hugo: { highlight: true } }), '{{< highlight js "title=a.js" >}}\nlet a = 1\n{{< /highlight >}}\n');
  assert.equal(toMarkdown(code, HUGO), '```js\nlet a = 1\n```\n');
});

test('a doc with no title or meta opens with no front matter; a link that is no .json stays as it is', () => {
  const doc = [{ type: 'paragraph', content: [{ type: 'link', href: '../b/#options', children: [t('options')] }] }];
  assert.equal(toMarkdown(doc, HUGO), '[options](../b/#options)\n');
});

test('another flavor, a bad hugo option, hugo without the flavor and round-trip mode are TypeErrors', () => {
  assert.throws(() => toMarkdown([], { flavor: 'jekyll' }), TypeError);
  assert.throws(() => toMarkdown([], { ...HUGO, hugo: { callouts: 'box' } }), TypeError);
  assert.throws(() => toMarkdown([], { ...HUGO, hugo: { frontMatter: 'json' } }), TypeError);
  assert.throws(() => toMarkdown([], { hugo: {} }), TypeError);
  assert.throws(() => toMarkdown([], { ...HUGO, mode: 'round-trip' }), TypeError);
});

test('render --format markdown --flavor hugo writes the same page', async () => {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (s) => void (r.stdout += s), stderr: (s) => void (r.stderr += s), readStdin: async () => JSON.stringify(DOC), stdinIsTTY: false };
  const status = await main(['render', '--format', 'markdown', '--flavor', 'hugo'], io);
  assert.equal(status, 0, r.stderr);
  assert.equal(r.stdout, toMarkdown(DOC, HUGO));
  assert.equal(await main(['render', '--format', 'text', '--flavor', 'hugo'], io), 2);
});
