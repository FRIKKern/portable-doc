// render --standalone's "Was this page helpful?" prompt: portable-doc.json's site.feedback gives Yes and No plain
// mailto: or issue links, every placeholder URL-encoded, before the footer; no script, nothing sent by the page.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseConfig } from './config.js';
import { feedbackParts } from './page-feedback.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feedback-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const doc = (meta = {}) => ({ title: 'Rate limits & quotas', meta: { updated: '2026-03-05', ...meta }, blocks: [{ type: 'paragraph', text: 'Each key gets 100 calls a minute.' }] });
// A folder holding limits.json (`d`) and a portable-doc.json with `config`; the doc's path.
const folder = (name, config, d = doc()) => {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'limits.json'), JSON.stringify(d));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return path.join(dir, 'limits.json');
};
const page = (file, ...extra) => {
  const r = run(['render', file, '--format', 'html', '--standalone', ...extra]);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
const promptOf = (html) => html.match(/<aside class="pd-feedback"[\s\S]*?<\/aside>/)?.[0];
const scripts = (html) => (html.match(/<script\b/g) ?? []).length;

test('with site.feedback.email a page ends, before its footer, with Yes and No mailto links holding the encoded title and answer', () => {
  const file = folder('email', { site: { feedback: { email: 'docs@example.com' } } });
  page(file, '--base-url', 'https://docs.example.com/guides/', '-o', path.join(tmp, 'email', 'limits.html'));
  const out = fs.readFileSync(path.join(tmp, 'email', 'limits.html'), 'utf8');
  const prompt = promptOf(out);
  assert.ok(prompt, 'the page has the prompt');
  assert.match(prompt, /Was this page helpful\?/);
  assert.ok(prompt.includes('<a href="mailto:docs@example.com?subject=Feedback%20(yes)%3A%20Rate%20limits%20%26%20quotas&#38;body=Page%3A%20https%3A%2F%2Fdocs.example.com%2Fguides%2Flimits.html">Yes</a>'), prompt);
  assert.ok(prompt.includes('<a href="mailto:docs@example.com?subject=Feedback%20(no)%3A%20Rate%20limits%20%26%20quotas&#38;body=Page%3A%20https%3A%2F%2Fdocs.example.com%2Fguides%2Flimits.html">No</a>'), prompt);
  assert.ok(out.indexOf(prompt) < out.indexOf('<footer role="contentinfo"'), 'before the footer');
  assert.ok(out.lastIndexOf('</main>') < out.indexOf(prompt), 'after the text');
  assert.match(out, /@media print \{ \.pd-feedback \{ display: none !important; \} \}/, 'print hides it');
});

test('an issueUrl template fills {title}, {path}, {url} and {answer}, each URL-encoded', () => {
  const file = folder('issue', { site: { feedback: { issueUrl: 'https://forge.example.com/issues/new?title={answer}:%20{title}&body={path}%20{url}' } } });
  const prompt = promptOf(page(file));
  assert.ok(prompt.includes('<a href="https://forge.example.com/issues/new?title=yes:%20Rate%20limits%20%26%20quotas&#38;body=limits.json%20">Yes</a>'), prompt);
  assert.ok(prompt.includes('<a href="https://forge.example.com/issues/new?title=no:%20Rate%20limits%20%26%20quotas&#38;body=limits.json%20">No</a>'), prompt);
});

test('a javascript: template, or no address at all, is a config error, exit 2', () => {
  for (const [name, feedback] of [['js', { issueUrl: 'javascript:alert(1)//{title}' }], ['ftp', { issueUrl: 'ftp://forge.example.com/{title}' }], ['mail', { email: 'docs@example.com?cc=all@example.com' }], ['both', { email: 'docs@example.com', issueUrl: 'https://forge.example.com/issues/new' }], ['none', {}]]) {
    const r = run(['render', folder(`bad-${name}`, { site: { feedback } }), '--format', 'html', '--standalone']);
    assert.equal(r.status, 2, name);
    assert.match(r.stderr, /"site\.feedback(\.issueUrl|\.email)?" (must be|takes one of)/, name);
  }
  assert.throws(() => parseConfig({ site: { feedbak: {} } }), (e) => /unknown key "site\.feedbak"/.test(e.message) && e.near === 'feedback');
  assert.doesNotThrow(() => parseConfig({ site: { feedback: { issueUrl: 'mailto:docs@example.com?subject={answer}%20{title}' } } }));
});

test('meta.feedback false, or no site.feedback, leaves the prompt out; the prompt adds no script', () => {
  const config = { site: { feedback: { email: 'docs@example.com' } } };
  assert.equal(promptOf(page(folder('off', config, doc({ feedback: false })))), undefined);
  const plain = page(folder('unset', {}));
  assert.equal(promptOf(plain), undefined);
  const asked = page(folder('on', config));
  assert.ok(promptOf(asked));
  assert.equal(scripts(asked), scripts(plain), 'no script added');
  assert.doesNotMatch(promptOf(asked), /<script|<img|<form|on[a-z]+=/i);
});

test('the prompt is in meta.lang\'s words: nb writes "Var denne siden nyttig?"', () => {
  const config = { site: { feedback: { email: 'docs@example.com' } } };
  assert.match(promptOf(page(folder('nb', config, doc({ lang: 'nb-NO' })))), /Var denne siden nyttig\? <a [^>]*>Ja<\/a> <a [^>]*>Nei<\/a>/);
  const words = (lang) => feedbackParts(doc({ lang }), path.join(tmp, 'x.json'), config.site.feedback, { base: tmp, title: 'T' }).html;
  assert.match(words('de'), /War diese Seite hilfreich\?.*>Ja<.*>Nein</);
  assert.match(words('fr'), /Cette page vous a-t-elle &#233;t&#233; utile&#160;\?.*>Oui<.*>Non</);
  assert.match(words('es'), /&#191;Te ha resultado &#250;til esta p&#225;gina\?.*>S&#237;<.*>No</);
  assert.match(words('ja'), /Was this page helpful\?.*>Yes<.*>No</);
});
