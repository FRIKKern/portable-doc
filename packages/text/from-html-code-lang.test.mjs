// SPDX-License-Identifier: Apache-2.0
// readHtml keeps a code block's language when the page's highlighter put it on a wrapper: GitHub's
// highlight-source-js, Sphinx's highlight-python, Jekyll's language-ruby highlighter-rouge and
// Hugo's data-lang. Classes on the <pre> and <code> still win.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { readHtml } from './index.js';

const read = (html) => {
  const out = readHtml(html);
  assert.deepEqual(validate({ blocks: out.blocks }), { ok: true }, html);
  return out.blocks;
};
const block = (value, lang) => (lang ? { type: 'code', value, lang } : { type: 'code', value });

test('GitHub, Sphinx, Jekyll and Hugo wrappers each give the code block its language', () => {
  const cases = [
    ['<div class="highlight highlight-source-js notranslate"><pre>const a = 1;</pre></div>', 'const a = 1;', 'js'],
    ['<div class="highlight-python notranslate"><div class="highlight"><pre><span></span>x = 1</pre></div></div>', 'x = 1', 'python'],
    ['<div class="language-ruby highlighter-rouge"><div class="highlight"><pre class="highlight"><code>puts 1</code></pre></div></div>', 'puts 1', 'ruby'],
    ['<div class="highlight"><pre tabindex="0" class="chroma"><code data-lang="go">x := 1</code></pre></div>', 'x := 1', 'go'],
    ['<div class="highlight" data-lang="Go"><pre>x := 1</pre></div>', 'x := 1', 'go'],
    ['<div class="highlight highlight-text-shell-session"><pre>$ ls</pre></div>', '$ ls', 'shell-session'],
    ['<div class="highlight highlight-source-c++"><pre>int a;</pre></div>', 'int a;', 'c++'],
  ];
  for (const [html, value, lang] of cases) assert.deepEqual(read(html), [block(value, lang)], html);
});

test('a class on the pre or its code wins over a wrapper', () => {
  assert.deepEqual(read('<div class="highlight-source-js"><pre class="language-ts">let a;</pre></div>'), [block('let a;', 'ts')]);
  assert.deepEqual(read('<div class="highlight-python"><pre><code class="lang-rb">p 1</code></pre></div>'), [block('p 1', 'rb')]);
});

test('a wrapper word with odd characters is refused, and a plain pre has no language', () => {
  assert.deepEqual(read('<div class="highlight-a{b}"><pre>x</pre></div>'), [block('x')]);
  assert.deepEqual(read('<div class="highlight" data-lang="go lang"><pre>x</pre></div>'), [block('x')]);
  assert.deepEqual(read('<div class="highlight-\u00e9t\u00e9"><pre>x</pre></div>'), [block('x')]);
  assert.deepEqual(read('<pre>x</pre>'), [block('x')]);
  assert.deepEqual(read('<div class="highlight notranslate"><pre>x</pre></div>'), [block('x')]);
  assert.deepEqual(read('<div class="highlight-highlight"><pre>x</pre></div>'), [block('x')]);
});

test('language-x on a wrapper reads only beside highlighter-rouge, and only two wrappers up', () => {
  assert.deepEqual(read('<div class="language-ruby"><pre>x</pre></div>'), [block('x')]);
  assert.deepEqual(read('<div class="highlight-python"><div><div><pre>x</pre></div></div></div>'), [block('x')]);
});

test('{ } < > in the code stay text', () => {
  const html = '<div class="highlight highlight-source-js"><pre>if (a &lt; b) { f(&lt;i&gt;); }</pre></div>';
  assert.deepEqual(read(html), [block('if (a < b) { f(<i>); }', 'js')]);
});
