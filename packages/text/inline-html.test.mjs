// Inline HTML in a paragraph or table cell reads as its Markdown form: <a href> a link, <b> and
// <strong> strong, <i> and <em> em, <del>, <s> and <strike> strikethrough, <code> code. A refused
// or missing href, or a tag never closed in its inline run, keeps the words alone, as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import MarkdownIt from 'markdown-it';
import { parseFragment } from 'parse5';
import { fitsBudget, underBudget, withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { growthOver } from '../../scripts/lib/growth-ratio.mjs';
import { threadCpu, threadMicrosSince } from '../../scripts/lib/thread-cpu.mjs';
import { parser } from './from-markdown-inline.js';
import { seeded } from './import-work-cases.mjs';
import { fromMarkdown, readMarkdown } from './index.js';
import { escapedTagEnd } from './raw-html-scanner.js';

const t = (value) => ({ type: 'text', value });
const code = (value) => ({ type: 'code', value });
const linked = (href, value) => ({ type: 'link', href, children: [t(value)] });
// A <script> or <style> opened in a link's label reads as a browser's does: where the browser's
// markdown-it takes the close into a code span, the raw text runs to the end, and only the words
// before the tag show.
const rawToEnd = (href) => [linked(href, 'a')];
const openTag = (name, attributes = '') => `<${name}${attributes}>`;
const closeTag = (name, whitespace = '') => openTag(`/${name}`, whitespace);
const htmlComment = (value) => openTag(`!-- ${value} --`);
const htmlTags = ['script', 'style', 'textarea', 'title', 'pre'];
// Whether a tag left open hides the blocks after it, as a browser's raw text does (#3109).
const hidesNext = (tag) => tag === 'script' || tag === 'style';
const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};
const content = (md) => {
  const [block] = read(md);
  assert.equal(block.type, 'paragraph', md);
  return block.content;
};
// The words a browser shows for md (markdown-it, then parse5), and those the import keeps.
const browserWords = (md) => {
  const words = [];
  const walk = (node) => {
    if (node.nodeName === '#text') words.push(...(node.value.match(/[\p{L}\p{N}]+/gu) ?? []));
    else if (node.tagName === 'img') words.push(...((node.attrs.find((a) => a.name === 'alt')?.value ?? '').match(/[\p{L}\p{N}]+/gu) ?? []));
    else if (node.tagName !== 'script' && node.tagName !== 'style') for (const child of node.childNodes ?? []) walk(child);
  };
  walk(parseFragment(browserMarkdown.render(md)));
  return words.join(' ');
};
const importWords = (nodes) => JSON.stringify(nodes).match(/"(?:value|alt)":"((?:[^"\\]|\\.)*)"/g)?.map((v) => JSON.parse(v.slice(v.indexOf(':') + 1)).match(/[\p{L}\p{N}]+/gu) ?? []).flat().join(' ') ?? '';
// A source whose raw text a code span runs past its close (#F): the import shows the words a browser does.
const readsAsBrowser = (md) => assert.equal(importWords(read(md)), browserWords(md), md);
// The alt of the first image a browser shows for md (markdown-it, then parse5). An alt that holds
// HTML is that alt (#3109): an attribute shows its HTML as written.
const browserMarkdown = new MarkdownIt({ html: true });
const shownAlt = (md) => {
  const find = (node) => node.tagName === 'img' ? node.attrs.find((a) => a.name === 'alt')?.value : (node.childNodes ?? []).reduce((found, child) => found ?? find(child), undefined);
  return find(parseFragment(browserMarkdown.render(md)));
};

test('<a href> is a link, as [docs](url) is', () => {
  const link = { type: 'link', href: 'https://x.org/docs', children: [t('the docs')] };
  assert.deepEqual(content('See <a href="https://x.org/docs">the docs</a>.'), [t('See '), link, t('.')]);
  assert.deepEqual(content('See <A class="x" HREF=\'https://x.org/docs\'>the docs</A>.'), [t('See '), link, t('.')]);
  assert.deepEqual(content('<a href="https://x.org?a=1&amp;b=2">q</a>'), [{ type: 'link', href: 'https://x.org?a=1&b=2', children: [t('q')] }]);
  assert.deepEqual(content('<a href="https://x.org">docs</a>'), content('[docs](https://x.org)'));
});

test('a refused or missing href keeps the words alone', () => {
  assert.deepEqual(content('<a href="javascript:x">y</a>'), [t('y')]);
  assert.deepEqual(content('<a name="top">y</a> z'), [t('y z')]);
});

test('each mark tag gives the node its Markdown form gives', () => {
  for (const [tag, type] of [['b', 'strong'], ['strong', 'strong'], ['i', 'em'], ['em', 'em'], ['del', 'strikethrough'], ['s', 'strikethrough'], ['strike', 'strikethrough']])
    assert.deepEqual(content(`a <${tag}>Note</${tag}> z`), [t('a '), { type, children: [t('Note')] }, t(' z')], tag);
  assert.deepEqual(content('Run <code>npm ci</code> first'), [t('Run '), { type: 'code', value: 'npm ci' }, t(' first')]);
  assert.deepEqual(content('Run <code>npm ci</code> first'), content('Run `npm ci` first'));
});

test('nesting pairs by depth, and a tag never closed in its run keeps the text', () => {
  assert.deepEqual(content('<b><i>x</i></b>'), [{ type: 'strong', children: [{ type: 'em', children: [t('x')] }] }]);
  assert.deepEqual(content('<b>a <b>b</b> c</b>'), [{ type: 'strong', children: [t('a '), { type: 'strong', children: [t('b')] }, t(' c')] }]);
  assert.deepEqual(content('<b>bold never closed'), [t('bold never closed')]);
  assert.deepEqual(content('<b><i>x</b> y'), [{ type: 'strong', children: [t('x')] }, t(' y')]);
  assert.deepEqual(content('a</b> z'), [t('a z')]);
  // Closed in another paragraph: neither pairs.
  assert.deepEqual(read('<b>one\n\ntwo</b>'), [{ type: 'paragraph', content: [t('one')] }, { type: 'paragraph', content: [t('two')] }]);
  // A tag in a raw <script> pairs with nothing; its text stays skipped.
  assert.deepEqual(content('a <script><b></script> b</b> z'), [t('a  b z')]);
});

test('nested links in inline HTML drop the inner link href and title, keeping only the outer link', () => {
  const outer = { type: 'link', href: '/outer', title: 'Outer', children: [t('word')] };
  assert.deepEqual(content('<a href="/outer" title="Outer"><a href="/inner" title="Inner">word</a></a>'), [outer]);
  assert.deepEqual(content('<a href="/outer" title="Outer"><b><a href="/inner" title="Inner">word</a></b></a>'), [
    { type: 'link', href: '/outer', title: 'Outer', children: [{ type: 'strong', children: [t('word')] }] },
  ]);
  assert.deepEqual(content('<a href="/outer" title="Outer">[word](/inner "Inner")</a>'), [outer]);
  assert.deepEqual(content('[<a href="/inner" title="Inner">word</a>](/outer "Outer")'), [outer]);
  assert.deepEqual(content('<a href="javascript:alert(1)" title="Bad"><a href="/inner" title="Good">word</a></a>'), [
    { type: 'link', href: '/inner', title: 'Good', children: [t('word')] },
  ]);
});

test('inline HTML distinguishes raw-text tags and breaks from similarly named tags', () => {
  assert.deepEqual(content('before <script title="a>b">hidden</script> after'), [t('before  after')]);
  assert.deepEqual(content('before <script-data>visible</script-data> after'), [t('before visible after')]);
  assert.deepEqual(content('before<br title="a>b">after'), [t('before\nafter')]);
});

test('a backtick in an inline script or style pairs with a code span past the close, as in a browser', () => {
  for (const raw of ['<script title="a>b">/* ` */</script>', '<script>/* ` */</script>', '<style>/* ` */</style>', '<STYLE>/* ` */</STYLE >']) {
    const source = `before ${raw} after \`code\` tail`;
    // The body's backtick pairs with the code span's, as in the browser's markdown-it: the close is
    // code, and the raw text runs to the end.
    assert.deepEqual(content(source), [t('before ')], source);
    readsAsBrowser(source);
    // Opened in a link's label, the raw text reads as a browser's does: the body's backtick pairs
    // with the code span's, so its close is code and the raw text runs to the end.
    assert.deepEqual(content(`[${source}](/docs)`), [{ type: 'link', href: '/docs', children: [t('before ')] }], source);
    assert.deepEqual(content(`[before ${raw} after](/docs) \`code\` tail`), [{ type: 'link', href: '/docs', children: [t('before ')] }], source);
  }
  assert.deepEqual(content('before `<script>literal</script>` tail'), [t('before '), { type: 'code', value: '<script>literal</script>' }, t(' tail')]);
  // A close in a code span is no close: the raw text the label opens runs to the end.
  assert.deepEqual(content('[before <script>hidden](/docs) `literal </script>` tail'), [{ type: 'link', href: '/docs', children: [t('before ')] }]);
});

test('a backtick in a raw comment or string pairs with code at the closing tag, as in a browser', () => {
  const bodies = [
    '/* ` */', '/* [`] */ a {}', 'a = "`";', "a { content: 'one ` two'; }", 'a { content: "say \\"yes\\" ` now"; }',
    '<span title="raw>text">`',
  ];
  for (const tag of ['script', 'style']) {
    for (const whitespace of ['', '\t']) {
      for (const body of bodies) {
        const raw = `<${tag}>${body}</${tag}${whitespace}>`;
        for (const gap of ['', ' ']) {
          const source = `before ${raw}${gap}\`code\` tail`;
          // The body's backtick takes the close into code, as a browser's markdown-it does.
          assert.deepEqual(content(source), [t('before ')], source);
          readsAsBrowser(source);
          // In a link's label, as a browser reads it: the body's backtick takes the close into code.
          assert.deepEqual(content(`[${source}](/outer)`), [{ type: 'link', href: '/outer', children: [t('before ')] }], source);
        }
      }
    }
  }
  const source = 'before <style>x "quoted" `"</style>"` normal `z`';
  const [line] = parser.parseInline(source, {});
  assert.deepEqual(line.children.filter((token) => token.type === 'code_inline').map((token) => token.content), ['"</style>"', 'z']);
});

test('raw text, HTML comments and tag attributes cannot close link or image labels', () => {
  // As [the HTML, the alt]: an image's alt shows its HTML as written, as a browser's does
  // (#3109), where a browser reads the same image. Where it reads a shorter one, the alt is the
  // words, as before.
  for (const [hidden, alt] of [
    ['<script>const s = `x](/inner)y`;</script>', 'a<script>const s = x](/inner)y;</script> b'],
    ['<script>const s = `x](/inner) `;</script>', 'a<script>const s = x](/inner) ;</script> b'],
    ['<style>p::after { content: `x](/inner)y`; }</style>', 'a<style>p::after { content: x](/inner)y; }</style> b'],
    ['<script>x](/inner)y</script>', 'a b'],
    ['<!-- x](/inner)y -->', 'a<!-- x](/inner)y --> b'],
    ['<span title="x>y](/inner)z"></span>', 'a<span title="x>y](/inner)z"></span> b'],
  ]) {
    const label = `a${hidden} b`;
    const link = { type: 'link', href: '/outer', children: [t('a b')] };
    // A browser reads [a<script>x](/inner) as a link, its raw text running to the close: the words
    // after the close show as the browser's text.
    const shown = hidden === '<script>x](/inner)y</script>';
    assert.deepEqual(content(`[${label}](/outer)`), shown ? [linked('/outer', 'a'), t(' b](/outer)')] : [link], label);
    assert.deepEqual(content(`see ![${label}](/outer)`), [t('see '), linked('/outer', alt)], label);
    assert.deepEqual(content(`[${label}](/outer) \`code\``), shown ? [linked('/outer', 'a'), t(' b](/outer) code')] : [link, t(' '), { type: 'code', value: 'code' }], label);
  }
  // A label that gave no word shows its address, as before.
  assert.deepEqual(content('[<script>](/inner)</script>b](/outer)'), [linked('/outer', '/outer'), t('b](/outer)')]);
});

test('brackets inside a closed raw body leave the enclosing link or image destination intact', () => {
  const definitions = '\n\n[inner]: /inner\n[outer]: /outer';
  for (const tag of ['script', 'style']) {
    for (const whitespace of ['', '\t']) {
      const close = `</${tag}${whitespace}>`;
      for (const inner of ['](/inner) y', '](/inner)', '][inner] y', '] raw words']) {
        const label = `a<${tag}>x${inner}${close} z`;
        // Where a browser reads a link in the label ([a<script>x](/inner)), its raw text runs past
        // that link to the close, and the words after it are the browser's text.
        const browserLink = inner !== '] raw words';
        assert.deepEqual(content(`[${label}](/outer)${definitions}`), browserLink ? [linked('/outer', 'a'), t(' z](/outer)')] : [linked('/outer', 'a z')], label);
        assert.deepEqual(content(`[${label}][outer]${definitions}`), browserLink ? [linked('/outer', 'a'), t(' z]outer')] : [linked('/outer', 'a z')], label);
        assert.deepEqual(read(`![${label}][outer]${definitions}`), [{ type: 'image', src: '/outer', alt: 'a z' }], label);
      }
      assert.deepEqual(content(`[a<${tag}>x](/inner) y${close} **z**](/outer) then </${tag}>`), [linked('/outer', 'a'), t(' z](/outer) then ')]);
      assert.deepEqual(content(`[a<${tag}>x](/inner) y${close} tail`), [linked('/inner', 'a'), t(' tail')]);
      assert.deepEqual(content(`[a<${tag}>x](/inner) y${close} tail](/invalid`), [linked('/inner', 'a'), t(' tail](/invalid')]);
      assert.deepEqual(content(`see ![a<${tag}>x][inner] y${close} tail${definitions}`), [t('see '), linked('/inner', `a<${tag}>x`), t(' y tail')]);
      // In an image's label the raw tag is alt text, so the image ends at the first ']' past the
      // link in it, as a browser's does: the image to /outer, as a link here (#3099).
      assert.deepEqual(content(`![[<${tag}>](/inner) y${close} z](/outer) w](/image)`), [linked('/outer', `<${tag}> y${close} z`), t(' w](/image)')]);
      // A browser reads this image too: its alt shows its HTML as written (#3109).
      assert.deepEqual(read(`![[<${tag}>](/inner) y${close} w](/image)`), [{ type: 'image', src: '/image', alt: `<${tag}> y${close} w` }]);
    }
  }
});

test('a hidden closing bracket cannot turn an otherwise empty raw label into a link or image', () => {
  for (const tag of ['script', 'style']) {
    const raw = `${openTag(tag)}]${closeTag(tag)}`;
    assert.deepEqual(content(`a [${raw}](u) z`), [t('a [](u) z')]);
    assert.deepEqual(content(`a ![${raw}](u) z`), [t('a ![](u) z')]);
    // A browser reads [<script>] as text and its raw text runs past (/inner) to the close.
    assert.deepEqual(content(`[a [${raw}](/inner) z](/outer)`), [linked('/outer', 'a ['), t(' z](/outer)')]);
    // In an image's label it is alt text: its ']' closes the image to /inner, as a browser's (#3099).
    assert.deepEqual(content(`![a [${raw}](/inner) z](/outer)`), [linked('/inner', `a [${raw}`), t(' z](/outer)')]);
  }
});

test('an apparent nested label inside raw HTML leaves the surrounding words intact', () => {
  for (const [tag, body] of [
    ['script', '/*]['], ['script', '//]['], ['script', "']["], ['script', ']/*['],
    ['style', '/*]['], ['script', 'x]['],
  ]) {
    const raw = `${openTag(tag)}${body}${closeTag(tag)}`;
    assert.deepEqual(content(`a [${raw}](u) z tail`), [t('a [](u) z tail')], body);
    assert.deepEqual(content(`a ![${raw}](u) z tail`), [t('a ![](u) z tail')], body);
    assert.deepEqual(content(`[a [${raw}](/inner) z](/outer)`), [linked('/outer', 'a ['), t(' z](/outer)')], body);
    const image = `![a [${raw}](/inner) z](/outer)`;
    assert.deepEqual(read(image), [{ type: 'image', src: '/outer', alt: shownAlt(image) }], body);
  }
  const balanced = `${openTag('script')}[]${closeTag('script')}`;
  assert.deepEqual(content(`a [${balanced}](u) z`), [t('a  z')]);
});

test('literal raw labels preserve neighboring scopes and link syntax', () => {
  const raw = openTag('script') + ']' + closeTag('script');
  assert.deepEqual(content(`[[${raw}](o)](u)`), [t('[[](o)](u)')]);
  assert.deepEqual(content(`[>[${raw}](o)]()`), [t('[>[](o)]()')]);
  assert.deepEqual(content(`[${raw}][r][]\n\n[r]: /r`), [linked('/r', '/r'), t('[]')]);
  assert.deepEqual(content(`p${openTag('script')}*${closeTag('script')}*[${raw}](u)`), [t('p*[](u)')]);
  const loose = openTag('style') + ']' + closeTag('style', '\u00a0');
  assert.deepEqual(content(`a [${loose}](u) z`), [t('a [')]);
  // The raw text runs to the close at the end, as in a browser.
  assert.deepEqual(content(`a [${loose}](u) z${closeTag('style')}`), [t('a ')]);
});

test('literal raw labels preserve syntax through nested empty and unsafe links', () => {
  const raw = '<style>]</style>';
  assert.deepEqual(content(`[[>[${raw}](x)]()`), [t('[[>[](x)]()')]);
  const cases = [[`[[>[${raw}](x)]()]()`, '[[>[](x)]()]()']];
  for (const prefix of ['[[', '[a [']) {
    for (const destination of ['', 'javascript:x']) {
      const suffix = `](${destination})](${destination}) z`;
      cases.push([`q ${prefix}![${raw}](u)/${suffix}`, `q ${prefix}![](u)/${suffix}`]);
    }
  }
  for (const [source, expected] of cases) assert.deepEqual(content(source), [t(expected)], source);
  // In an image's label the raw tag is alt text: the ']' in it closes the nested label, and the
  // image takes the first empty destination, as a browser's does (#3099). With unsafe links the
  // refused links keep their words, as without the raw tag.
  for (const [source, expected] of [
    [`[[>[${raw}](x)]()]()`, `[>[${raw}]()](/image)`],
    [`q [[![${raw}](u)/]()]() z`, `q [![${raw}/]() z](/image)`],
    [`q [a [![${raw}](u)/]()]() z`, `q [a ![${raw}/]() z](/image)`],
    [`q [[![${raw}](u)/](javascript:x)](javascript:x) z`, 'q [![/](javascript:x) z](/image)'],
    [`q [a [![${raw}](u)/](javascript:x)](javascript:x) z`, 'q [a ![/](javascript:x) z](/image)'],
  ]) assert.deepEqual(content(`![${source}](/image)`), [t(expected)], source);
  assert.deepEqual(content('![q [[![x]y](u)/](javascript:x)](javascript:x) z](/image)'), [t('q [![x]y/](javascript:x) z](/image)')]);
});

test('rejected nested links keep the text after an earlier raw opening bracket', () => {
  for (const tag of ['script', 'style']) {
    const opening = openTag(tag) + '[' + closeTag(tag);
    const nested = openTag(tag) + '](u)' + closeTag(tag);
    for (const destination of ['', 'javascript:x']) {
      const ending = `](${destination})`;
      const source = `Intro [a${opening} [${nested}](o)${ending} and this whole sentence **vanishes**.`;
      assert.deepEqual(content(source), [
        t(`Intro [a [](o)${ending} and this whole sentence `), { type: 'strong', children: [t('vanishes')] }, t('.'),
      ], source);
      const label = `[${opening}[${openTag(tag)}]()${closeTag(tag)}](o)${ending}`;
      assert.deepEqual(content(label), [t(`[[](o)${ending}`)], label);
      assert.deepEqual(read(`![${label}](/i)`), [{ type: 'image', src: '/i', alt: shownAlt(`![${label}](/i)`) }], label);
    }
    assert.deepEqual(content(`[a${opening} [${nested}](o)](/ok) tail.`), [linked('/ok', 'a [](o)'), t(' tail.')]);
    assert.deepEqual(content(`[${openTag(tag)}x${closeTag(tag)}[${nested}](o)]()`), [t('[[](o)]()')]);
  }
});

test('raw label recovery preserves empty and unsafe Markdown syntax', () => {
  for (const tag of ['script', 'style']) {
    const raw = openTag(tag) + '][' + closeTag(tag);
    for (const destination of ['', 'javascript:x']) {
      const ending = `(${destination})`;
      assert.deepEqual(content(`a [${raw}]${ending} tail`), [t(`a []${ending} tail`)]);
      assert.deepEqual(content(`a ![${raw}]${ending} tail`), [t(`a ![]${ending} tail`)]);
    }
    for (const innerDestination of ['', 'u']) {
      assert.deepEqual(content(`[![${openTag(tag)}](${innerDestination})[ ${closeTag(tag)}](javascript:x)${closeTag(tag)} tail`), [
        t('[![](javascript:x) tail'),
      ]);
    }
    assert.deepEqual(content(`[[${openTag(tag)}]${closeTag(tag)}]()](/)`), [t('[](/)')]);
    // The raw text a browser's link label opens runs to the close past it, as in a browser.
    assert.deepEqual(content(`![[${openTag(tag)}]()[[${closeTag(tag)}](u)]()`), [t('![]()')]);
  }
});

test('an apparent image inside raw text cannot take the raw closing tag', () => {
  const source = 'a [<style>![</style>[[[<script>][</script>]()</script>][r]]]() tail.';
  // A browser forms that image, its alt holding the close: the style runs to the end (#3099).
  assert.deepEqual(content(source), [t('a [')]);
  assert.equal(importWords(read(source)), browserWords(source));
});

test('raw tags in a rejected label destination stay literal and preserve the suffix', () => {
  assert.deepEqual(content('a [<script>]</script>](<style>) tail.'), [t('a [](<style>) tail.')]);
  assert.deepEqual(content('a ![<style>]</style>](/u "<script>") tail.'), [t('a ![](/u "<script>") tail.')]);
});

test('raw tags in an enclosing link suffix preserve text after a rejected raw label', () => {
  const image = '[![<script>/*][</script>](javascript:)]';
  assert.deepEqual(content(`${image}(<style>)w4x`), [t('w4x')]);
  assert.deepEqual(content(`${image}(u "<style>")w4x`), [t('w4x')]);
  assert.deepEqual(content('[[<script>][</script>]()](/<script>)<style></script>w3x'), [t('[[](/w3x')]);
  assert.deepEqual(content(`a [<script>]</script>](u) z ${image}(<style>)w4x`), [t('a [](u) z w4x')]);
  assert.deepEqual(content('[[![<script>]</script>](javascript:)](<script>)w5x</script>'), [t('[w5x')]);
  // In an image's label the raw tag is alt text: a browser forms the image, and shows its alt (#3099).
  assert.deepEqual(content('![[![<style>]</style>](x)](<style>)w3x</style>'), [t('![<style>]</style>w3x')]);
  assert.deepEqual(content('![[![<style>]</style>](x)](<style>)w3x</style><script>hidden</script>w4x'), [t('![<style>]</style>w3xw4x')]);
});

test('a comment opener in an enclosing link suffix keeps the trailing word', () => {
  const source = '[![<script>/*][</script>](javascript:)]';
  assert.deepEqual(content(`${source}("<!--)w3x-->`), [t('w3x-->')]);
  assert.deepEqual(content(`${source}(u "<!--")w3x-->`), [t('w3x-->')]);
});

test('a comment opener in the suffix of an enclosing label keeps the trailing word (#3099)', () => {
  // A browser reads the ']' after the raw-only label as the enclosing label's,
  // and the suffix as that link's destination or title: what follows shows.
  for (const [source, kept] of [
    ['[[<script>]</script>]("<!--)w3x-->', '[[]("<!--)w3x-->'],
    ['a [x [<style>]</style>]("<!--)w3x-->', 'a [x []("<!--)w3x-->'],
    ['[[<script>]</script>](x "<!--")w3x-->', '[[](x "<!--")w3x-->'],
    // In an image's label the raw tag is alt text: the image forms, as a browser's does.
    ['![[<script>]</script>]("<!--)w3x-->', '[<script>]</script>w3x-->'],
    // An instruction or CDATA section opens there as a comment does.
    ['[[<script>]</script>]("<?)w3x?>', '[[]("<?)w3x?>'],
    ['[[<STYLE>]</STYLE>]("<![CDATA[)w3x]]>', '[[]("<![CDATA[)w3x]]>'],
  ]) {
    assert.deepEqual(content(source), [t(kept)], source);
    assert.match(browserWords(source), /\bw3x$/, source);
  }
  assert.equal(importWords(read('[[<script>]</script>]("<!--)w3x-->')), browserWords('[[<script>]</script>]("<!--)w3x-->'));
  // With no enclosing label, or a link the browser's checks refuse, the
  // suffix is text to a browser, and the comment hides what follows.
  for (const [source, kept] of [
    ['[<script>]</script>]("<!--)w3x-->', '[]("'],
    ['[[<script>]</script>](javascript:"<!--)w3x-->', '[[](javascript:"'],
  ]) {
    assert.deepEqual(content(source), [t(kept)], source);
    assert.doesNotMatch(browserWords(source), /w3x/, source);
  }
});

test('retrying an enclosing link suffix keeps text after an earlier raw opener', () => {
  assert.deepEqual(content('[a [<style>][</style>]() w3x](<style>)'), [t('[a []() w3x](')]);
  assert.deepEqual(content('[[<style>][</style>]()w3x](<style>)'), [t('[[]()w3x](')]);
});

test('a retry closes raw text at a case-insensitive closing tag inside a link label', () => {
  const source = '[[<STYLE>][</style>]()w4x](/<style>)<script></style>';
  assert.deepEqual(content(source), [t('[[w4x](/')]);
  assert.deepEqual(content(source.replace('<STYLE>', '<STYLE>w0x')), [t('[[w4x](/')]);
});

test('a nested raw-only image label keeps the enclosing destination and trailing text', () => {
  // The image's alt shows its HTML as written, as a browser's does (#3109).
  assert.deepEqual(content('[![[<script>/*][</script>]()]()](<script>)w3x</script>'), [t('[<script>/*]</script>w3x')]);
  assert.deepEqual(content('[![[<script>][</script>]()]()](<script>)w7x'), [t('[<script>]</script>w7x')]);
  const unicodeClose = '[![[<script>][</script\u00a0>]()](/img.png)w2x](<style>)w7x</script>w8x';
  assert.deepEqual(content(unicodeClose), [linked('/img.png', '[<script>]</script\u00a0>'), t('w2xw7xw8x')]);
});

test('raw label suffix punctuation preserves words after the enclosing raw close', () => {
  const looseClose = '[<script>*</script\u00a0>hidden[<script>]</script>](*)</script> kept';
  assert.deepEqual(content(looseClose), [t('[ kept')]);
});

test('a raw close inside a mark opened in the raw body ends the raw text, as in a browser (#3100)', () => {
  // markdown-it renders `<script><em></SCRIPT>w3x…</em>`: a browser hides only the opening tag.
  assert.deepEqual(content('[<script>*</SCRIPT>w3x[<style>]</style>](*)</script>'), [t('[w3x[]()')]);
  for (const tag of ['script', 'style']) {
    for (const mark of ['*', '**', '_', '~~']) {
      const source = `w0x <${tag}>${mark}</${tag}>w1x${mark} w2x</${tag}>`;
      assert.deepEqual(content(source), [t('w0x w1x w2x')], source);
    }
  }
});

test('a raw close in the label of a link opened in the raw body ends the raw text, as in a browser (#3107)', () => {
  // markdown-it renders `<style>) [a [<style>]<a href=""></style></a> w4x](`: a
  // browser reads the anchor's opening tag as raw text, so the close ends it.
  const piece = (word) => `[a [<style>][</style>]() ${word}](<style>) `;
  assert.deepEqual(content(piece('w3x') + piece('w4x') + piece('w5x')), [t('[a []() w3x]( w4x]( w5x](')]);
  assert.deepEqual(content('w0x <style>) [b [<style>][</style>]() w4x](/u) w5x'), [t('w0x  w4x](/u) w5x')]);
  // The rest of the label shows as text, and so does what follows as a browser reads it.
  assert.deepEqual(content('w0x <STYLE>[w1x</style>w2x](/u) w3x [w4x](/v) `w5x`'), [
    t('w0x w2x w3x '), linked('/v', 'w4x'), t(' '), { type: 'code', value: 'w5x' },
  ]);
  // Unless a browser provably reads the rest the same, the link is skipped whole.
  for (const source of [
    'w0x <style>[</style>]()w1x *<style>* w2x',
    'w0x <script>[</SCRIPT>]()w1x <style></style\u00a0>w2x',
    'w0x <script>[</script>](javascript:<style>)w1x',
  ]) assert.deepEqual(content(source), [t('w0x ')], source);
});

test('a comment in the address of a link a browser does not form hides the text after it (#3107)', () => {
  // markdown-it leaves `[…](javascript: (<!--))` as text, and `<!--))-->` is a comment.
  assert.deepEqual(content('w0x [w1x](javascript: (<!--))w2x-->w3x'), [t('w0x w1xw3x')]);
  assert.deepEqual(content('w0x [w1x](vbscript:x "<!--") w2x **w3x** --> w4x'), [t('w0x w1x w4x')]);
  assert.deepEqual(content('w0x [![[<style>][</style>]()](/image.png)w2x](javascript: (<!--))-->w5x'), [
    t('w0x '), linked('/image.png', '[<style>]</style>'), t('w2xw5x'),
  ]);
  // A link a browser forms keeps its address out of the text.
  assert.deepEqual(content('w0x [w1x](/u "<!--")w2x-->w3x'), [
    t('w0x '), { type: 'link', href: '/u', title: '<!--', children: [t('w1x')] }, t('w2x-->w3x'),
  ]);
});

test('a rejected raw label leaves its closing bracket available to an enclosing label', () => {
  const cases = [
    ['[<script>*</SCRIPT>w3x[<script>]</script>]([)](*)</SCRIPT>', '[w3x[]()'],
    // In an image's label the raw tags are alt text: the image forms, as a browser's does (#3099).
    ['![[<script>_</SCRIPT>[<STYLE>]</style>](_)](<style>)</SCRIPT>w5x', '<script>_</SCRIPT>[<STYLE>]</style>w5x'],
    ['w0x ![[<STYLE>*</style >w3x[<script type=x>]</SCRIPT>](*)w2x](<script type=x>)w6x</style >w5x', 'w0x <STYLE>*</style >w3x[<script type=x>]</SCRIPT>w2xw6xw5x'],
  ];
  for (const [source, expected] of cases) assert.deepEqual(content(source), [t(expected)], source);
});

test('a raw-only label inside an image label is alt text and keeps the words after the image (#3099)', () => {
  // A browser opens no raw text in an image's label: the ']' in the raw body closes the nested
  // label, the image forms and the words after it show. Main lost w7x.
  for (const [source, kept] of [
    ['![[<script>![<style>]</style>](x)]()w7x', '<script>![<style>]</style>w7x'],
    ['![[<script>[<style>]</style>](x)]()w7x', '<script>[<style>]</style>w7x'],
    ['![[<script>![<style>]</style>](x)](u)w7x', '<script>![<style>]</style>w7x'],
    ['![a [<style>]</style> b](u) w7x', 'a [<style>]</style> b w7x'],
    ['[![[<script>![<style>]</style>](x)]()w7x](u) w8x', '<script>![<style>]</style>w7x w8x'],
  ]) {
    assert.deepEqual(content(source), [t(kept)], source);
    assert.match(browserWords(source), /\bw7x\b/, source);
    assert.match(importWords(read(source)), /\bw7x\b/, source);
  }
});

test('a rejected raw label suffix keeps comment and raw text hidden', () => {
  assert.deepEqual(content('[<script>]</script>](/<!--)w6x-->'), [t('[](/')]);
  assert.deepEqual(content('[<script>_</script>[<script>]</script\u00a0>](_)w2x</script\u00a0>'), [t('[')]);
});

test('a suffix retry rolls back when it opens a raw span that hides earlier text', () => {
  const source = '[![<style>]</style>](x)](<script>)<STYLE></script> kept';
  assert.deepEqual(content(source), [t('[![](x)]( kept')]);
});

test('a suffix retry rolls back when it would wrap an autolink in a second link', () => {
  const source = '[<http://example.test>![<script>/*][</script>](javascript:)](<script>) </script> tail';
  assert.deepEqual(content(source), [t('['), linked('http://example.test', 'http://example.test'), t('![](javascript:)]( tail')]);
});

test('backticks in CSS comments and strings cannot move a link or image boundary', () => {
  for (const whitespace of ['', '\t']) {
    for (const run of ['`', '``']) {
      for (const body of [`/* ](/inner) ${run} */`, `p::before { content: "](/inner) ${run}"; }`]) {
        const label = `a<style>${body}</style${whitespace}>${run}keep${run} z`;
        assert.deepEqual(content(`[${label}](/outer)`), rawToEnd('/outer'), label);
        assert.deepEqual(read(`![${label}](/outer)`), [{ type: 'image', src: '/outer', alt: 'akeep z' }], label);
      }
    }
  }
});

test('backticks in CSS custom properties pair with trailing code, as in a browser', () => {
  for (const whitespace of ['', '\t']) {
    for (const run of ['`', '``']) {
      const raw = `a<style>p { --x: ${run}; }</style${whitespace}>`;
      const keep = `${run}keep${run}`;
      const more = `${run}more${run}`;
      const [other, words, literal] = run === '`' ? ['``b`c``', 'b`c', '``literal'] : ['`b`', 'b', '`literal'];
      for (const [spans, nodes, tail = ' z'] of [
        [keep, [code('keep')]],
        [`${keep} and ${more}`, [code('keep'), t(' and '), code('more')]],
        [`${keep} and ${other}`, [code('keep'), t(' and '), code(words)]],
        [keep, [code('keep')], ` ${literal} z`],
      ]) {
        const source = `${raw}${spans}${tail}`;
        // The body's run pairs with the first one past the close, as in the browser's markdown-it:
        // the close is code, and the raw text runs to the end.
        assert.deepEqual(content(source), [t('a')], source);
        readsAsBrowser(source);
        assert.ok(nodes.length);
        assert.deepEqual(content(`[${source}](/outer)`), rawToEnd('/outer'), source);
        assert.deepEqual(read(`![${source}](/outer)`), [{ type: 'image', src: '/outer', alt: shownAlt(`![${source}](/outer)`) }], source);
      }
    }
  }
});

test('balanced Markdown code can quote a raw closer', () => {
  for (const whitespace of ['', '\u00a0']) {
    const close = `</style${whitespace}>`;
    for (const run of ['`', '``']) {
      const quoted = `${run}${close}${run}`;
      const [line] = parser.parseInline(`a <style> ${quoted} and ${run}keep${run}`, {});
      assert.deepEqual(line.children.filter((token) => token.type === 'code_inline').map((token) => token.content), [close, 'keep']);
      for (const marker of ['', '!']) {
        const [label] = parser.parseInline(`${marker}[a<style>${quoted}](/x)`, {});
        const image = label.children.find((token) => token.type === 'image');
        const tokens = image?.children ?? label.children;
        assert.equal((image ?? tokens[0]).attrGet(image ? 'src' : 'href'), '/x');
        assert.deepEqual(tokens.filter((token) => token.type === 'code_inline').map((token) => token.content), [close]);
      }
    }
  }
});

test('a quoted raw closer remains in code before an unmatched backtick run', () => {
  for (const name of ['script', 'style']) {
    for (const run of ['`', '``']) {
      const quoted = `quoted ${closeTag(name)}`;
      const tail = ` plus ${run}literal`;
      const source = `[a${openTag(name)}${run}${quoted}${run}${tail}](/outer)`;
      const [line] = parser.parseInline(source, {});
      assert.deepEqual(line.children.map((token) => [token.type, token.content]), [
        ['link_open', ''], ['text', 'a'], ['html_inline', openTag(name)],
        ['code_inline', quoted], ['text', tail], ['link_close', ''],
      ], source);
      assert.equal(line.children[0].attrGet('href'), '/outer');
    }
  }
});

test('script comments can contain a backtick, brackets, and an apparent link ending', () => {
  for (const body of [
    '// ](/inner) ` []',
    '// ](/inner) ` []\nlet a = 1;',
    '/* ](/inner) ` [] */',
    '/* ](/inner) ` []',
  ]) {
    const source = `[a${openTag('ScRiPt')}${body}${closeTag('script')}` + '`keep` z](/outer)';
    assert.deepEqual(content(source), rawToEnd('/outer'), source);
  }
});

test('balanced CSS blocks do not isolate a backtick from code following the closer', () => {
  for (const [body, outside, tail] of [
    ['p{--x:`;}', '', ' z `end'],
    ['p{--x:` "[]";}', '', ' z'],
    ['p{--x:`;}', ' [] ', ' z'],
    ['@media all { p { --x:` /* } */ "[] }"; } }', '', ' z'],
    ['p{ `quoted ' + closeTag('style') + '` --x:`;}', '', ' z'],
  ]) {
    const source = `a${openTag('style')}${body}${closeTag('style')}${outside}` + '`keep`' + tail;
    // A browser's markdown-it pairs the body's backtick with the one before `keep`: the raw text runs to the end.
    assert.deepEqual(content(source), [t('a')], source);
    readsAsBrowser(source);
    assert.deepEqual(content(`[${source}](/outer)`), rawToEnd('/outer'), source);
  }
});

test('a backtick in markup after raw text can close the code span the body opens, as in a browser', () => {
  const auto = 'https://example.org/`';
  for (const [markup, nodes] of [
    [htmlComment('`'), []],
    [openTag('span', ' title="raw>text `"'), []],
    [openTag(auto), [linked(auto, auto)]],
  ]) {
    for (const body of ['p{--x:`;}', openTag('span', ' title="raw>text"') + '`']) {
      const source = `a${openTag('style')}${body}${closeTag('style')}${markup}` + '`keep` z';
      // The body's backtick pairs past the close (into the markup's), as a browser's markdown-it reads it.
      assert.deepEqual(content(source), [t('a')], source);
      readsAsBrowser(source);
      assert.ok(Array.isArray(nodes));
    }
  }
});

test('a nested HTML tag before a raw close can have quoted angle brackets', () => {
  for (const nested of [
    openTag('span', ' title="<"'),
    openTag('span', ' title="> <a"'),
    openTag('span', " title='> <a'"),
    htmlComment('<'),
    openTag('span', ` title="${'<a '.repeat(8000)}"`),
  ]) {
    const source = '[a<style>' + nested + '`</style>`k`](/x)';
    assert.deepEqual(underBudget(100, () => content(source)), rawToEnd('/x'), nested.slice(0, 64));
  }
});

test('an escaped nested HTML tag leaves a backtick-wrapped raw close in code', () => {
  const script = 'scr' + 'ipt';
  const style = 'st' + 'yle';
  // The backtick before the close opens a code span that takes it, as in a browser: the raw text runs to the end.
  const children = [t('a')];
  const paragraph = 'a' + openTag(script, ' type="text/plain"') + '\\' + openTag('span') +
    '`' + closeTag(script) + '`keep` z';
  const label = '[a' + openTag(style) + '\\' + openTag('span') + '`' + closeTag(style) + '`keep` z](/x)';
  assert.deepEqual(content(paragraph), children);
  assert.deepEqual(content(label), rawToEnd('/x'));

  for (const nested of [
    '\\' + openTag('span', ' title="> <a"'),
    '\\' + openTag('span', " title='> <a'"),
    '\\' + openTag('span', ' title=a\u00a0class=b'),
    '\\' + closeTag('span'),
    '\\' + htmlComment('> <a'),
    '\\<!-->',
    '\\<!--->',
    '\\<?pi >?>',
    '\\<![CDATA[> <a]]>',
    '\\<!DOCTYPE html>',
    '\\'.repeat(2) + openTag('span'),
    '\\'.repeat(3) + openTag('span'),
    '\\' + openTag('span', ' title="' + openTag(style) + '"'),
    '\\' + openTag('span', ' title="\\' + openTag('b') + '"'),
    '\\<!--\\<!--nested-->',
  ]) {
    const source = 'a' + openTag(style) + nested + '`' + closeTag(style) + '`keep` z';
    assert.deepEqual(content(source), children, source);
    readsAsBrowser(source);
    assert.deepEqual(content('[' + source + '](/x)'), rawToEnd('/x'), source);
  }
});

test('nested markup leaves a later raw close and trailing code intact', () => {
  for (const name of ['script', 'style']) {
    const close = closeTag(name);
    for (const tag of [openTag('span'), openTag('b'), htmlComment('x'), openTag('span', ' title="a"')]) {
      for (const escape of ['', '\\']) {
        for (const [hidden, gap] of [[' secret ', ' '], [' and `hidden`', '']]) {
          const source = 'a' + openTag(name) + escape + tag + '`' + close + '`' + hidden + close + gap + '`keep` z';
          const children = [t('a' + gap), code('keep'), t(' z')];
          assert.deepEqual(content(source), children, source);
          assert.deepEqual(content('[' + source + '](/x)'), [{ type: 'link', href: '/x', children }], source);
          assert.deepEqual(content('x ![' + source + '](/x)'), [t('x '), linked('/x', shownAlt('![' + source + '](/x)'))], source);
        }
      }
    }
  }
});

test('a later raw close after a destination keeps the preceding label raw to its end', () => {
  for (const name of ['script', 'style']) {
    for (const escape of ['', '\\']) {
      const raw = 'a' + openTag(name) + escape + openTag('span') + '`' + closeTag(name) + '`';
      for (const marker of ['', '!']) {
        for (const [hidden, gap] of [[' secret', ' '], [' and `hidden`', '']]) {
          const source = 'x ' + marker + '[' + raw + hidden + '](/x) ' + closeTag(name) + gap + '`keep` z';
          // In a link's label the raw text runs to the close after it, as in a browser; an image's alt is its HTML.
          const between = marker ? [t(' ' + gap)] : gap ? [t(gap)] : [];
          assert.deepEqual(content(source), [t('x '), linked('/x', marker ? shownAlt(source) : 'a'), ...between, code('keep'), t(' z')], source);
        }
      }
    }
  }
});

test('a label may close immediately after backticks around a raw closing tag', () => {
  for (const name of ['script', 'style']) {
    for (const escape of ['', '\\']) {
      const raw = 'a' + openTag(name) + escape + openTag('span') + '`' + closeTag(name) + '`';
      for (const marker of ['', '!']) {
        for (const [labelTail, tail] of [['', ' z'], [' next', ' z](/y)']]) {
          const source = marker + '[' + raw + labelTail + '](/x) `keep`' + tail;
          assert.deepEqual(content(source), marker ? [linked('/x', shownAlt(source)), t(' '), code('keep'), t(tail)] : rawToEnd('/x'), source);
        }
      }
    }
  }
});

test('a raw close in a code span is no close, even with no later close', () => {
  for (const escape of ['', '\\']) {
    const source = 'a' + openTag('style') + escape + openTag('span') + '`' + closeTag('style') + '` hidden `keep` z';
    // The close is in a code span, as in a browser: the raw text runs to the end.
    assert.deepEqual(content(source), [t('a')], source);
    readsAsBrowser(source);
    assert.deepEqual(content('[' + source + '](/x)'), rawToEnd('/x'), source);
    assert.deepEqual(content('x ![' + source + '](/x)'), [t('x '), linked('/x', shownAlt('![' + source + '](/x)'))], source);
  }
});

test('a nested label after a shorter raw scope can recover a later close', () => {
  const name = 'style';
  const close = closeTag(name);
  const source = 'a' + openTag(name) + '\\' + openTag('span') + '`' + close + '` and `hidden`' + close + '`keep` z';
  // The first label's raw text runs to the end, as in a browser: no close of it is HTML there.
  assert.deepEqual(content('[a' + openTag(name) + '](/short) ![pre [' + source + '](/x) post](/image)'), rawToEnd('/short'));
});

test('a raw close after a close in code ends the raw text, as in a browser', () => {
  const name = 'st' + 'yle';
  const close = closeTag(name);
  for (const escape of ['', '\\']) {
    const source = 'a' + openTag(name) + escape + openTag('span') + '`' + close + '`visible` and `' + close + '` z';
    // As in a browser: the first close is code, the second ends the raw text, the rest is its text.
    assert.deepEqual(content(source), [t('a` z')], source);
    readsAsBrowser(source);
    // In a link's label, as in a browser: the close is the one after `and`, the rest its text.
    assert.deepEqual(content('[' + source + '](/x)'), [linked('/x', 'a'), t('` z')], source);
  }
});

const htmlInline = new MarkdownIt({ html: true }).inline.ruler.__rules__.find((rule) => rule.name === 'html_inline').fn;

for (const [tag, bound] of [
  [openTag('span', ' title="x>y"'), 12],
  [openTag('span'), 5],
  [htmlComment('x>y'), 9],
  ['<!-->', 5],
  ['<!--->', 6],
  ['<?pi x>y?>', 8],
  ['<![CDATA[x>y]]>', 12],
  ['<!DOCTYPE html>', 12],
]) {
  test(`escaped tag endpoints stay within the inline range for ${tag}`, () => {
    const src = '\\' + tag + ' tail';
    const end = tag.length + 1;
    const scan = { closes: new Map() };
    const tail = new parser.inline.State(src, parser, {}, []);
    tail.posMax = end;
    assert.equal(escapedTagEnd(scan, tail, 0, htmlInline), end);
    for (const posMax of [bound, end - 1]) {
      tail.posMax = posMax;
      assert.equal(escapedTagEnd(scan, tail, 0, htmlInline), -1, `posMax ${posMax}`);
    }
  });
}

test('a raw opener inside an escaped tag gets its own close scan', () => {
  const name = 'st' + 'yle';
  const open = openTag(name);
  const close = closeTag(name);
  for (const body of ['\\' + openTag('span', ' title="' + open + '\nx"'), '\\' + htmlComment(open)]) {
    const tail = body + '`' + close + '`keep` z';
    const [outside] = parser.parseInline('[a' + open + '](/y) ' + tail, {});
    assert.equal(outside.children[0].attrGet('href'), '/y');
    assert.deepEqual(outside.children.filter((token) => token.type === 'code_inline').map((token) => token.content), [close]);
    // The close is in a code span, as in a browser: the raw text runs to the end.
    assert.deepEqual(content('a' + open + tail), [t('a')]);
    readsAsBrowser('a' + open + tail);
  }
});

test('an escaped tag keeps a real raw closer in its attribute visible to Markdown', () => {
  for (const name of ['scr' + 'ipt', 'st' + 'yle']) {
    const escaped = '\\' + openTag('span', ' title="' + closeTag(name) + '"');
    const source = 'a' + openTag(name) + escaped + 'z';
    assert.deepEqual(content(source), [t('a">z')]);
    assert.deepEqual(content('[' + source + '](/x)'), [linked('/x', 'a">z')]);
  }
});

test('a label can end on either side of an escaped tag and raw closer', () => {
  const name = 'st' + 'yle';
  const close = closeTag(name);
  const source = '[a' + openTag(name) + 'b](u) \\' + openTag('span') + '`' + close + '`keep` z';
  const [line] = parser.parseInline(source, {});
  assert.equal(line.children[0].attrGet('href'), 'u');
  assert.deepEqual(line.children.filter((token) => token.type === 'code_inline').map((token) => token.content), [close]);
  assert.deepEqual(content(source + '](/x)'), rawToEnd('/x'));
});

test('an unterminated quote does not hide a CSS brace closing on the next line', () => {
  for (const newline of ['\n', '\r']) {
    const source = "[a<style>{{'`hidden" + newline + "}}</style>`keep`](/x)";
    assert.deepEqual(content(source), rawToEnd('/x'));
  }
});

test('a raw opener inside code, a comment, or a quoted attribute after a backtick body hides with it', () => {
  const script = openTag('script');
  for (const [suffix, value] of [
    ['`' + script + '` z', script],
    [htmlComment(script) + '`keep` z', 'keep'],
    [openTag('span', ` title="${script}"`) + '`keep` z', 'keep'],
  ]) {
    for (const body of ['p{--x:`;}', openTag('span', ' title="raw>text"') + '`']) {
      const source = `a${openTag('style')}${body}${closeTag('style')}${suffix}`;
      // The body's backtick pairs past the close, as in a browser: the raw text runs to the end.
      assert.deepEqual(content(source), [t('a')], source);
      readsAsBrowser(source);
      assert.ok(value);
      assert.deepEqual(content(`[${source}](/outer)`), rawToEnd('/outer'), source);
    }
  }
});

test('an NBSP in an end tag keeps raw text open through the next opener', () => {
  for (const name of ['script', 'style']) {
    const raw = `a${openTag(name)}x${closeTag(name, '\u00a0')}`;
    const source = raw + '`keep` between ' + openTag(name.toUpperCase()) + 'y' + closeTag(name) + '`more` z';
    const expected = [t('a'), code('more'), t(' z')];
    assert.deepEqual(content(source), expected, source);
    assert.deepEqual(content(`[${source}](/outer)`), [{ type: 'link', href: '/outer', children: expected }], source);

    for (const hidden of [
      '`' + openTag(name) + '`',
      htmlComment(openTag(name)),
      openTag('span', ` title="${openTag(name)}"`),
      openTag(name, ' /'),
      openTag(name === 'style' ? 'script' : 'style'),
    ]) {
      const recover = raw + hidden + ' `hidden` ' + closeTag(name) + '`keep` z';
      assert.deepEqual(content(recover), [t('a'), code('keep'), t(' z')], recover);
    }
  }
});

test('an NBSP in an end tag keeps raw text open to a usable ASCII close', () => {
  for (const tag of ['script', 'style']) {
    const open = openTag(tag);
    const close = closeTag(tag);
    const before = `a${open}${closeTag(tag, '\u00a0')}`;
    const after = `${open}${close}z`;
    // A mark opened in the raw body loses its opening delimiter, so a browser
    // ends the raw text at the close inside it. A link opened there is skipped whole.
    for (const [inner, later] of [
      [`[b${close}](/b)`, 'az'],
      [`*b${close}*`, 'a hidden z'],
    ]) {
      assert.deepEqual(content(before + inner + after), [t('az')]);
      assert.deepEqual(content(before + inner + ' hidden ' + close + after), [t(later)]);
    }
    assert.deepEqual(content(before + 'hidden' + close + after), [t('az')]);
    assert.deepEqual(content(`a*${open}*hidden${close}z`), [t('a*z')]);
    assert.deepEqual(content(`a*b${open}hidden${close}c*z`), [t('a'), { type: 'em', children: [t('bc')] }, t('z')]);
    assert.deepEqual(content(`a[b${open}hidden${close}c](/b)z`), [t('a'), linked('/b', 'bc'), t('z')]);
  }
});

test('formatting delimiters in raw text cannot pair with visible delimiters', () => {
  for (const tag of ['script', 'style']) {
    for (const mark of ['*', '**', '_', '~~']) {
      const after = `a <${tag}>${mark}x</${tag}> y${mark}`;
      const before = `a ${mark}y <${tag}>x${mark}</${tag}> z`;
      assert.deepEqual(content(after), [t(`a  y${mark}`)], after);
      assert.deepEqual(content(before), [t(`a ${mark}y  z`)], before);
    }
    // Opened in a mark, the raw text runs past it to the close, as in a browser, and what follows
    // the close shows: a browser's markdown-it pairs the first two runs of ** (x<script>).
    const around = `a **x<${tag}>**hidden**</${tag}>y** z`;
    assert.deepEqual(content(around), [t('a '), { type: 'strong', children: [t('x')] }, t('y z')], around);
    const adjacent = `a **x<${tag}>**</${tag}>y** z`;
    assert.deepEqual(content(adjacent), [t('a '), { type: 'strong', children: [t('x')] }, t('y** z')], adjacent);
  }
});

test('an unclosed script or style in a link label keeps the link and hides what a browser hides past it', () => {
  const link = { type: 'link', href: '/x', children: [t('a')] };
  // A browser's raw text runs past the label to its close: in a later block, the rest of this one
  // is hidden; with none after it, or one only in a code span, the rest of the page is.
  for (const tag of ['script', 'style']) {
    const later = `\n\n</${tag}>`;
    for (const [hidden, code] of [
      ['hidden', '`b`'],
      ['`hidden`', '`b`'],
      ['``hidden ``', '``b`c``'],
      ['\\][hidden]', '`b`'],
      ['hidden', '`b</' + tag + '>`'],
    ]) {
      const source = `[a<${tag}>${hidden}](/x) ${code}`;
      assert.deepEqual(content(source + later), [link], source);
      assert.deepEqual(content(source), [link], source);
    }
  }
  assert.deepEqual(content('[a<script>`x`](/x) [`b]`](/y)\n\n</script>'), [link]);
  assert.deepEqual(content('[a<script>`x`](/x) [`b]`](/y)'), [link]);
  assert.deepEqual(content('[a<script>`x`][ref] `b`\n\n[ref]: /x\n\n</script>'), [link]);
  assert.deepEqual(content('[a<script>`x`][ref] `b`\n\n[ref]: /x'), [link]);
  assert.deepEqual(content('[a<script>`]`</script>](/x)\n\n[ref]: /x'), [link]);
  assert.deepEqual(content('[a<script><!-- ](/inner) --><span title="](/inner)">](/x) `b</script>` ]'), [link]);
});

test('a raw close in a link destination, title or later code span is outside the label', () => {
  for (const tag of ['script', 'style']) {
    const close = `</${tag}>`;
    const link = { type: 'link', href: '/x', children: [t('a')] };
    const label = `[a<${tag}>hidden]`;
    // None of them is HTML a browser gets: the raw text the label opens runs to the end.
    assert.deepEqual(content(`${label}(/x "${close}") tail`), [{ ...link, title: close }]);
    assert.deepEqual(content(`${label}(/x${close}) tail`), [{ ...link, href: `/x${close}` }]);
    assert.deepEqual(content(`${label}(/x) prefix \`${close}\` tail`), [link]);
    const image = `see !${label}(/x "${close}") tail`;
    assert.deepEqual(content(image), [t('see '), linked('/x', shownAlt(image)), t(' tail')]);
  }
});

test('later destinations and code spans keep their closing tags without extending an earlier label', () => {
  for (const tag of htmlTags) {
    const close = `</${tag}>`;
    for (const marker of ['', '!']) {
      for (const [suffix, definitions] of [['(/x)', ''], ['[ref]', '\n\n[ref]: /x']]) {
        const label = `see ${marker}[a<${tag}>]${suffix}`;
        // An image's alt shows its HTML as written, as a browser's does (#3109).
        const first = [t('see '), linked('/x', marker ? `a<${tag}>` : 'a'), t(' ')];
        // A <script> or <style> in a link's label: none of these closes is HTML a browser gets, so
        // its raw text runs to the end.
        const toEnd = !marker && hidesNext(tag);
        assert.deepEqual(content(`${label} [b](/y${close})${definitions}`), toEnd ? first.slice(0, 2) : [
          ...first, linked(`/y${close}`, 'b'),
        ], label);
        assert.deepEqual(content(`${label} ![b](/y${close})${definitions}`), toEnd ? first.slice(0, 2) : [
          ...first, linked(`/y${close}`, 'b'),
        ], label);
        assert.deepEqual(content(`${label} [b](/y "${close}")${definitions}`), toEnd ? first.slice(0, 2) : [
          ...first, { ...linked('/y', 'b'), title: close },
        ], label);
        assert.deepEqual(content(`${label} \`${close}\` ](/y)${definitions}`), toEnd ? first.slice(0, 2) : [
          ...first, code(close), t(' ](/y)'),
        ], label);
        // A <script> or <style> left open in a link's label runs on through the next
        // block, as a browser reads it; one in an image's alt is text (#3109).
        const after = !marker && hidesNext(tag) ? [] : [{ type: 'paragraph', content: [code(close)] }];
        assert.deepEqual(read(`${label}\n\n\`${close}\`${definitions}`), [
          { type: 'paragraph', content: first.slice(0, 2) }, ...after,
        ], label);
      }
    }
  }
});

test('a code span inside an apparent raw label cannot supply a link or image suffix', () => {
  for (const tag of htmlTags) {
    for (const marker of ['', '!']) {
      for (const [suffix, definitions] of [['(/y)', ''], ['[ref]', '\n\n[ref]: /y']]) {
        for (const run of ['`', '``']) {
          const words = `]${suffix}`;
          const source = `see ${marker}[a<${tag}>${run}${words}${run}${definitions}`;
          const tokens = parser.parse(source, {}).find((token) => token.type === 'inline').children;
          // A <script> or <style> the code span follows hides it with the rest, as in a browser.
          assert.deepEqual(tokens.filter((token) => token.type === 'code_inline').map((token) => token.content), hidesNext(tag) ? [] : [words], source);
          assert.equal(tokens.some((token) => token.type === 'link_open' || token.type === 'image'), false, source);
        }
      }
    }
  }
  const source = '[a<style>`](/y)` and `z`';
  const [line] = parser.parseInline(source, {});
  assert.deepEqual(line.children.filter((token) => token.type === 'code_inline').map((token) => token.content), ['](/y)', 'z']);
  assert.equal(line.children.some((token) => token.type === 'link_open'), false);
});

test('a completed label ends before a later NBSP closing tag', () => {
  for (const tag of htmlTags) {
    const close = `</${tag}>`;
    const loose = `</${tag}\u00a0>`;
    // An NBSP close ends no raw text in a browser: a <script> or <style> the label opens hides the rest (#3109).
    assert.deepEqual(content(`[a<${tag}>](/x) ${loose} \`${close}\``), hidesNext(tag) ? [linked('/x', 'a')] : [linked('/x', 'a'), t('  '), code(close)]);
    for (const marker of ['', '!']) {
      const label = `see ${marker}[a<${tag}>](/x)`;
      const first = [t('see '), linked('/x', marker ? `a<${tag}>` : 'a')];
      const toEnd = !marker && hidesNext(tag);
      assert.deepEqual(content(`${label} ${loose} \`${close}\` tail`), toEnd ? first : [...first, t('  '), code(close), t(' tail')], label);
      assert.deepEqual(content(`${label} ${loose} [b](/y${close})`), toEnd ? first : [...first, t('  '), linked(`/y${close}`, 'b')], label);
      const after = toEnd ? [] : [{ type: 'paragraph', content: [code(close)] }];
      assert.deepEqual(read(`${label} ${loose}\n\n\`${close}\``), [
        { type: 'paragraph', content: toEnd ? first : [...first, t(' ')] }, ...after,
      ], label);
    }
  }
});

test('a later backtick run can close code that contains an apparent link or image suffix', () => {
  for (const tag of htmlTags) {
    const close = `</${tag}>`;
    const loose = `</${tag}\u00a0>`;
    for (const marker of ['', '!']) {
      const opening = `${marker}[a<${tag}>\``;
      for (const [inside, tail, definitions] of [
        ['](/x) ', '`z`', ''],
        ['][ref] ', '`z`', '\n\n[ref]: /x'],
        [`](/x${close}) `, '`z`', ''],
        [`sample ${close}](/x) `, '`z`', ''],
        [`](/x) ${loose} `, `\`${close}\``, ''],
      ]) {
        const source = `${opening}${inside}${tail}${definitions}`;
        const tokens = parser.parse(source, {}).find((token) => token.type === 'inline').children;
        // A <script> or <style> the code span follows hides it with the rest, as in a browser, where
        // no close follows it (with one after it, the import's reading stands).
        assert.deepEqual(tokens.filter((token) => token.type === 'code_inline').map((token) => token.content), hidesNext(tag) && !tail.includes(close) ? [] : [inside], source);
        assert.equal(tokens.some((token) => token.type === 'link_open' || token.type === 'image'), false, source);
      }
    }
  }
});

test('a closing tag quoted in Markdown cannot end script or style raw text', () => {
  for (const tag of htmlTags) {
    const close = `</${tag}>`;
    const raw = `a <${tag}>x</${tag}\u00a0>`;
    const hidesText = tag === 'script' || tag === 'style';
    const text = 'a x ';
    for (const [suffix, nodes] of [
      [`\`${close}\``, [code(close)]],
      [`\`sample ${close}\` \`keep\``, [code(`sample ${close}`), t(' '), code('keep')]],
      [`[b](/y${close}) \`keep\``, [linked(`/y${close}`, 'b'), t(' '), code('keep')]],
      [`![b](/y${close}) \`keep\``, [linked(`/y${close}`, 'b'), t(' '), code('keep')]],
    ]) {
      assert.deepEqual(content(`${raw} ${suffix}`), hidesText ? [t('a ')] : [t(text), ...nodes], raw);
    }
    assert.deepEqual(content(`[${raw} \`${close}\`](/x)`), [{
      type: 'link', href: '/x', children: hidesText ? [t('a ')] : [t(text), code(close)],
    }], raw);
    // The NBSP close ends no raw text in a browser, so an open <script> or <style> hides the next block (#3109).
    assert.deepEqual(read(`${raw}\n\n\`${close}\``), [
      { type: 'paragraph', content: [t(hidesText ? 'a ' : 'a x')] }, ...(hidesText ? [] : [{ type: 'paragraph', content: [code(close)] }]),
    ], raw);
  }
});

test('brackets inside a code span in an unclosed raw label stay inside the label', () => {
  const link = { type: 'link', href: '/x', children: [t('a')] };
  // A browser's raw text runs past the label to its close: the rest of the block is hidden, with a
  // close in a later block, none at all, or one only in a code span.
  for (const words of [']', '[', '](/inner)']) {
    assert.deepEqual(content(`[a<script>\`${words}\`](/x) tail\n\n</script>`), [link], words);
    assert.deepEqual(content(`[a<script>\`${words}\`](/x) tail`), [link], words);
  }
  assert.deepEqual(content('[a<script>`]`](/x) prefix `</script>` tail'), [link]);
});

test('a raw closing tag with NBSP leaves trailing Markdown hidden until an ASCII close', () => {
  for (const tag of ['script', 'style']) {
    const malformed = `</${tag.toUpperCase()}\u00a0>`;
    assert.deepEqual(content(`a <${tag}>hidden${malformed} **keep**`), [t('a ')]);
    assert.deepEqual(content(`a <${tag}>hidden${malformed} **hidden**</${tag}\t> **keep**`), [
      t('a  '), { type: 'strong', children: [t('keep')] },
    ]);
  }
});

test('a raw closing tag with NBSP inside a comment or quote keeps the raw body hidden', () => {
  for (const [tag, body, tail] of [['style', '/*', '{'], ['style', "'", '"'], ['script', '//', '{']]) {
    const raw = `${openTag(tag)}${body}${closeTag(tag, '\u00a0')}`;
    assert.deepEqual(read(raw + tail), []);
    assert.deepEqual(content(`a ${raw}${tail}`), [t('a ')]);
    assert.deepEqual(content(`[a ${raw}${tail}](/outer)`), [linked('/outer', 'a ')]);
    assert.deepEqual(read(`![a ${raw}${tail}](/outer)`), [{ type: 'image', src: '/outer', alt: shownAlt(`![a ${raw}${tail}](/outer)`) }]);
    assert.deepEqual(content(`${raw}${tail}${closeTag(tag)}keep`), [t('keep')]);
  }
});

test('unclosed raw label lookahead scales across repeated opening brackets', () => {
  for (const repetitions of [800, 1600, 3200, 6400]) {
    const source = 'prefix ' + '[a<script>'.repeat(repetitions);
    const [line] = underBudget(repetitions / 32, () => parser.parseInline(source, {}));
    assert.equal(line.children[0].content, 'prefix [a');
    assert.equal(line.children.filter((token) => token.type === 'html_inline').length, repetitions);
    assert.equal(line.children.some((token) => token.type === 'link_open'), false);
  }
});

test('repeated raw openers reuse the lexical walk and closer search', () => {
  for (const [tag, syntax, suffix = '', many = false] of [
    ['script', '\\!'], ['style', '\\!'], ['script', '"'], ['style', '"'],
    ['script', '/*'], ['style', '/*'], ['script', '//'], ['style', '//'],
    ['style', '{'], ['style', '{', '}'], ['style', '{}'],
    ['script', '', '', true], ['style', '', '', true], ['style', '{', '}', true],
  ]) {
    const n = 8000;
    const closer = '`' + closeTag(tag) + '`';
    const source = 'a' + (openTag(tag) + syntax).repeat(n) + suffix + (' ' + closer).repeat(many ? n : 1);
    for (const labeled of [false, true]) {
      const markdown = labeled ? `[${source}](/x)` : source;
      const { blocks, notices } = underBudget(300, () => readMarkdown(markdown));
      assert.deepEqual(notices, [], `${tag} ${syntax} ${labeled}`);
      const [first] = blocks[0].content;
      if (labeled) {
        assert.equal(first.href, '/x');
        assert.match(first.children[0].value, /^a/);
      } else {
        assert.match(first.value, /^a/);
      }
    }
  }
});

test('escaped tags and repeated raw openers scale with the source length', () => {
  const name = 'st' + 'yle';
  const open = openTag(name);
  const close = '`' + closeTag(name) + '`keep` z';
  for (const [piece, end] of [
    ['\\' + openTag('span'), ''],
    ['\\<!--', '-->'],
    ['\\<!--', '\\' + openTag('span')],
    ['\\' + openTag('span', ' title="a"'), ''],
    ['\\<a ', '\\' + openTag('span')],
    ['\\<span title="', '" ' + '\\' + openTag('span')],
    [open + '\\<!--', '-->'],
  ]) {
    for (const repetitions of [1000, 2000, 4000, 8000]) {
      const source = 'a' + open + piece.repeat(repetitions) + end + close;
      const { blocks, notices } = underBudget(repetitions / 24, () => readMarkdown(source));
      assert.deepEqual(notices, [], piece);
      // The close is in a code span, as in a browser: the raw text runs to the end.
      assert.deepEqual(blocks[0].content, [t('a')], piece);
    }
  }
});

test('repeated raw labels reuse the scan for a close in trailing code', () => {
  const repetitions = 3200;
  const source = 'prefix ' + '[a<script>hidden](/x) '.repeat(repetitions) + 'prefix `</script>`';
  const [line] = underBudget(250, () => parser.parseInline(source, {}));
  assert.equal(line.children.filter((token) => token.type === 'link_open').length, repetitions);
  assert.equal(line.children.at(-1).type, 'code_inline');
  assert.equal(line.children.at(-1).content, '</script>');
});

test('repeated closed raw labels reuse the backtick index', () => {
  const repetitions = 6400;
  const source = '[a <style>a = "`";</style>`keep` z](/outer) '.repeat(repetitions);
  const [line] = underBudget(350, () => parser.parseInline(source, {}));
  assert.equal(line.children.filter((token) => token.type === 'link_open' && token.attrGet('href') === '/outer').length, repetitions);
  assert.equal(line.children.filter((token) => token.type === 'code_inline' && token.content === 'keep').length, repetitions);
});

test('repeated apparent labels inside raw HTML scale with the source length', () => {
  for (const body of ['/*][', 'x][']) {
    const raw = `${openTag('script')}${body}${closeTag('script')}`;
    const label = `[${raw}](u) z `;
    // Warm each shape once. Take three samples unconditionally so one CPU
    // spike cannot decide the result. Charge each size against its own budget.
    // Over it, read three more before failing: a runner can be slower on this code
    // than on REFERENCE for a moment. A square is over both times.
    const measure = (source) => {
      const start = threadCpu();
      const [line] = parser.parseInline(source, {});
      const used = threadMicrosSince(start);
      assert.ok(used > 0);
      assert.ok(line.children.at(-1).content.endsWith('tail'));
      return used;
    };
    measure('a ' + label.repeat(1000) + 'tail');
    for (const repetitions of [8000, 16000, 32000, 64000]) {
      const budget = Math.max(230, repetitions / 72);
      const source = 'a ' + label.repeat(repetitions) + 'tail';
      const median = () => [measure(source), measure(source), measure(source)].sort((a, b) => a - b)[1];
      const first = median();
      if (fitsBudget(budget, first)) continue;
      withinBudget(budget, median(), `raw HTML ${body} × ${repetitions}, read twice (first ${Math.round(first / 1000)} ms)`);
    }
  }
});

test('nested empty links with rejected raw labels scale with the source length', () => {
  const piece = '[[>[<style>]</style>](x)]() ';
  const expected = (repetitions) => [t('[[>[](x)]() '.repeat(repetitions).trimEnd())];
  const measure = (repetitions) => {
    const source = piece.repeat(repetitions);
    const start = threadCpu();
    const result = content(source);
    const used = threadMicrosSince(start);
    assert.deepEqual(result, expected(repetitions));
    return used;
  };
  measure(1000);
  // Linear is 4x; quadratic would be 16x. growthOver reads it from paired runs (decision 0020).
  const ratio = growthOver(6, measure, 4000, 16000);
  assert.ok(ratio < 6, `4× input used ${ratio.toFixed(2)}× CPU`);
  const source = piece.repeat(16000);
  // Week 51's H pass follows each raw opener in a label to its close (raw_past_container), about 1.35x main's
  // CPU here: fastest of 7 on one Air, main 540-677 ms, week 51 766-856 ms. 600 ms failed it at load 80.
  assert.deepEqual(underBudget(800, () => content(source)), expected(16000));
});

test('labels that never close are walked once, not by every label around them (#3095, #3099)', () => {
  // In the import's reading each piece's first '[' stays open, so every label
  // scan used to walk on through the later pieces, up to markdown-it's nesting
  // limit (some 200 pieces): quadratic below it. The '[]' pairs make each
  // piece's walk long; 48 and 192 pieces stay under that limit.
  const pad = ' []'.repeat(16);
  const shapes = [
    ['[[>[<style>]</style>](x)]()', (n) => [t(`[[>[](x)]()${pad} `.repeat(n).trimEnd())]],
    ['[[<script>][</script>]()](/<script>)<style></script>w3x', undefined],
  ];
  for (const [piece, expected] of shapes) {
    const source = (n) => `${piece}${pad} `.repeat(n);
    const first = content(source(192));
    if (expected) assert.deepEqual(first, expected(192), piece);
    // Each repeat keeps its trailing word.
    else assert.equal((JSON.stringify(first).match(/w3x/g) ?? []).length, 192, piece);
    const measure = (n) => {
      const text = source(n);
      const start = threadCpu();
      for (let read = 0; read < 8; read++) content(text);
      return threadMicrosSince(start);
    };
    measure(48);
    // Linear is 4x; quadratic would be 16x. growthOver reads it from paired runs (decision 0020).
    const ratio = growthOver(6, measure, 48, 192);
    assert.ok(ratio < 6, `${piece}: 4× input used ${ratio.toFixed(2)}× CPU`);
  }
});

test('a paragraph whose first piece the retry rereads is read about once, not twice (#3095, #3099)', () => {
  // #3095's repro shapes: the first piece's raw tag runs to the end in the
  // first parse, and the retry rereads that piece's label. The first parse
  // stops there; main parsed the whole paragraph twice (2-4x pre-#3090's CPU).
  const shapes = [
    '[![<script>/*][</script>](javascript:)](<style>)w4x ',
    '[[<script>][</script>]()](/<script>)<style></script>w3x ',
  ];
  const { tokenize } = parser.inline;
  for (const piece of shapes) {
    const source = piece.repeat(2000);
    // The tokens each parse of the whole paragraph makes.
    const made = [];
    parser.inline.tokenize = function (state) {
      const before = state.tokens.length;
      tokenize.call(this, state);
      if (state.src === source && state.posMax === source.length) made.push(state.tokens.length - before);
    };
    try {
      parser.parseInline(source, {});
    } finally {
      delete parser.inline.tokenize;
    }
    const most = Math.max(...made);
    const total = made.reduce((a, b) => a + b, 0);
    assert.ok(made.length >= 2 && total <= most * 1.1, `${piece}: parses made ${made.join(' + ')} tokens`);
  }
  // Each repeat of the second shape keeps its trailing word, as a browser does.
  const source = shapes[1].repeat(2000);
  assert.equal((JSON.stringify(content(source)).match(/w3x/g) ?? []).length, 2000);
  assert.equal(importWords(read(source)), browserWords(source));
});

test('each repeat of a conflict the retry rereads keeps its word, in linear time (#3095, #3099)', () => {
  // The first repeat's <style> hid the rest from the first parse, so the retry
  // reread that repeat's label alone, and the second repeat's <style> hid the
  // rest from the retry: main kept the first w4x only. A browser shows each.
  const wordsIn = (text) => text.match(/w\d+x/g) ?? [];
  // Repeat k's words are numbered from 100k, so a word lost is a word in place.
  const repeated = (piece, n, separator = '') => Array.from({ length: n }, (_, k) =>
    piece.replace(/w(\d+)x/g, (_, d) => `w${+d + 100 * k}x`)).join(separator);
  const shows = (source) => assert.deepEqual(wordsIn(importWords(read(source))), wordsIn(browserWords(source)), source);
  const shapes = [
    '[![<script>/*][</script>](javascript:)](<style>)w4x ',
    '[![<script>/*][</SCRIPT>](javascript:)](u "<style>")w4x ',
    '[![<script>/*][</script >](javascript:)](<style>)</script>w4x ',
  ];
  for (const piece of shapes) {
    for (const n of [1, 2, 3, 8]) {
      shows(repeated(piece, n));
      shows(repeated(piece.trimEnd(), n));
    }
  }
  // Text, a link, code or an image between the repeats.
  const r1 = shapes[0].trimEnd();
  shows(`w0x ${repeated(r1, 3, ' [a](b) `c` ')} w9x`);
  shows(repeated(`${r1} ![w8x](i)`, 3, ' '));
  // A browser that forms no link there hides the rest at the raw tag, and so
  // does the import past the first repeat, as on main.
  for (const piece of ['[![<script>]</script>](x)](<style>)w4x ', '[![<style>][</style>](javascript:)](/<script>)<style></script>w4x ']) {
    assert.deepEqual(wordsIn(importWords(read(repeated(piece, 3)))), ['w4x'], piece);
  }
  // Nor does reading a later repeat again let through a first retry a raw text would have turned away.
  const turnedAway = '[![<script>]</script >](x)](<script>)w4xw100x [[w102x] ![w101x](/image.png)](</style>) w105x' +
    '[![<script>][</script>](javascript:)](<style>)</style>w204x[![<script>/*][</script>](javascript:)](<style>)w304x';
  const visible = new Set(wordsIn(browserWords(turnedAway)));
  assert.deepEqual(wordsIn(importWords(read(turnedAway))).filter((word) => !visible.has(word)), [], turnedAway);
  const measure = (n) => {
    const source = shapes[0].repeat(n);
    const start = threadCpu();
    const shown = (JSON.stringify(content(source)).match(/w4x/g) ?? []).length;
    const used = threadMicrosSince(start);
    assert.equal(shown, n);
    return used;
  };
  measure(500);
  // Linear is 4x; quadratic would be 16x. growthOver reads it from paired runs (decision 0020).
  const ratio = growthOver(6, measure, 500, 2000);
  assert.ok(ratio < 6, `4× input used ${ratio.toFixed(2)}× CPU`);
});

test('a conflict a browser reads as no link, after one the retry rereads, keeps its word once (#3095, #3099)', () => {
  // r1's <style> runs to the end in the first parse, so r2's conflict never
  // reached the retry, which read r2 with the raw boundaries, as a link whose
  // label holds the <script>. Main repeated r1's w4x and showed the syntax
  // between; a browser shows each word once.
  const wordsIn = (text) => text.match(/w\d+x/g) ?? [];
  const shows = (source) => assert.deepEqual(wordsIn(importWords(read(source))), wordsIn(browserWords(source)), source);
  const r1 = '[![<script>/*][</script>](javascript:)](<style>)w4x';
  const r2 = '[[<script>][</script>]()](/<script>)<style></script>w3x';
  for (const separator of [' ', '']) {
    shows([r1, r2].join(separator));
    shows([r1, r1.replace('w4x', 'w104x'), r2.replace('w3x', 'w203x')].join(separator));
    shows(`w0x ${r1}${separator}${r2} w9x`);
  }
  assert.deepEqual(content(`${r1} ${r2}`), [t('w4x [[](/w3x')]);
  // Repeated, each pair keeps its words too (r1 r2 r1 r2: see the next test).
  const measure = (n) => {
    const source = `${r1} ${r2} `.repeat(n);
    const start = threadCpu();
    read(source);
    return threadMicrosSince(start);
  };
  measure(250);
  // Linear is 4x; quadratic would be 16x. growthOver reads it from paired runs (decision 0020).
  const ratio = growthOver(6, measure, 250, 1000);
  assert.ok(ratio < 6, `4× input used ${ratio.toFixed(2)}× CPU`);
});

test('r2 then r1, and r1 and r2 alternating, keep each word once, in linear time (#3095, #3099)', () => {
  // r2's inner label walks past r1 in the retry, so r1 was not read again:
  // r2 then r1 lost w4x, and r1 r2 r1 r2 repeated w4x and showed the syntax
  // between. r1 is now read again where the tokens before it are a browser's.
  const wordsIn = (text) => text.match(/w\d+x/g) ?? [];
  const shows = (source) => assert.deepEqual(wordsIn(importWords(read(source))), wordsIn(browserWords(source)), source);
  const r1 = (n) => `[![<script>/*][</script>](javascript:)](<style>)w${n}x`;
  const r2 = (n) => `[[<script>][</script>]()](/<script>)<style></script>w${n}x`;
  for (const separator of [' ', '']) {
    const pieces = (...made) => made.join(separator);
    shows(pieces(r2(3), r1(4)));
    shows(`w0x ${pieces(r2(3), r1(4))} w9x`);
    shows(pieces(r2(3), r1(4), r1(5)));
    shows(pieces(r2(3), r2(6), r1(4)));
    shows(pieces(r1(4), r2(3), r1(5), r2(6)));
    shows(pieces(r1(4), r2(3), r1(5), r2(6), r1(7), r2(8)));
    shows(pieces(r2(3), r1(4), r2(6), r1(5)));
    shows(pieces(...Array.from({ length: 12 }, (_, k) => (k % 2 ? r2 : r1)(10 + k))));
    shows(pieces(...Array.from({ length: 12 }, (_, k) => (k % 2 ? r1 : r2)(10 + k))));
  }
  assert.deepEqual(content(`${r2(3)} ${r1(4)}`), [t('[[](/w3x w4x')]);
  assert.deepEqual(content([r1(4), r2(3), r1(5), r2(6)].join(' ')), [t('w4x [[](/w3x w5x [[](/w6x')]);
  // Each conflict read again checks the tokens before it against a browser's
  // (tokensAsBrowser): an unmatched ![ scans on, and a backtick has
  // markdown-it read the whole source's runs, once per source, not per check.
  // A lone backtick per pair would pair up across pairs, and its code span
  // would hide every other pair from the checks: a closed one in each pair
  // has every check meet a backtick.
  for (const pair of [`${r2(3)} ${r1(4)} `, `${r1(4)} ${r2(3)} `, `${r2(3)}${r1(4)}`, `${r2(3)} ${r1(4)} ![ `,
    `${r1(4)} ${r2(3)} ![ `, `${r1(4)} ${r2(3)} \`c\` `]) {
    const measure = (n) => {
      const source = pair.repeat(n);
      const start = threadCpu();
      read(source);
      return threadMicrosSince(start);
    };
    measure(250);
    // Linear is 4x; quadratic would be 16x. growthOver reads it from paired runs (decision 0020).
    const ratio = growthOver(6, measure, 250, 1000);
    assert.ok(ratio < 6, `4× input used ${ratio.toFixed(2)}× CPU: ${pair}`);
  }
});

test('a link a browser does not form, in a label the retry rereads, leaves that label a link (#3095, #3099)', () => {
  // The retry formed [</script>](javascript:) inside the outer label, so the
  // outer link ended there and its (<script>) was text whose raw text hid
  // w4x. A browser forms no link there: the outer link holds it as text.
  const wordsIn = (text) => text.match(/w\d+x/g) ?? [];
  const shows = (source) => assert.deepEqual(wordsIn(importWords(read(source))), wordsIn(browserWords(source)), source);
  const piece = '[![<script>][</script>](javascript:)](<script>)w4x';
  for (const source of [piece, `${piece} `, `w0x ${piece} w9x`, `${piece} [a](b) w5x`, `${piece} \`w5x\``,
    '[![<style>][</style>](javascript:)](<style>)w4x', '[![<script>][</script>](javascript:)](<style>)w4x', '[x![<script>][</script>](javascript:)](<script>)w4x']) {
    shows(source);
  }
  readsAsBrowser(piece);
  assert.deepEqual(content(piece), [t('![](javascript:)w4x')]);
  const measure = (n) => {
    const source = `${piece} `.repeat(n);
    const start = threadCpu();
    read(source);
    return threadMicrosSince(start);
  };
  measure(250);
  // Linear is 4x; quadratic would be 16x. growthOver reads it from paired runs (decision 0020).
  const ratio = growthOver(6, measure, 250, 1000);
  assert.ok(ratio < 6, `4× input used ${ratio.toFixed(2)}× CPU`);
});

test('the javascript: shape repeated, and with r1 before or after it, keeps each word, in linear time (#3095, #3099)', () => {
  // The first parse's raw text hid each later repeat, so the retry that
  // leaves such a link to its label read that repeat as the first parse did,
  // and its (<script>) hid the rest: main kept no w4x at all. Reading each
  // repeat again (chainRetry) went quadratic: each read again walked the rest
  // of the source. That retry now reads every label as a browser does, in one
  // pass, and leaves r1's image, which a browser does not form, to its label.
  const wordsIn = (text) => text.match(/w\d+x/g) ?? [];
  const shows = (source) => assert.deepEqual(wordsIn(importWords(read(source))), wordsIn(browserWords(source)), source);
  const js = (n) => `[![<script>][</script>](javascript:)](<script>)w${n}x`;
  const r1 = (n) => `[![<script>/*][</script>](javascript:)](<style>)w${n}x`;
  for (const separator of [' ', '']) {
    const pieces = (...made) => made.join(separator);
    shows(pieces(js(4), js(5)));
    shows(pieces(...Array.from({ length: 8 }, (_, k) => js(10 + k))));
    shows(pieces(r1(1), js(4)));
    shows(pieces(js(4), r1(1)));
    shows(pieces(r1(1), js(4), js(5)));
    shows(`w0x ${pieces(r1(1), js(4))} w9x`);
    shows(pieces(...Array.from({ length: 8 }, (_, k) => (k % 2 ? js : r1)(10 + k))));
    shows(pieces(...Array.from({ length: 8 }, (_, k) => (k % 2 ? r1 : js)(10 + k))));
  }
  shows(Array.from({ length: 1000 }, (_, k) => js(k)).join(' '));
  assert.deepEqual(content(`${js(4)} ${js(5)}`), [t('![](javascript:)w4x ![](javascript:)w5x')]);
  assert.deepEqual(content(`${r1(1)} ${js(4)}`), [t('![](javascript:)w1x ![](javascript:)w4x')]);
  // Where that retry is turned away, main's, which leaves only the links its
  // walks meet, still reads it as on main. Here a browser forms an empty link
  // in the image's alt ([</style>]()), which the import's alt does not: the
  // retry's tokens are not a browser's. Without main's retry, w4x was lost.
  const image = (raw) => `![[<${raw}>][</${raw}>]()](/i.png)`;
  shows(`w1x ${image('style')} w2x ${js(4)} w3x`);
  shows(`${js(4)} ${image('script')}`);
  assert.deepEqual(content(`w1x ${image('style')} w2x ${js(4)} w3x`),
    [t('w1x '), linked('/i.png', '[<style>]</style>'), t(' w2x ![](javascript:)w4x w3x')]);
  assert.deepEqual(content(`${js(4)} ${image('script')}`), [t('![](javascript:)w4x '), linked('/i.png', '[<script>]</script>')]);
  for (const piece of [`${js(4)} `, js(4), `${r1(1)} ${js(4)} `, `${js(4)} ${r1(1)} `]) {
    const measure = (n) => {
      const source = piece.repeat(n);
      const start = threadCpu();
      read(source);
      return threadMicrosSince(start);
    };
    measure(250);
    // Linear is 4x; quadratic would be 16x. growthOver reads it from paired runs (decision 0020).
    const ratio = growthOver(6, measure, 250, 1000);
    assert.ok(ratio < 6, `4× input used ${ratio.toFixed(2)}× CPU: ${piece}`);
  }
});

test('raw closes inside marks opened in the raw body scale with the source length (#3100)', () => {
  // One mark across many raw spans that the earlier close uncovers, and many short marks.
  const pieces = (repetitions) => [
    `w0x <script>*</script>${'<style>x</style> w1x '.repeat(repetitions)}w2x*</script> w3x`,
    `w0x ${'<script>*</script>w1x*</script> '.repeat(repetitions)}`.trimEnd(),
  ];
  const expected = (repetitions) => [
    [t(`w0x ${' w1x '.repeat(repetitions)}w2x w3x`)],
    [t(`w0x ${'w1x '.repeat(repetitions).trimEnd()}`)],
  ];
  const measure = (repetitions) => {
    const sources = pieces(repetitions);
    const start = threadCpu();
    const results = sources.map(content);
    const used = threadMicrosSince(start);
    assert.deepEqual(results, expected(repetitions));
    return used;
  };
  measure(2000);
  // Linear is 4x; quadratic would be 16x. growthOver reads it from paired runs (decision 0020).
  const ratio = growthOver(6, measure, 8000, 32000);
  assert.ok(ratio < 6, `4× input used ${ratio.toFixed(2)}× CPU`);
});

test('labels over unclosed comments and repeated raw openers scale with the source length (#3109)', () => {
  // Labels that start in the same raw text walk it to their end, and comments
  // with a missing or distant end restart markdown-it's search at each opener.
  const raw = '<script>/*[<!--<STYLE></script ><style><script>/*<script>/*<script>/*()<script>';
  const comment = '</script>()<script>/* **<!-- ]';
  // [source of n repetitions, its blocks, reads per measure]. A comment that
  // ends is read fast, so it is read more often for a steady measure.
  const shapes = [
    [(n) => `[${raw.repeat(n)}](u)`, [], 1],
    [(n) => `[${raw.repeat(n)}<style>]</style>](u)`, [], 1],
    [(n) => `[${comment.repeat(n)}</script>`, [{ type: 'paragraph', content: [t('[()')] }], 1],
    [(n) => `[${comment.repeat(n)}</script>-->`, [{ type: 'paragraph', content: [t('[()')] }], 8],
  ];
  for (const [shape, expected, reads] of shapes) {
    const measure = (repetitions) => {
      const source = shape(repetitions);
      const start = threadCpu();
      const results = Array.from({ length: reads }, () => read(source));
      const used = threadMicrosSince(start);
      for (const result of results) assert.deepEqual(result, expected, shape(1));
      return used;
    };
    measure(1000);
    // Linear is 4x; quadratic would be 16x. growthOver reads it from paired runs (decision 0020).
    const ratio = growthOver(6, measure, 4000, 16000);
    assert.ok(ratio < 6, `${shape(1)}: 4× input used ${ratio.toFixed(2)}× CPU`);
  }
});

test('raw openers in repeated enclosing suffixes scale with the source length', () => {
  const piece = '[a [<style>][</style>]() w3x](<style>) ';
  // Each suffix's <style> ends at the next piece's close, as in a browser (#3107).
  const expected = (repetitions) => [t('[a []() w3x](' + ' w3x]('.repeat(repetitions - 1))];
  const measure = (repetitions) => {
    const source = piece.repeat(repetitions);
    const start = threadCpu();
    const result = content(source);
    const used = threadMicrosSince(start);
    assert.deepEqual(result, expected(repetitions));
    return used;
  };
  measure(2000);
  // Linear is 4x; quadratic would be 16x. growthOver reads it from paired runs (decision 0020).
  const ratio = growthOver(6, measure, 8000, 32000);
  assert.ok(ratio < 6, `4× input used ${ratio.toFixed(2)}× CPU`);
  const source = piece.repeat(16000);
  assert.deepEqual(underBudget(2000, () => content(source)), expected(16000));
});

test('recovery for later raw closes scales across repeated labels', () => {
  const name = 'style';
  const close = closeTag(name);
  for (const escape of ['', '\\']) {
    const raw = '[a' + openTag(name) + escape + openTag('span') + '`' + close + '` and `hidden`';
    for (const label of [raw + close + '`keep` z](/x) ', raw + '](/x) ' + close + '`keep` z ']) {
      for (const repetitions of [1000, 2000, 4000, 8000]) {
        // Allow startup and collection at small sizes without loosening the large-input budget.
        const budget = Math.max(200, repetitions / 16);
        const [line] = underBudget(budget, () => parser.parseInline(label.repeat(repetitions), {}));
        const tokens = line.children;
        assert.equal(tokens.filter((token) => token.type === 'link_open' && token.attrGet('href') === '/x').length, repetitions);
        assert.equal(tokens.filter((token) => token.type === 'code_inline' && token.content === 'keep').length, repetitions);
      }
    }
  }
});

// Census v2 class F: a backtick in a <script> or <style> body pairs, or not, as the browser's
// markdown-it pairs it, and the raw text ends where a browser's does.
test('a backtick in raw text pairs as the browser markdown-it pairs it', () => {
  const close = closeTag('style');
  // Leaks on week 51: the close is code, so the raw text runs on.
  for (const source of [
    `w0x <style>/**\`${close}w1x\` w2x`,
    `w0x <style>a \`b${close} w1x \`w2x\` w3x`,
    `w0x <script>\`\`${closeTag('script')} w1x \`\` w2x`,
    `w0x <style>\`${close} w1x\` w2x ${close} w3x`,
    `w0x <style>\`${close} w1x\` w2x ${close} w3x \`w4x\` w5x`,
    `- w0x <style>\`${close} w1x\` w2x`,
    `| w0x <style>\`${close} w1x\` | w2x |\n| --- | --- |\n| w3x | w4x |`,
    `w0x <style>\`${close} w1x\` w2x\n\nw3x\n\n${close} w4x`,
  ]) readsAsBrowser(source);
  // Losses on week 51: no run pairs with the body's, or a mark pairs past the close.
  for (const source of [
    `w0x <style>~~\`\`\`${close}w1x~~${close}`,
    `w0x <script>**\`\`</script>w1x**</script >`,
    `w0x <script>_\`</SCRIPT>_ w1x</script>`,
    `w0x <style>\`${close} w1x`,
    `w0x <style>\\\`${close} w1x \` w2x`,
  ]) readsAsBrowser(source);
  // The close is code: the words after it hide, as in a browser.
  assert.deepEqual(content(`a <style>/**\`${close}b\` c`), [t('a ')]);
  // No run pairs with the body's: the raw text ends at the close, as before.
  assert.deepEqual(content(`a <style>\`x${close} b *c*`), [t('a  b '), { type: 'em', children: [t('c')] }]);
  // Where the browser's tokens past its close are the import's, the import reads on from it (its
  // code and marks kept); else from the close, the browser's text.
  assert.deepEqual(content(`a <style>\`${close} b\` c ${close} d \`e\``), [t('a  d '), code('e')]);
  assert.deepEqual(content(`a<style>~~\`\`\`${close}b~~${close}`), [t('ab')]);
  // A close only in code, with no close after it: the later blocks hide too.
  assert.deepEqual(read(`a <style>\`${close} b\`\n\nc\n\nd`), [{ type: 'paragraph', content: [t('a ')] }]);
  // Past the first <svg> line, the pass leaves the block as before; a browser hides the rest here too.
  readsAsBrowser(`<svg></svg>\n\nw0x <style>\`${close} w1x\` w2x`);
});

test('an inner raw-text tag leaves code after the outer closing tag intact, unless a backtick takes the close', () => {
  for (const [outer, inner] of [['script', 'style'], ['style', 'script']]) {
    const literal = `a</${inner}>b`;
    assert.deepEqual(content(`x <${outer}><${inner}></${outer}> \`${literal}\``), [t('x  '), { type: 'code', value: literal }]);
    const source = `x <${outer} title="a>b"><${inner} title='c>d'>\`\`</${outer}> \`\`${literal}\`c\`\``;
    // As in a browser: the backticks take the close into code, so the raw text runs to the end.
    assert.deepEqual(content(source), [t('x ')], source);
    readsAsBrowser(source);
    // In a link's label, as in a browser: the backticks take the close into code, so the raw text runs to the end.
    assert.deepEqual(content(`[${source}](/x)`), [linked('/x', 'x ')], source);
    assert.deepEqual(content(`x <${outer}>[a<${inner}>b](/x)<${inner}></${outer}> \`${literal}\``), [
      t('x  '), { type: 'code', value: literal },
    ]);
    const withBracket = `a]</${inner}>b`;
    assert.deepEqual(content(`x <${outer}>[<${inner}>]</${outer}> [\`${withBracket}\`](/x)`), [
      t('x  '), { type: 'link', href: '/x', children: [{ type: 'code', value: withBracket }] },
    ]);
  }
});

test('HTML blocks keep Unicode before raw-text tags and skip through the matching close tag', () => {
  assert.deepEqual(content('<div>İ<script>hidden</script>end</div>'), [t('İend')]);
  assert.deepEqual(content('<div>left<script>hidden</script-data>still hidden</script>right</div>'), [t('leftright')]);
  assert.deepEqual(content('<div>a<STYLE>hidden</STYLE>b<BR title="a>b">c</div>'), [t('ab c')]);
});

test('HTML flattening decodes entities within each text run', () => {
  assert.deepEqual(content('<div>&am<em>p;</em> &nb<!-- between -->sp; &amp;</div>'), [t('&amp; &nbsp; &')]);
});

test('a deeply nested empty inner link past the depth limit does not leak its href into the outer link label', () => {
  const deep = `<a href="/outer" title="Outer">before ${'<b>'.repeat(500)}<a href="/inner" title="Inner"></a>${'</b>'.repeat(500)} after</a>`;
  const { blocks } = readMarkdown(deep);
  assert.deepEqual(validate({ blocks }), { ok: true });
  assert.deepEqual(blocks, [{ type: 'paragraph', content: [{ type: 'link', href: '/outer', title: 'Outer', children: [t('before  after')] }] }]);
  assert.equal(JSON.stringify(blocks).includes('/inner'), false);
  assert.equal(JSON.stringify(blocks).includes('Inner'), false);

  // When the outer link itself sits past the depth limit, an empty inner link still emits no address.
  const flattened = read(`${'<b>'.repeat(500)}<a href="/outer" title="Outer">before <a href="/inner" title="Inner"></a> after</a>${'</b>'.repeat(500)}`);
  assert.equal(JSON.stringify(flattened).includes('/inner'), false);
  assert.equal(JSON.stringify(flattened).includes('before  after'), true);

  const bothEmpty = read(`${'<b>'.repeat(500)}<a href="/outer" title="Outer"><a href="/inner" title="Inner"></a></a>${'</b>'.repeat(500)}`);
  assert.equal(JSON.stringify(bothEmpty).includes('/inner'), false);
  assert.equal(JSON.stringify(bothEmpty).includes('/outer'), true);
});

test('in a table cell and a heading too; an HTML block is still its visible text', () => {
  const [table] = read('| a |\n| - |\n| <b>x</b> |');
  assert.ok(JSON.stringify(table).includes('{"type":"strong","children":[{"type":"text","value":"x"}]}'), JSON.stringify(table));
  assert.deepEqual(read('# A <em>b</em>')[0].content, [t('A '), { type: 'em', children: [t('b')] }]);
  assert.deepEqual(read('<div>a <b>c</b> d</div>'), [{ type: 'paragraph', content: [t('a c d')] }]);
});

test('a close inside a tag\'s attribute or a comment ends raw text, as in a browser (#3109)', () => {
  // parse5 gets each tag and comment as written, so raw text ends at the first close in one, and
  // the rest of that tag shows as text.
  assert.deepEqual(content('w0x <script>w1x<b title="</script>">w2x</b> w3x</script> w4x'), [t('w0x ">w2x w3x w4x')]);
  assert.deepEqual(content('w0x <script>w1x<!-- </script> -->w2x</script> w3x'), [t('w0x  -->w2x w3x')]);
  assert.deepEqual(content('w0x <style>w1x<!-- </style> -->w2x</style> w3x'), [t('w0x  -->w2x w3x')]);
  // Opened in a mark, the raw text is read as the browser's tokens give it; the import splits that
  // tag, so the words past the close are the browser's text, past the mark (its words, not its shape).
  assert.deepEqual(content('*m w0x <script>w1x<b title="</script>">w2x</b> w3x</script> w4x m*'), [
    { type: 'em', children: [t('m w0x ')] }, t('">w2x w3x w4x m'),
  ]);
  // A mark opened in the raw body closes with a tag, as with an earlier close in it (#3100).
  assert.deepEqual(content('w0x <script>*w1x<!-- </script> -->w2x* w3x</script> w4x'), [t('w0x  -->w2x w3x w4x')]);
  // In a double-escaped comment (<!--<script>) a close does not end the script; the attribute's does.
  assert.deepEqual(content('w0x <script><!--<script></script>--><b title="</script>">w1x</script> w2x'), [t('w0x ">w1x w2x')]);
  // In the label of a link opened in the raw body, which a browser reads as raw text: the rest of
  // the label shows, and the anchor's end tag is a stray one.
  assert.deepEqual(content('w0x <script>[w1x<!-- </script> -->w2x](u) w3x</script> w4x'), [t('w0x  -->w2x w3x w4x')]);
  // The rest of the tag holds a bare tag, read as one; an end tag's attributes are read to its '>'.
  assert.deepEqual(content('w0x <script><b title="</script><i>">w1x</script> w2x'), [t('w0x ">w1x w2x')]);
  assert.deepEqual(content('w0x <script><b title="</script x>">w1x</script> w2x'), [t('w0x ">w1x w2x')]);
  assert.deepEqual(content('w0x <style><b title=\'</style a="b>" c>\'>w1x</style> w2x'), [t("w0x '>w1x w2x")]);
  // Known losses: the later close stays where the import cannot read the rest as a browser does.
  // A link a browser does not form, whose anchor is no raw text; a '/' in the end tag; a rest
  // holding a tag with attributes.
  assert.deepEqual(content('w0x <script>[w1x<b title="</script>">w2x](javascript:x) w3x</script> w4x'), [t('w0x  w4x')]);
  assert.deepEqual(content('w0x <script><b title="</script/>">w1x</script> w2x'), [t('w0x  w2x')]);
  assert.deepEqual(content('w0x <script><b title="</script><i x>">w1x</script> w2x'), [t('w0x  w2x')]);
  // Known leak, as on main: a rest that opens raw text, where a browser hides w2x too.
  assert.deepEqual(content('w0x <script><b title="</script><style>">w1x</script> w2x'), [t('w0x  w2x')]);
  // Nor where the text after it reads unlike the import (#3109 review): a link a browser does not
  // form, whose title opens a comment that hides what follows; a comment parse5 ends at --!>.
  assert.deepEqual(content('Note <style>*<!-- </style> -->[a](javascript:x "<!--") private salary 90000 --> end'), [t('Note ')]);
  assert.deepEqual(content('w0x<script type=x><b e="</script >"><!-- w3x --!><Style><!-->*w6x'), [t('w0x')]);
});

test('a close in the label of a link opened in raw text ends it, though a later close follows (#3109)', () => {
  // A browser reads the anchor's opening tag as raw text: its label's close ends the script, and the
  // later close is a stray tag.
  assert.deepEqual(content('w0x <script>*[x</script>w1x*](u) w2x</script> w3x'), [t('w0x w1x* w2x w3x')]);
  assert.deepEqual(content('w0x <style> [w1x</style>w2x](/u) w3x </style> w4x'), [t('w0x w2x w3x  w4x')]);
});

test('an image\'s alt shows the HTML in it as written, as a browser shows the alt (#3109)', () => {
  // A raw tag's text, a comment and an attribute are all part of an alt, an attribute itself.
  assert.deepEqual(read('![w1x<script>w2x</script>w3x](/i.png)'), [{ type: 'image', src: '/i.png', alt: 'w1x<script>w2x</script>w3x' }]);
  assert.deepEqual(read('![w1x<!-- w2x -->](/i.png)'), [{ type: 'image', src: '/i.png', alt: 'w1x<!-- w2x -->' }]);
  assert.deepEqual(content('w0x ![a<script>w1x](/i.png) w2x'), [t('w0x '), linked('/i.png', 'a<script>w1x'), t(' w2x')]);
  // An escape and an entity read as in a browser's alt.
  assert.deepEqual(read('![\\<b> &amp; <i>](/i.png)'), [{ type: 'image', src: '/i.png', alt: '<b> & <i>' }]);
  // Where a browser forms no such image, the alt is the words, as before.
  assert.deepEqual(content('w0x ![a<script>w1x]</script>](/i.png) w2x'), [t('w0x '), linked('/i.png', 'a'), t(' w2x')]);
});

test('an inline <img> with alt text reads as ![alt](src): a link to it labelled by its alt', () => {
  assert.deepEqual(content('See <img src="/logo.png" alt="Logo"> here'), [t('See '), linked('/logo.png', 'Logo'), t(' here')]);
  assert.deepEqual(content('See <img src="/logo.png" alt="Logo"> here'), content('See ![Logo](/logo.png) here'));
  // Quoted, single-quoted, bare and upper-case attributes, a closing slash; the first alt and src win.
  for (const tag of ["<img alt='Logo' src='/logo.png'>", '<IMG SRC=/logo.png ALT=Logo />', '<img src="/logo.png" alt="Logo" alt="Other" src="/b.png"/>', '<img\nsrc="/logo.png"\nalt="Logo">'])
    assert.deepEqual(content(`a ${tag} b`), [t('a '), linked('/logo.png', 'Logo'), t(' b')], tag);
  // An entity in the alt or src is decoded, and its spaces fold, as a browser shows it.
  assert.deepEqual(content('a <img src="/a.png?x=1&amp;y=2" alt="Tom &amp;\n  Jerry &#33;"> b'), [t('a '), linked('/a.png?x=1&y=2', 'Tom & Jerry !'), t(' b')]);
  // In a link, a mark or code, as its Markdown form reads there.
  assert.deepEqual(content('<a href="/u"><img src="/a.png" alt="Logo"></a>'), content('[![Logo](/a.png)](/u)'));
  assert.deepEqual(content('[<img src="/a.png" alt="Logo">](/u)'), content('[![Logo](/a.png)](/u)'));
  assert.deepEqual(content('<b><img src="/a.png" alt="Logo"></b>'), content('**![Logo](/a.png)**'));
  assert.deepEqual(content('a <code>x <img alt="y"></code>'), [t('a '), code('x y')]);
  // A heading or table cell reads the same.
  assert.deepEqual(read('# Hi <img src="/a.png" alt="Logo">'), [{ type: 'heading', level: 1, content: [t('Hi '), linked('/a.png', 'Logo')] }]);
  assert.deepEqual(read('| a |\n|---|\n| <img alt="Logo"> |')[0].rows, [[[t('Logo')]]]);
});

test('an inline <img> whose address is refused or missing keeps its alt as words, and the address never reaches the output', () => {
  const unsafe = ['javascript:alert(1)', ' JaVaScRiPt:x', 'java&#x09;script:x', '&#106;avascript:x', 'vbscript:x', 'data:text/html,<b>x</b>', '//evil.example/a.png', ''];
  for (const src of unsafe) {
    for (const md of [`a <img src="${src}" alt="Logo"> b`, `<a href="/u"><img src="${src}" alt="Logo"></a>`, `**<img alt="Logo" src='${src}'>**`]) {
      const blocks = read(md);
      const json = JSON.stringify(blocks);
      assert.match(json, /Logo/, md);
      assert.doesNotMatch(json, /script:|data:text|evil\.example|&#/i, md);
      if (!md.startsWith('<a ')) assert.doesNotMatch(json, /"href"/, md);
    }
    assert.deepEqual(content(`a <img src="${src}" alt="Logo"> b`), [t('a Logo b')], src);
  }
  assert.deepEqual(content('a <img alt="Logo"> b'), [t('a Logo b')]);
  assert.deepEqual(content('a <img src="javascript:x" alt="Logo"> b'), content('a ![Logo](javascript:x) b'));
});

test('an <img> with an empty, blank or missing alt shows no text, as in a browser, and reads as before', () => {
  for (const alt of ['alt=""', 'alt="   "', 'alt', ''])
    for (const src of ['src="/a.png"', 'src="javascript:x"', '']) assert.deepEqual(content(`a <img ${src} ${alt}> b`), [t('a  b')], `${src} ${alt}`);
});

test('an <img> a browser does not show, or shows as text, keeps no alt (as before)', () => {
  // In raw text or a comment it is hidden.
  assert.deepEqual(content('a <script><img alt="w1x"></script> b'), [t('a  b')]);
  assert.deepEqual(content('a <!-- <img alt="w1x"> --> b'), [t('a  b')]);
  assert.deepEqual(read('<div><style><img alt="w1x"></style></div>'), []);
  // In a <template>, <select> or <textarea> left open, in its block or a later one, a browser shows none or the
  // tag as text: no alt shows.
  assert.deepEqual(content('a <template><img alt="w1x"></template> b'), [t('a  b')]);
  assert.deepEqual(read('<div><select><img alt="w1x"></div>'), []);
  for (const open of ['<template>', '<select>', '<textarea>', '<noscript>'])
    assert.doesNotMatch(JSON.stringify(read(`${open}\n\na <img alt="w1x"> b\n\n<p><img alt="w2x"></p>`)), /w1x|w2x/, open);
  // An <svg> or <math> left open: the paragraph's <p> takes the browser out of it, so both alts show.
  for (const open of ['<svg>', '<math>']) assert.deepEqual(read(`${open}\n\na <img alt="w1x"> b\n\n<p><img alt="w2x"></p>`).length, 2, open);
  for (const open of ['<svg>', '<math>']) assert.match(JSON.stringify(read(`${open}\n\na <img alt="w1x"> b\n\n<p><img alt="w2x"></p>`)), /w1x[^]*w2x/, open);
  // An <img> a browser takes out of <svg> or <math> shows its alt in that block.
  assert.deepEqual(content('a <svg><img alt="w1x"></svg> b'), [t('a w1x b')]);
});

// The words a browser shows for md (markdown-it, then parse5): text and image alt, not script, style
// or template text.
const shownWords = (md) => {
  const walk = (node) => {
    if (node.nodeName === '#text') return node.value;
    if (node.tagName === 'script' || node.tagName === 'style') return '';
    if (node.tagName === 'img') return ` ${node.attrs.find((a) => a.name === 'alt')?.value ?? ''} `;
    return (node.childNodes ?? []).map(walk).join(' ');
  };
  return walk(parseFragment(browserMarkdown.render(md))).match(/w\d+x/g) ?? [];
};
const importedWords = (value, key = '') => {
  if (typeof value === 'string') return key === 'src' || key === 'href' || key === 'type' ? [] : (value.match(/w\d+x/g) ?? []);
  if (Array.isArray(value)) return value.flatMap((v) => importedWords(v, key));
  return value && typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => importedWords(v, k)) : [];
};

const addresses = (value, key = '') => {
  if (typeof value === 'string') return key === 'src' || key === 'href' ? [value] : [];
  if (Array.isArray(value)) return value.flatMap((v) => addresses(v, key));
  return value && typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => addresses(v, k)) : [];
};

test('an <img> alt shows no word a browser hides and no refused address, and is lost only past an element it reads unlike the body', () => {
  const next = seeded(3109);
  const pick = (choices) => choices[next(choices.length)];
  let n = 0;
  const w = () => `w${n++}x`;
  const img = () => {
    const src = pick(['src="/a.png"', 'src=a.png', 'src="javascript:alert(1)"', 'src="&#106;avascript:x"', 'src="data:text/html,x"', 'src=""', '']);
    const alt = pick([`alt="${w()}"`, `alt='${w()} ${w()}'`, `alt=${w()}`, `alt="${w()} &amp; ${w()}"`, 'alt=""', 'alt', '', `ALT="a>${w()}"`]);
    return `<${pick(['img', 'IMG'])} ${next(2) ? `${src} ${alt}` : `${alt} ${src}`}${pick(['', ' /'])}>`;
  };
  const piece = () => pick([
    () => `${w()} ${img()} ${w()}`, () => `${w()} <a href="/u">${img()}</a>`, () => `${w()} [${img()}](javascript:x)`, () => `**${img()}** ${w()}`,
    () => `${w()} <script>${img()}</script> ${w()}`, () => `${w()} <!-- ${img()} --> ${w()}`, () => `<p>${img()}</p>`, () => `<div>${w()} ${img()}${img()}</div>`,
    () => `<figure>${img()}<figcaption>${w()}</figcaption></figure>`, () => `| a |\n|---|\n| ${img()} |`, () => `# ${w()} ${img()}`,
    () => `<${pick(['template', 'select', 'textarea', 'svg', 'math'])}>${img()}`, () => `${w()} <svg>${img()}</svg>`,
  ])();
  const guard = /<(?:template|select|textarea|svg|math)\b/i;
  underBudget(1500, () => {
    for (let i = 0; i < 400; i++) {
      n = 0;
      const md = Array.from({ length: 1 + next(3) }, piece).join('\n\n');
      const blocks = read(md);
      // The words of each <img> alt: other words' leaks and losses are other shapes' (raw-html-fuzz.test.mjs).
      const alts = new Set([...md.matchAll(/<img\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)].flatMap((m) => m[1].match(/w\d+x/g) ?? []));
      const shown = new Set(shownWords(md).filter((word) => alts.has(word)));
      const kept = importedWords(blocks).filter((word) => alts.has(word));
      assert.deepEqual(kept.filter((word) => !shown.has(word)), [], `leak: ${md}`);
      for (const url of addresses(blocks)) assert.doesNotMatch(url, /script:|data:|^\/\//i, md);
      const lost = [...shown].filter((word) => !kept.includes(word));
      if (lost.length) assert.match(md, guard, `lost ${lost}: ${md}`);
    }
  });
});

test('an <img> past a closed <svg>, <math>, <template>, <select> or <textarea> shows its alt, as a browser does', () => {
  const same = (md) => assert.deepEqual(importedWords(read(md)).sort(), [...new Set(shownWords(md))].sort(), md);
  // An inline icon, then a linked badge in a later block (census v2, class A).
  same('w0x <svg width="12" height="12"><path d="M0 0h12v12H0z"/></svg> w1x\n\n<a href="https://e.x"><img src="b.svg" alt="w2x"></a>');
  same('<p align="center">\n  <svg width="400" height="80"><rect width="400" height="80"/><text x="10" y="40">w0x</text></svg>\n</p>\n\nw1x <img src="i.svg" alt="w2x" height="14"> w3x');
  same('<svg viewBox="0 0 100 20">\n  <style>\n    .t { font: 12px sans-serif; }\n  </style>\n  <text class="t" x="0" y="15">w0x</text>\n</svg>\n\nw1x <img alt="w2x">');
  // KaTeX-style <math>, its <mi> an integration point.
  same('<math display="block"><mrow><mi>w0x</mi><mo>=</mo><mn>2</mn></mrow></math>\n\nw1x <img alt="w2x">');
  same('w0x <math><semantics><mi>x</mi><annotation encoding="application/x-tex">x</annotation></semantics></math>\n\n- w1x <img alt="w2x">');
  // A closed <template>, <select> or <textarea>, and the tag's name in an attribute or a comment.
  same('a <template>w0x</template> w1x\n\n<img alt="w2x">');
  same('<select><option>w0x</option></select>\n\n<p><img alt="w1x"></p>');
  same('w0x <textarea>w1x</textarea> w2x\n\n> w3x <img alt="w4x">');
  same('<b title="<template>">w0x</b>\n\n<img alt="w1x">');
  same('w0x <!-- <svg> -->\n\n# w1x <img alt="w2x">');
  same('| a |\n|---|\n| <svg></svg> w0x |\n\nw1x <img alt="w2x">');
  // Still none where the browser is in a <template> or <select>, or a raw text, a later block too.
  for (const md of ['<template>\n\n<img alt="w1x">', 'a <template>\n\nb <img alt="w1x">', '<select>\n\n<p><img alt="w1x"></p>',
    '<svg><template>\n\n</svg> <template>\n\n<img alt="w1x">', '<b title="<template>\n\n<img alt="w1x">', '<style>\n\n<img alt="w1x">',
    '<template><svg></svg>\n\n<img alt="w1x">', '<template></template><template>\n\nw2x <img alt="w1x">',
    // A <select> a table cell's end closes, then one left open; a <select> in a <template> in one; a quote left open.
    '| a |\n|---|\n| <select><option> w0x |\n\n<p><select><option>\n</p>\n\n<div>\n<img alt="w1x">\n</div>',
    'w0x <select><template/>\n\n<select>\n\n</template>\n\nw2x <img alt="w1x">', '<svg></svg>\n\n<div>\n<b title="<template>\n<img alt=w1x>\n</div>',
    // An HTML block whose comment a browser ends early (<!-->, <!--->, --!>), then a <select> it opens and closes
    // again: past a <template> as written, the import reads that comment on to its --> (census, week 50).
    '<b title="<template>">w0x\n<!--><select><!--><img alt="w1x"><select>', '<template></template>\n\n<div>\n<!---><select><!---><img alt="w1x"></select>\n</div>',
    '<template></template>\n\n<!-- a --!><select> --><img alt="w1x"><select>'])
    assert.doesNotMatch(JSON.stringify(read(md)), /w1x/, md);
});

test('an <img> alt after svg, math, template or select, in a block or past it, shows no word a browser hides', () => {
  let next;
  const pick = (choices) => choices[next(choices.length)];
  let n = 0;
  const w = () => `w${n++}x`;
  const img = () => pick([`<img alt="${w()}">`, `<img src="i.png" alt='${w()} ${w()}'>`, `<IMG ALT=${w()}>`, `<a href="u"><img alt="${w()}"></a>`, `<img alt="a>${w()}"/>`]);
  const before = () => pick(['<svg><path d="M0 0"/></svg>', '<svg><title>t</title></svg>', '<svg><style>.a{}</style></svg>', '<math><mi>x</mi></math>',
    '<template>t</template>', '<select><option>o</option></select>', '<textarea>t</textarea>', '<b title="<template>">b</b>', '<!-- <svg> -->',
    '<svg>', '<math><mi>', '<template>', '<select>', '<textarea>', '<svg><style>', '<svg><title>', '<b title="<template>', '<!--', '<style>',
    '<svg></p>', '<svg><b>', '<template><svg>', '<svg><template>', '</template>', '</svg>', '<svg/>', '<math/>']);
  const block = () => pick([() => `${w()} ${before()} ${w()}`, () => `${w()} ${img()} ${w()}`, () => `${before()} ${img()}`, () => `${before()}\n${img()}`,
    () => `<div>\n${before()} ${img()}\n</div>`, () => `<p>${img()}</p>`, () => `- ${w()} ${img()}`, () => `> ${before()}`, () => `| a |\n|---|\n| ${before()} ${img()} |`]);
  underBudget(1500, () => {
    for (const seed of [3109, 9101, 4242, 1234]) {
      next = seeded(seed);
      for (let i = 0; i < 100; i++) {
        n = 0;
        const md = Array.from({ length: 2 + next(4) }, () => block()()).join(pick(['\n\n', '\n']));
        const shown = new Set(shownWords(md));
        const alts = new Set([...md.matchAll(/<img\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)].flatMap((m) => m[1].match(/w\d+x/g) ?? []));
        const leaked = importedWords(read(md)).filter((word) => alts.has(word) && !shown.has(word));
        assert.deepEqual(leaked, [], `leak: ${md}`);
      }
    }
  });
});

test('images whose labels hold HTML, one after another, read in linear time (#3099)', () => {
  // A browser's reading of each such image (browser_alt) used to index the whole paragraph's
  // ']'s again: quadratic in the images (main: 2000 to 8000 pieces read about 10x).
  const shapes = [
    ['![a<b>w1x</b>](u)', 'w1x'],
    ['![[<script>![<style>]</style>](x)]()w7x', 'w7x'],
  ];
  for (const [piece, word] of shapes) {
    const source = (n) => `${piece} `.repeat(n);
    assert.equal((JSON.stringify(content(source(64))).match(new RegExp(word, 'g')) ?? []).length, 64, piece);
    const measure = (n) => {
      const text = source(n);
      const start = threadCpu();
      fromMarkdown(text);
      return threadMicrosSince(start);
    };
    measure(500);
    // Linear is 4x; quadratic would be 16x. growthOver reads it from paired runs (decision 0020).
    const ratio = growthOver(6, measure, 2000, 8000);
    assert.ok(ratio < 6, `${piece}: 4× input used ${ratio.toFixed(2)}× CPU`);
  }
});

test('an <img> past many closed <svg>s and <template>s reads in linear time', () => {
  const shapes = [
    (k) => 'w <svg><path d="M0 0"/></svg> w\n\nw <img alt="a"> w\n\n'.repeat(k),
    (k) => `w <template>t</template> ${'w <math><mi>x</mi></math> <img alt="a"> *e* [a](u) '.repeat(k)}`,
    (k) => '<div>\n<svg><title>t</title></svg>\n</div>\n\n- <select><option>o</option></select> <img alt="a">\n'.repeat(k),
  ];
  for (const shape of shapes) {
    const measure = (k) => {
      const source = shape(k);
      const start = threadCpu();
      fromMarkdown(source);
      const used = threadMicrosSince(start);
      return used;
    };
    measure(100);
    // Linear is 4x; quadratic would be 16x. growthOver reads it from paired runs (decision 0020).
    const ratio = growthOver(6, measure, 250, 1000);
    assert.ok(ratio < 6, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 40)}`);
  }
});

test('many <img> tags read in linear time', () => {
  const run = Array.from({ length: 4000 }, (_, i) => `w <img src="/a${i}.png" alt="a${i} &amp; b">`).join(' ');
  assert.equal(underBudget(500, () => content(run)).length, 8000);
  const block = `<div>\n${Array.from({ length: 4000 }, (_, i) => `w <img alt="a${i}" src="javascript:x">`).join('\n')}\n</div>`;
  assert.match(underBudget(300, () => read(block))[0].content[0].value, /a3999$/);
});
