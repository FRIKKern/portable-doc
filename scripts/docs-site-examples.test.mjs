import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { generateDocsSite } from './generate-docs-site.mjs';
import { examplesBody, firstParagraph, readExamples, writeExamples } from './lib/docs-examples.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-examples-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const cardsOf = (html) => [...html.matchAll(/<article class="card example" id="([^"]+)">([^]*?)<\/article>/g)];

test('examplesBody gives one card per entry with its about line, its command and its GitHub folder', () => {
  const html = examplesBody([
    { name: 'alpha', about: 'Serves `docs/` over HTTP.', command: 'npm start' },
    { name: 'beta', about: 'Checks docs in CI.', command: 'npm test' },
  ]);
  const cards = cardsOf(html);
  assert.deepEqual(cards.map((card) => card[1]), ['alpha', 'beta']);
  assert.ok(cards[0][2].includes('<p>Serves <code>docs/</code> over HTTP.</p>'));
  assert.ok(cards[0][2].includes('cd examples/alpha &amp;&amp; npm start'));
  assert.ok(cards[1][2].includes('cd examples/beta &amp;&amp; npm test'));
  assert.ok(cards[1][2].includes('<a href="https://github.com/FRIKKern/portable-doc/tree/main/examples/beta">'));
});

test('the page says to run each example from a clone of the repo, not to copy its folder out', () => {
  const html = examplesBody([{ name: 'alpha', about: 'A.', command: 'npm start' }, { name: 'bare', about: 'B.', command: '' }]);
  const lede = html.match(/<p class="lede">([^]*?)<\/p>/)[1];
  assert.doesNotMatch(lede, /copy/i);
  assert.match(lede, /git clone https:\/\/github\.com\/FRIKKern\/portable-doc &amp;&amp; cd portable-doc &amp;&amp; npm ci/);
  for (const [, name, card] of cardsOf(html)) assert.match(card, /From a clone of the repo, after <code>npm ci<\/code> at its root/, `${name}: no clone line`);
});

test('a README paragraph or command holding HTML is escaped', () => {
  const html = examplesBody([{ name: 'x', about: 'a <b>bold</b> & "loud" `<i>` one', command: 'npm run <s>' }]);
  assert.ok(!html.includes('<b>') && !html.includes('<i>') && !html.includes('<s>'));
  assert.ok(html.includes('a &lt;b&gt;bold&lt;/b&gt; &amp; &quot;loud&quot; <code>&lt;i&gt;</code> one'));
  assert.ok(html.includes('npm run &lt;s&gt;'));
});

test('firstParagraph skips the title and stops at a blank line, keeping link text only', () => {
  assert.equal(firstParagraph('# Title\n\nOne [file](a.json)\nwraps here.\n\nSecond.\n'), 'One file wraps here.');
  assert.equal(firstParagraph('<!-- generated -->\n# Title\n\nThe [`a/[b]/c.mjs`](a/[b]/c.mjs) route.\n'), 'The `a/[b]/c.mjs` route.');
});

test('a folder with no README shows its package.json description, and one with neither script nor package.json no command', () => {
  const dir = path.join(tmp, 'stub');
  fs.mkdirSync(path.join(dir, 'bare'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pkg'));
  fs.writeFileSync(path.join(dir, 'bare', 'README.md'), '# Bare\n\nJust files.\n');
  fs.writeFileSync(path.join(dir, 'pkg', 'package.json'), JSON.stringify({ description: 'From the package.', scripts: { test: 'node --test' } }));
  assert.deepEqual(readExamples(dir), [{ name: 'bare', about: 'Just files.', command: '' }, { name: 'pkg', about: 'From the package.', command: 'npm test' }]);
});

test('writeExamples writes one card per examples/ folder, each linking its folder on GitHub', () => {
  const names = fs.readdirSync(path.join(root, 'examples'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  assert.ok(names.length >= 10, 'expected the examples/ folders');
  const manifest = writeExamples(tmp, (title, stamp, body) => `<title>${title}</title>${body}`, 'stamp');
  assert.deepEqual(manifest, { page: 'examples.html', examples: names });
  const cards = cardsOf(fs.readFileSync(path.join(tmp, 'examples.html'), 'utf8'));
  assert.deepEqual(cards.map((card) => card[1]), names);
  for (const [, name, card] of cards) {
    assert.ok(card.includes(`href="https://github.com/FRIKKern/portable-doc/tree/main/examples/${name}"`), `${name}: no GitHub link`);
    assert.match(card, /<p>(?!<a href="https:)/, `${name}: no README paragraph or description`);
    assert.match(card, /From a clone of the repo/, `${name}: does not say to run it from a clone`);
  }
});

test('the docs site writes examples.html, links it from the header and lists it in the build manifest', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  assert.ok(fs.existsSync(path.join(out, 'examples.html')));
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /<nav>.*<a href="examples\.html">Examples<\/a>/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json'), 'utf8')).examples.page, 'examples.html');
});
