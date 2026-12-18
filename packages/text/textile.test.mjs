// toTextile writes a doc as Textile for Redmine and older wikis: h1. to h6. headings with (#id),
// nested * and # lists, ☐ and ☒ checklists, |_. head| tables, bc. or <pre><code class="lang">, bq.
// quotes, a callout as its bold label over its body, !src(alt)! images, --- and the notes as fnN.
// paragraphs at the end. Every markup character of the doc's text is a character reference.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toTextile } from './index.js';
import { fromTextile } from './textile-import.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, value, id) => ({ type: 'heading', level, ...(id ? { id } : {}), content: [t(value)] });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

test('a runbook with headings and an id, a nested list, a checklist, a table, code, a quote, a warning, an image and a footnote writes the expected Textile', () => {
  const doc = {
    title: 'Release runbook',
    blocks: [
      h(1, 'Deploy', 'deploy'),
      p(t('Run '), t('make ship', ['code']), t(' with '), t('care', ['bold']), t(', see '), t('the docs', link('https://example.com/docs')), t(' and '), t('setup', link('#setup')), t('.')),
      h(2, 'Steps'),
      { type: 'list', ordered: true, items: [{ content: [t('Build')], children: [{ type: 'list', items: [[t('lint')], [t('test')]] }] }, [t('Ship')]] },
      { type: 'list', task: true, items: [{ content: [t('Back up')], checked: true }, { content: [t('Tell the team')] }] },
      { type: 'table', head: [[t('Env')], [t('Host')]], rows: [[[t('prod')], [t('')]]] },
      { type: 'code', lang: 'py', value: 'print("shipped")\n' },
      { type: 'code', value: 'make ship\nmake check' },
      { type: 'blockquote', content: [t('Ship small.')], cite: 'The team' },
      { type: 'callout', tone: 'warning', title: 'Back up first', content: [t('Copy the folder')], slots: { body: [{ type: 'list', items: [[t('the photos')]] }] } },
      { type: 'image', src: 'https://example.com/a b.png', alt: 'A chart (by week)' },
      { type: 'divider' },
      p(t('Tested on Friday[1].')),
      { type: 'footnote', notes: [{ text: 'By the release crew.' }] },
    ],
  };
  assert.equal(
    toTextile(doc),
    [
      '*Release runbook*',
      'h1(#deploy). Deploy',
      'Run @make ship@ with *care*, see "the docs":https://example.com/docs and "setup":#setup.',
      'h2. Steps',
      '# Build\n#* lint\n#* test\n# Ship',
      '* ☒ Back up\n* ☐ Tell the team',
      '|_. Env|_. Host|\n|prod| |',
      '<pre><code class="py">print("shipped")</code></pre>',
      'bc. make ship\nmake check',
      'bq. Ship small.\n— The team',
      '*Warning — Back up first*\n\nCopy the folder\n\n* the photos',
      '!https://example.com/a%20b.png(A chart &#40;by week&#41;)!',
      '---',
      'Tested on Friday[1].',
      'fn1. By the release crew.',
    ].join('\n\n') + '\n',
  );
});

test('a callout with no title is its label, code with blank lines a <pre>, code holding </pre> a bc., and an equation its TeX as code', () => {
  assert.equal(toTextile([{ type: 'callout', tone: 'danger', content: [t('Mind the gap')] }]), '*Danger*\n\nMind the gap\n');
  assert.equal(toTextile([{ type: 'code', value: 'a\n\nb' }]), '<pre>a\n\nb</pre>\n');
  assert.equal(toTextile([{ type: 'code', lang: 'html', value: '<pre>x</pre>' }]), 'bc. <pre>x</pre>\n');
  assert.equal(toTextile([{ type: 'equation', tex: 'x^2', display: true }]), 'bc. x^2\n');
  assert.equal(toTextile([{ type: 'equation', tex: 'x^2' }]), '@x^2@\n');
});

test('code that opens with a blank line keeps it: <pre> drops the one newline after its tag, so the writer puts one more there', () => {
  assert.equal(toTextile([{ type: 'code', lang: 'js', value: '\nlet a = 1;' }]), '<pre><code class="js">\n\nlet a = 1;</code></pre>\n');
  assert.equal(toTextile([{ type: 'code', value: '\n  x' }]), '<pre>\n\n  x</pre>\n');
  for (const [value, lang] of [['\nlet a = 1;', 'js'], ['\n\nx\n\ny', ''], ['\n  x', ''], ['  x', ''], ['a\n\nb', 'py']]) {
    const block = { type: 'code', value, ...(lang ? { lang } : {}) };
    assert.deepEqual(fromTextile(toTextile([block])).doc.blocks, [block], JSON.stringify(value));
  }
});

test('text holding *stars*, "quotes":x, a line opening with h1. and the other markup is escaped, in text, cells, titles, alts and link words', () => {
  const out = toTextile([
    p(t('*stars*, "quotes":x and @at@ 50% |a| !b! [c] {d} ^e^ ~f~ +g+ -h- _i_ <b> & ==j== ABC(def) (c)')),
    p(t('h1. not a heading\n# not a list\nbq. not a quote')),
    { type: 'table', head: [[t('|a|')]], rows: [[[t('*b*')]]] },
    { type: 'callout', tone: 'info', title: 'a*b*', content: [t('x')] },
    { type: 'image', src: 'https://example.com/i.png', alt: 'a!b(c)' },
    p(t('say "hi"', link('https://example.com/?q="x"'))),
  ]);
  const [text, lines, table, label, body, image, linked] = out.trimEnd().split('\n\n');
  assert.equal(text, '&#42;stars&#42;, &#34;quotes&#34;:x and &#64;at&#64; 50&#37; &#124;a&#124; &#33;b&#33; &#91;c&#93; &#123;d&#125; &#94;e&#94; &#126;f&#126; &#43;g&#43; &#45;h&#45; &#95;i&#95; &lt;b&gt; &amp; &#61;=j&#61;= ABC&#40;def) &#40;c)');
  assert.equal(lines, 'p. h1. not a heading\n&#35; not a list\nbq. not a quote');
  assert.equal(table, '|_. &#124;a&#124;|\n|&#42;b&#42;|');
  assert.deepEqual([label, body], ['*Info — a&#42;b&#42;*', 'x']);
  assert.equal(image, '!https://example.com/i.png(a&#33;b&#40;c&#41;)!');
  assert.equal(linked, '"say &#34;hi&#34;":https://example.com/?q=%22x%22');
  // A web address in text stays as written, so Redmine links it; a [n] naming no note is text.
  assert.equal(toTextile([p(t('see https://example.com/a_b-c now'))]), 'see https://example.com/a_b-c now\n');
  assert.equal(toTextile([p(t('x[2] y'))]), 'x&#91;2&#93; y\n');
  // Link words ending in a (group) have its ( as a reference, else Textile reads the group as the title.
  assert.equal(toTextile([p(t('words (aside)', link('https://example.com/')), t(' and '), t('f(x)', link('https://example.com/f')))]), '"words &#40;aside)":https://example.com/ and "f&#40;x)":https://example.com/f\n');
  assert.equal(toTextile([p(t('a (b) c', link('https://example.com/')), t(' (aside)'))]), '"a (b) c":https://example.com/ (aside)\n');
  // An effect touching a word goes in [ ], as Textile asks.
  assert.equal(toTextile([p(t('un'), t('done', ['bold']), t('!'))]), 'un[*done*]&#33;\n');
});

test('a link with text right after it, :ab or .,b or (x) or &, goes in [ ] and reads back with that text after it, not in its address', () => {
  const go = { type: 'link', href: 'https://example.com/a', children: [t('go')] };
  for (const after of [':ab', '.,b', '?x', '(x)', '&b', "'s"]) {
    const doc = { blocks: [p(t('see '), go, t(`${after} now`))] };
    const out = toTextile(doc);
    assert.equal(out, `see ["go":https://example.com/a]${after.replace('&', '&amp;')} now\n`, after);
    assert.deepEqual(fromTextile(out).doc.blocks, doc.blocks, after);
  }
  // Stops and then a space, or the end, stay out of [ ]: import cuts those from the address's end.
  for (const after of ['', '.', ', b', '.)', '?']) {
    const doc = { blocks: [p(t('see '), go, ...(after ? [t(after)] : []))] };
    const out = toTextile(doc);
    assert.equal(out, `see "go":https://example.com/a${after}\n`, after);
    assert.deepEqual(fromTextile(out).doc.blocks, doc.blocks, after);
  }
});

test('a link whose address ends in a stop import cuts, as https://example.com/a. does, goes in [ ] and reads back whole', () => {
  for (const href of ['https://example.com/a.', "https://example.com/a'", 'https://example.com/a?', 'https://example.com/a:']) {
    const go = { type: 'link', href, children: [t('go')] };
    for (const after of ["' now", ' now', '.', '']) {
      const doc = { blocks: [p(t('see '), go, ...(after ? [t(after)] : []))] };
      const out = toTextile(doc);
      assert.equal(out, `see ["go":${href}]${after}\n`, `${href} then ${after}`);
      assert.deepEqual(fromTextile(out).doc.blocks, doc.blocks, `${href} then ${after}`);
    }
  }
});

test('a 2 MB doc of markup, headings, lists and footnote markers is written in under 1 s of CPU', () => {
  const evil = '*a* {b} |c| [d] _e_ -f- "g":h @i@ h1. # ';
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 200) {
    blocks.push(h((i % 6) + 1, `${evil}${i}`), p(t(`${evil.repeat(3)} w${i}[1]`)), { type: 'list', items: [[t(`${evil}${i}`)]] });
  }
  blocks.push({ type: 'footnote', notes: [{ text: evil }] });
  const out = underBudget(1000, () => toTextile(blocks));
  assert.equal(out.match(/^h[1-6]\. /gm).length, (blocks.length - 1) / 3);
  assert.equal(out.match(/w\d+\[1\]/g).length, (blocks.length - 1) / 3, 'each marker naming the note is kept, so Redmine links it');
  assert.ok(!/[*{}|[\]_"!@%^~+-]/.test(out.replace(/^(?:h[1-6]\. |\* |fn1\. )/gm, '').replace(/\[1\]/g, '')), 'every markup character of the text is escaped');
});

test('code, a displayed equation, a diff or a code tab holding a long run of line ends is written in linear time', () => {
  // /\n+$/ tried every run of line ends inside the code and failed at the first other character: 100,000 took
  // seconds. The run stays as written, the ones at the end go, and a \u0001 after them goes only after that.
  const run = '\n'.repeat(100_000);
  const code = (value, lang) => [{ type: 'code', code: value, ...(lang ? { lang } : {}) }];
  assert.equal(underBudget(250, () => toTextile(code(`${run}x`))), `<pre>\n${run}x</pre>\n`);
  assert.equal(underBudget(250, () => toTextile(code(`x${run}\r`, 'js'))), `<pre><code class="js">x${run}\r</code></pre>\n`);
  assert.equal(underBudget(250, () => toTextile(code(`x${run}\u0001`))), `<pre>x${run}</pre>\n`);
  assert.equal(underBudget(250, () => toTextile(code(`x${run} y${run}`))), `<pre>x${run} y</pre>\n`);
  assert.equal(underBudget(250, () => toTextile([{ type: 'equation', tex: `x${run}y`, display: true }])), `<pre>x${run}y</pre>\n`);
  assert.equal(underBudget(250, () => toTextile([{ type: 'diff', diff: `-a${run}+b` }])), `<pre><code class="diff">-a${run}+b</code></pre>\n`);
  assert.equal(underBudget(250, () => toTextile([{ type: 'code-tabs', tabs: [{ label: 'a', code: `x${run}y`, language: 'sh' }] }])), `*a*\n\n<pre><code class="sh">x${run}y</code></pre>\n`);
  // Short and empty sources come out as before.
  assert.equal(toTextile(code('')), '');
  assert.equal(toTextile(code('\n\n')), '');
  assert.equal(toTextile(code('x\n\n')), 'bc. x\n');
  assert.equal(toTextile(code('x\r\n')), 'bc. x\n');
  assert.equal(toTextile(code('\u2028x\u2029\n')), '<pre>\u2028x\u2029</pre>\n');
});

const para = (value) => [{ type: 'paragraph', content: [t(value)] }];
const item = (value) => [{ type: 'list', items: [{ content: [t('item')], children: para(value) }] }];

test('a paragraph opening with fn and a long run of digits is written in linear time', () => {
  // SIGNATURE's fn\d+ handed the digits back and forth with the [^\s.]* after it when no dot followed: 50,000
  // took over a second. A line that opens a block still opens with p.
  const digits = '1'.repeat(50_000);
  assert.equal(underBudget(250, () => toTextile(para(`fn${digits}`))), `fn${digits}\n`);
  assert.equal(underBudget(250, () => toTextile(para(`fn${digits}\rx`))), `fn${digits}\rx\n`);
  assert.equal(underBudget(250, () => toTextile(para(`fn${digits}. x`))), `p. fn${digits}. x\n`);
  assert.equal(toTextile(para('fn1. x')), 'p. fn1. x\n');
  assert.equal(toTextile(para('fn12x.. y')), 'p. fn12x.. y\n');
  assert.equal(toTextile(para('fn. x')), 'fn. x\n');
});

test('a list item holding a long word is written in linear time', () => {
  // BLOCKISH's [a-z]+\d* split a long word every way against the [^\s.]* after it when no dot followed: 50,000
  // took over a second. A block that opens with a signature still goes under the list.
  const word = 'a'.repeat(50_000);
  const digits = '1'.repeat(50_000);
  assert.equal(underBudget(250, () => toTextile(item(word))), `* item ${word}\n`);
  assert.equal(underBudget(250, () => toTextile(item(`a${digits}x`))), `* item a${digits}x\n`);
  assert.equal(underBudget(250, () => toTextile(item(`${word}. b`))), `* item\n\n${word}. b\n`);
  assert.equal(toTextile(item('ab1. c')), '* item\n\nab1. c\n');
  assert.equal(toTextile(item('ab1 c')), '* item ab1 c\n');
});
