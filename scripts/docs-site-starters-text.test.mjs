import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { TEMPLATES } from '../packages/cli/templates.js';
import { startersBody } from './lib/docs-starters.mjs';

const escaped = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const md = (doc) => toMarkdown(doc, { frontMatter: true });
const text = (doc) => toPlainText(doc);

test('each starter shows its Markdown, opening with front matter, then its plain text, after its JSON', () => {
  const html = startersBody(TEMPLATES, () => '', md, text);
  for (const [name, { make }] of Object.entries(TEMPLATES)) {
    const section = new RegExp(`<section class="starter" id="${name}">([^]*?)</section>`).exec(html)?.[1];
    assert.ok(section, `no section for ${name}`);
    const doc = make(name.charAt(0).toUpperCase() + name.slice(1));
    assert.ok(md(doc).startsWith(`---\ntitle: `), `${name}: Markdown does not open with front matter`);
    const json = section.indexOf(escaped(JSON.stringify(doc, null, 2)));
    const markdown = section.indexOf(`<h3>Markdown</h3><pre class="source"><code>${escaped(md(doc))}</code></pre>`);
    const plain = section.indexOf(`<h3>Plain text</h3><pre class="source"><code>${escaped(text(doc))}</code></pre>`);
    assert.ok(json >= 0 && markdown > json && plain > markdown, `${name}: JSON, Markdown and plain text not in that order (${json}, ${markdown}, ${plain})`);
  }
});

test('a starter title holding <b> stays escaped in its Markdown and its plain text', () => {
  const templates = { bold: { about: 'bold', make: () => ({ title: 'A <b>bold</b> one', blocks: [{ type: 'heading', level: 1, content: [{ type: 'text', value: 'A <b>bold</b> one' }] }] }) } };
  const html = startersBody(templates, () => '', md, text);
  assert.ok(!html.includes('<b>'), 'a raw <b> reached the page');
  const [markdown, plain] = [/<h3>Markdown<\/h3><pre class="source"><code>([^]*?)<\/code>/, /<h3>Plain text<\/h3><pre class="source"><code>([^]*?)<\/code>/].map((re) => re.exec(html)?.[1]);
  assert.ok(markdown?.includes('&lt;b&gt;bold&lt;/b&gt;'), `Markdown: ${markdown}`);
  assert.ok(markdown.startsWith('---\ntitle: '), `Markdown has no front matter: ${markdown}`);
  assert.ok(plain?.includes('&lt;b&gt;bold&lt;/b&gt;'), `plain text: ${plain}`);
});
