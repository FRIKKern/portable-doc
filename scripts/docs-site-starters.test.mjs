import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { TEMPLATES } from '../packages/cli/templates.js';
import { generateDocsSite } from './generate-docs-site.mjs';
import { startersBody } from './lib/docs-starters.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-starters-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const escaped = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

test('startersBody gives one section per template, in TEMPLATES order, with its command, line, render and JSON', () => {
  const html = startersBody(TEMPLATES, (doc) => `<p class="stub">${doc.blocks.length} blocks</p>`, () => '', () => '');
  const names = [...html.matchAll(/<section class="starter" id="([^"]+)">/g)].map((match) => match[1]);
  assert.deepEqual(names, Object.keys(TEMPLATES));
  assert.equal(names.length, 3);
  for (const [name, { about, make }] of Object.entries(TEMPLATES)) {
    const section = new RegExp(`<section class="starter" id="${name}">([^]*?)</section>`).exec(html)?.[1];
    assert.ok(section, `no section for ${name}`);
    assert.ok(section.includes(`portable-doc new --template ${name}`), `${name}: no command`);
    assert.ok(section.includes(escaped(about)), `${name}: no about line`);
    const doc = make(name.charAt(0).toUpperCase() + name.slice(1));
    assert.ok(section.includes(`<p class="stub">${doc.blocks.length} blocks</p>`), `${name}: render not used`);
    assert.ok(section.includes(escaped(JSON.stringify(doc, null, 2))), `${name}: no escaped JSON`);
  }
});

test('a template line or doc holding HTML is escaped; only the render is not', () => {
  const html = startersBody({ '<x>': { about: 'a <b>bold</b> & "loud" one', make: (title) => ({ title, blocks: [{ type: 'code', value: '<script>' }] }) } }, () => '<em>drawn</em>', () => '', () => '');
  assert.ok(!html.includes('<b>') && !html.includes('<x>') && !html.includes('<script>'));
  assert.ok(html.includes('a &lt;b&gt;bold&lt;/b&gt; &amp; &quot;loud&quot; one'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('<em>drawn</em>'));
});

test('the docs site writes starters.html with each starter drawn by @portable-doc/react and links it from the header', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const page = fs.readFileSync(path.join(out, 'starters.html'), 'utf8');
  assert.match(page, /<div class="golden bp-paper-surface bp-paper-article">\s*<h3>Guide<\/h3>/, "starters.html: the guide's h1 is not drawn");
  assert.equal(page.match(/<h1[\s>]/g)?.length, 1, 'starters.html should hold exactly one h1');
  for (const name of Object.keys(TEMPLATES)) assert.ok(page.includes(`portable-doc new --template ${name}`), `starters.html: no ${name}`);
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /<nav>.*<a href="starters\.html">Starters<\/a>/);
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json'), 'utf8'));
  assert.deepEqual(manifest.starters, { page: 'starters.html', templates: Object.keys(TEMPLATES) });
});
