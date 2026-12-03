// toMarkdown's flavor: 'gitlab' writes GitLab's own forms: [[_TOC_]] for a toc, > [!type] Title
// alerts, ```math and $`…`$ maths, <details> expandables; the import reads the callout, maths and
// expandable back, the doc's words stay words, and a hostile doc stays quick.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';
import { textOptions } from '../cli/render-options.js';

const p = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const DOC = [
  { type: 'toc', items: [{ text: 'Install', level: 2, anchor: 'install' }] },
  { type: 'heading', level: 2, content: [{ type: 'text', value: 'Install' }] },
  { type: 'callout', tone: 'warning', title: 'Back up first', content: [{ type: 'text', value: 'It wipes the disk.' }] },
  { type: 'equation', tex: 'a^2 + b^2', display: false },
  { type: 'equation', tex: '\\int_0^1 x\\,dx', display: true },
  { type: 'expandable', summary: 'More detail', blocks: [p('Hidden words.')] },
];
const gitlab = (doc) => toMarkdown(doc, { flavor: 'gitlab' });
const words = (v) => JSON.stringify(v);
// Every text value under `v`, in order.
const textOf = (v) => (Array.isArray(v) ? v.map(textOf).join('') : v && typeof v === 'object' ? (typeof v.value === 'string' ? v.value : textOf(v.content ?? v.children ?? [])) : '');

test('a toc, a titled callout, both maths and an expandable are written in GitLab forms', () => {
  const md = gitlab(DOC);
  assert.match(md, /^\[\[_TOC_\]\]$/m);
  assert.match(md, /^> \[!warning\] Back up first\n> It wipes the disk\.$/m);
  assert.match(md, /^\$`a\^2 \+ b\^2`\$$/m);
  assert.match(md, /^```math\n\\int_0\^1 x\\,dx\n```$/m);
  assert.match(md, /^<details>\n<summary>More detail<\/summary>\n\nHidden words\.\n\n<\/details>$/m);
  assert.doesNotMatch(md, /- \[Install\]/, 'GitLab lists the headings itself');
});

test('each tone is one of GitLab\'s five alert types', () => {
  const type = (tone) => /\[!(\w+)\]/.exec(gitlab([{ type: 'callout', tone, content: [{ type: 'text', value: 'x' }] }]))[1];
  assert.deepEqual(['info', 'success', 'warning', 'danger', 'loss', 'neutral', 'peace', 'important', 'tip'].map(type), ['note', 'tip', 'warning', 'caution', 'caution', 'note', 'note', 'important', 'tip']);
});

test('the import reads the callout, the maths and the expandable back', () => {
  const back = fromMarkdown(gitlab(DOC.slice(2)));
  assert.deepEqual(back.map((b) => b.type), ['callout', 'equation', 'equation', 'expandable']);
  assert.equal(back[0].tone, 'warning');
  assert.match(words(back[0]), /Back up first/);
  assert.match(words(back[0]), /It wipes the disk\./);
  assert.deepEqual([back[1].tex, back[1].display === true], ['a^2 + b^2', false]);
  assert.deepEqual([back[2].tex, back[2].display], ['\\int_0^1 x\\,dx', true]);
  assert.equal(back[3].summary, 'More detail');
  assert.match(words(back[3]), /Hidden words\./);
});

test('a summary holding </details> and markup is escaped, and reads back as written', () => {
  const summary = 'a </details> <b>b</b> & "c" $x$';
  const md = gitlab([{ type: 'expandable', summary, blocks: [p('Body.')] }, p('After.')]);
  assert.equal(md.match(/<\/details>/g).length, 1, md);
  assert.match(md, /<summary>a &lt;\/details&gt; &lt;b&gt;b&lt;\/b&gt; &amp; &quot;c&quot; &#36;x&#36;<\/summary>/);
  const back = fromMarkdown(md);
  assert.deepEqual(back.map((b) => b.type), ['expandable', 'paragraph']);
  assert.equal(back[0].summary, summary);
});

test('words GitLab would read as maths, a reference or its contents marker stay words', () => {
  const hostile = '$x$ and $$y$$ @user #12 !3 %v1 &4 [[_TOC_]] [~] <script>x</script> *a* mail a@b issue#5';
  const md = gitlab([p(hostile), { type: 'callout', tone: 'info', title: `@team ${hostile}`, content: [{ type: 'text', value: hostile }] }]);
  for (const bare of [/(?<!\\)\$x/, /(?<!\\)@user/, /(?<!\\)#12/, /(?<!\\)!3/, /(?<!\\)%v1/, /(?<!\\)&4/, /(?<!\\)\[\[_TOC_/, /(?<!\\)<script>/]) assert.doesNotMatch(md, bare, md);
  assert.match(md, /a@b issue#5/, 'mid-word sigils are left as typed');
  const back = fromMarkdown(md);
  assert.deepEqual(back.map((b) => b.type), ['paragraph', 'callout']);
  assert.equal(textOf(back[0].content), hostile);
  assert.match(words(back[1]), /@team \$x\$ and \$\$y\$\$ @user #12/);
});

test('a 2 MB hostile doc finishes under 1 s', () => {
  const line = '$x$ @user #12 </details> [[_TOC_]] <script>*a*</script> & ';
  const blocks = [];
  let size = 0;
  for (let i = 0; size < 2 * 1024 * 1024; i++) {
    const text = line.repeat(20);
    size += text.length * 2;
    blocks.push(i % 3 === 0 ? { type: 'expandable', summary: text, blocks: [p(text)] } : { type: 'callout', tone: 'danger', title: text.slice(0, 80), content: [{ type: 'text', value: text }] });
  }
  const start = performance.now();
  const md = gitlab(blocks);
  const took = performance.now() - start;
  assert.ok(JSON.stringify(blocks).length > 2 * 1024 * 1024);
  assert.ok(md.length > 1024 * 1024);
  assert.ok(took < 1000, `took ${Math.round(took)} ms`);
});

test('the flavor is checked, round-trip mode refuses it, and render --flavor gitlab passes it on', () => {
  assert.throws(() => toMarkdown(DOC, { flavor: 'gitlab', callouts: 'github' }), /writes its own callouts/);
  assert.throws(() => toMarkdown(DOC, { flavor: 'gitlab', mode: 'round-trip' }), /round-trip mode cannot take flavor: 'gitlab'/);
  assert.throws(() => toMarkdown(DOC, { flavor: 'gitlub' }), /'hugo', 'obsidian' or 'gitlab'/);
  assert.deepEqual(textOptions({ flavor: 'gitlab' }, 'markdown'), { options: { flavor: 'gitlab' } });
  assert.match(textOptions({ flavor: 'gitlub' }, 'markdown').error, /hugo, obsidian or gitlab/);
});
