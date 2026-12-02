import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { socialTags } from './social-meta.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-social-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const write = (name, text) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, text);
  return file;
};
const tag = (attr, key, value) => `<meta ${attr}="${key}" content="${value}">`;

const harbour = {
  title: 'Harbour notes',
  meta: { lang: 'nb' },
  blocks: [
    { type: 'paragraph', text: 'The tide turns at noon.' },
    { type: 'image', src: 'img/harbour.png', alt: 'The harbour' },
    { type: 'image', src: 'https://example.com/second.png', alt: 'Second' },
  ],
};

test('render --standalone --base-url writes og: and twitter: tags, the relative first image made whole', () => {
  const file = write('harbour.json', JSON.stringify(harbour));
  const out = path.join(tmp, 'harbour.html');
  const r = run(['render', file, '--format', 'html', '--standalone', '--base-url', 'https://example.org/docs/', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const page = fs.readFileSync(out, 'utf8');
  const head = page.slice(0, page.indexOf('</head>'));
  assert.ok(head.includes(tag('property', 'og:title', 'Harbour notes')));
  assert.match(head, /<meta property="og:description" content="The tide turns at noon\.[^"]*">/);
  assert.match(head, /<meta name="twitter:description" content="The tide turns at noon\.[^"]*">/);
  assert.ok(head.includes(tag('property', 'og:type', 'article')));
  assert.ok(head.includes(tag('property', 'og:image', 'https://example.org/docs/img/harbour.png')));
  assert.ok(head.includes(tag('name', 'twitter:image', 'https://example.org/docs/img/harbour.png')));
  assert.ok(head.includes(tag('property', 'og:url', 'https://example.org/docs/harbour.html')));
  assert.match(head, /<meta property="og:locale" content="nb(_NO)?">/);
  assert.ok(head.includes(tag('name', 'twitter:card', 'summary_large_image')));
  assert.match(page, /<meta http-equiv="Content-Security-Policy" content="default-src 'none';/, 'the policy is unchanged');
});

test('a doc with no image gets twitter:card summary and no og:image; a relative image without --base-url is left out', () => {
  const plain = run(['render', '--format', 'html', '--standalone'], JSON.stringify({ title: 'Plain', blocks: [{ type: 'paragraph', text: 'Words only.' }] }));
  assert.equal(plain.status, 0, plain.stderr);
  assert.ok(plain.stdout.includes(tag('name', 'twitter:card', 'summary')));
  assert.doesNotMatch(plain.stdout, /og:image|twitter:image|og:url|og:locale/);
  const relative = socialTags(harbour, { title: 'Harbour notes' });
  assert.doesNotMatch(relative, /og:image/);
  assert.match(relative, /twitter:card" content="summary">/);
});

test('meta.image comes first; a web first image needs no base; nothing is written for a missing value', () => {
  assert.match(socialTags({ meta: { image: 'https://example.com/cover.jpg' }, blocks: harbour.blocks }, { title: 'T' }), /og:image" content="https:\/\/example\.com\/cover\.jpg"/);
  assert.match(socialTags([{ type: 'image', src: 'https://example.com/a.png' }], { title: 'T' }), /og:image" content="https:\/\/example\.com\/a\.png"/);
  assert.doesNotMatch(socialTags([{ type: 'image', src: 'data:image/png;base64,AA' }], { title: 'T', base: 'https://example.org/' }), /og:image/);
  assert.doesNotMatch(socialTags([], { title: 'T' }), /content=""/);
});

test('a title with quotes and markup is attribute-escaped', () => {
  const r = run(['render', '--format', 'html', '--standalone'], JSON.stringify({ title: 'Say "hi" & <go>', blocks: [{ type: 'paragraph', text: 'It\'s "here".' }] }));
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(tag('property', 'og:title', 'Say &#34;hi&#34; &#38; &#60;go&#62;')));
  assert.ok(r.stdout.includes(tag('property', 'og:description', 'It&#39;s &#34;here&#34;.')));
});

test('render --template fills {{social}}, and --social writes the tags before </head> when there is no slot', () => {
  const file = write('harbour-t.json', JSON.stringify(harbour));
  const slot = run(['render', file, '--format', 'html', '--template', write('slot.html', '<head>{{social}}</head>{{body}}'), '--base-url', 'https://example.org/docs/']);
  assert.equal(slot.status, 0, slot.stderr);
  assert.match(slot.stdout, /^<head><meta property="og:type" content="article">\n/);
  assert.ok(slot.stdout.includes(tag('property', 'og:url', 'https://example.org/docs/')));
  const page = write('noslot.html', '<html><head><title>{{title}}</title></head><body>{{body}}</body></html>');
  const without = run(['render', file, '--format', 'html', '--template', page]);
  assert.equal(without.status, 0, without.stderr);
  assert.doesNotMatch(without.stdout, /og:/, 'no slot and no --social: the template is as written');
  const added = run(['render', file, '--format', 'html', '--template', page, '--social']);
  assert.equal(added.status, 0, added.stderr);
  assert.match(added.stdout, /<\/title><meta property="og:type" content="article">\n[\s\S]*\n<\/head>/);
  assert.match(added.stdout, /<meta name="twitter:card" content="summary">[\s\S]*<\/head>/);
});

test('--social without --template, --base-url without a page or not http(s), and --social with no </head> exit 2', () => {
  const doc = JSON.stringify(harbour);
  assert.match(run(['render', '--format', 'html', '--standalone', '--social'], doc).stderr, /--social is for --template/);
  assert.match(run(['render', '--format', 'html', '--base-url', 'https://example.org/'], doc).stderr, /--base-url is for --standalone or --template/);
  const bad = run(['render', '--format', 'html', '--standalone', '--base-url', 'docs/'], doc);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--base-url must be a whole http or https address/);
  const headless = run(['render', '--format', 'html', '--template', write('headless.html', '{{body}}'), '--social'], doc);
  assert.equal(headless.status, 2);
  assert.match(headless.stderr, /--social needs a <\/head>/);
});
