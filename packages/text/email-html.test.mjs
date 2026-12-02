import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { toEmailHtml } from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const golden = fs.readFileSync(path.join(root, 'goldens', 'email.html'), 'utf8');

/** The style attribute of the first `<tag …>` in `html` that has one, or null. */
const styleOf = (html, tag) => html.match(new RegExp(`<${tag}\\b[^>]*?\\sstyle="([^"]*)"`))?.[1] ?? null;

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const doc = {
  blocks: [
    { type: 'heading', level: 1, text: 'Heading One' },
    { type: 'heading', level: 2, text: 'Heading Two' },
    { type: 'heading', level: 3, text: 'Heading Three' },
    { type: 'paragraph', content: [text('bold text', ['bold']), text(' and '), text('a link', [{ type: 'link', href: 'https://example.com' }]), text(' and '), text('inline & <code>', ['code'])] },
    { type: 'list', items: [{ content: [text('first bullet')] }, { content: [text('second bullet')], children: [{ type: 'list', items: [{ content: [text('nested item')] }] }] }] },
    { type: 'ordered-list', items: [{ content: [text('step one')] }, { content: [text('step two')] }] },
    { type: 'table', head: ['Name', 'Role'], rows: [['Ada', 'Engineer'], ['Grace', 'Admiral']] },
    { type: 'divider' },
    { type: 'image', src: 'https://example.com/a.png', alt: 'an image', width: 640, height: 480 },
  ],
};

test('each element takes the style goldens/email.html gives its tag', () => {
  const out = toEmailHtml(doc);
  for (const tag of ['div', 'h1', 'h2', 'h3', 'p', 'span', 'a', 'code', 'ul', 'ol', 'li', 'table', 'th', 'td', 'hr', 'img']) {
    const want = styleOf(golden, tag);
    assert.ok(want, `the golden styles <${tag}>`);
    assert.equal(styleOf(out, tag), want, `<${tag}>`);
  }
  assert.match(out, /^<div style="max-width:600px;/);
  assert.ok(out.includes('<a href="https://example.com" style="color:#1e5347;text-decoration:underline">a link</a>'));
  assert.ok(out.includes('inline &amp; &lt;code&gt;</code>'));
  assert.ok(out.includes('<img src="https://example.com/a.png" alt="an image" style="max-width:100%;height:auto" width="640" height="480">'));
  assert.ok(out.includes('<table role="presentation" '));
  assert.ok(out.includes('<li style="margin:4pt 0 0"><span>second bullet</span><ul '), 'a nested list sits in its item');
  // No class for a mail app to drop.
  assert.doesNotMatch(out, /\sclass=/);
});

test('a link keeps only an http, https or mailto address; its words stay either way', () => {
  const link = (href) => toEmailHtml([{ type: 'paragraph', content: [text('go', [{ type: 'link', href }])] }]);
  assert.ok(link('mailto:team@example.com').includes('<a href="mailto:team@example.com"'));
  assert.ok(link('https://example.com/?a=1&b="2"').includes('href="https://example.com/?a=1&amp;b=&quot;2&quot;"'));
  for (const bad of ['javascript:alert(1)', 'java\nscript:alert(1)', ' data:text/html,x', '/relative', '//host.example']) {
    const out = link(bad);
    assert.doesNotMatch(out, /<a /, bad);
    assert.ok(out.includes('>go</p>'), bad);
  }
  assert.doesNotMatch(toEmailHtml([{ type: 'image', src: 'javascript:alert(1)', alt: 'x' }]), /<img/);
});

test('text is escaped, and an empty or odd doc is the bare column', () => {
  assert.ok(toEmailHtml([{ type: 'paragraph', text: '<script>alert("x")</script>' }]).includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'));
  const empty = `<div style="${styleOf(golden, 'div')}"></div>`;
  for (const odd of [[], null, 'text', { blocks: 'no' }, [null, 3, { type: 'paragraph' }]]) assert.equal(toEmailHtml(odd), empty);
});

test('render --format email prints the column, with --section and -o as for html', () => {
  const bin = path.join(root, 'packages', 'cli', 'bin', 'portable-doc.mjs');
  const input = JSON.stringify({
    blocks: [
      { type: 'heading', level: 2, text: 'Install' },
      { type: 'paragraph', text: 'Run the installer once.' },
      { type: 'heading', level: 2, text: 'Use' },
      { type: 'paragraph', text: 'Open the harbour map.' },
    ],
  });
  const r = spawnSync(process.execPath, [bin, 'render', '--format', 'email', '--section', 'install'], { cwd: root, input, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.startsWith('<div style="max-width:600px;'), r.stdout);
  assert.ok(r.stdout.includes(`<h2 style="${styleOf(golden, 'h2')}">Install</h2>`));
  assert.ok(!r.stdout.includes('harbour'), 'the section ends at Use');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'email-'));
  const file = path.join(dir, 'mail.html');
  const w = spawnSync(process.execPath, [bin, 'render', '--format', 'email', '-o', file], { cwd: root, input, encoding: 'utf8' });
  assert.equal(w.status, 0, w.stderr);
  assert.equal(w.stdout, '');
  assert.ok(fs.readFileSync(file, 'utf8').includes('Open the harbour map.'));
  fs.rmSync(dir, { recursive: true });
});

// Blocks with no form of their own in an email: each is its plain text, as paragraphs.
const p = (value) => ({ type: 'paragraph', content: [text(value)] });
const KEPT = [
  { type: 'tabs', tabs: [{ label: 'macOS', blocks: [p('brew install harbour')] }, { label: 'Linux', blocks: [p('curl the installer')] }] },
  { type: 'steps', steps: [{ title: 'Claim the task', blocks: [p('Run the board.')] }, { title: 'Stamp evidence' }] },
  { type: 'footnote', notes: [{ id: 'fn1', text: 'The board updates live.' }, { id: 'fn2', text: 'You always feel progress.' }] },
];
const KEPT_WORDS = ['macOS', 'brew', 'install', 'harbour', 'Linux', 'curl', 'installer', 'Claim', 'task', 'Run', 'board', 'Stamp', 'evidence', 'The', 'updates', 'live', 'You', 'always', 'feel', 'progress'];

test('tabs, steps and a footnote keep every word, as paragraphs styled as the golden styles <p>', () => {
  const out = toEmailHtml(KEPT);
  const shown = out.replace(/<[^>]*>/g, ' ');
  assert.deepEqual(KEPT_WORDS.filter((w) => !new RegExp(`(^|[^\\p{L}])${w}([^\\p{L}]|$)`, 'u').test(shown)), []);
  assert.ok(out.includes(`<p style="${styleOf(golden, 'p')}">`), out);
  assert.doesNotMatch(out, /\sclass=/);
  // Each block alone keeps its words too: none reads as nothing.
  for (const b of KEPT) assert.notEqual(toEmailHtml([b]), `<div style="${styleOf(golden, 'div')}"></div>`, b.type);
});
