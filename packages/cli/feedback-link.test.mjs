// render --standalone's "Was this page helpful?" prompt: portable-doc.json's site.feedback gives Yes and No plain
// mailto: or issue links, prefilled and URL-encoded, before the footer; the page sends nothing and adds no script.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseConfig } from './config-parse.js';
import { feedbackHtml, feedbackWords } from './page-feedback.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feedback-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const doc = { title: 'Rate limits & quotas', meta: { updated: '2026-03-05' }, blocks: [{ type: 'paragraph', text: 'Each key gets 100 calls a minute.' }] };
// A folder holding `page` as limits.json and, unless `config` is null, a portable-doc.json with it.
const folder = (name, config, page = doc) => {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'limits.json'), JSON.stringify(page));
  if (config !== null) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return path.join(dir, 'limits.json');
};
const asideOf = (page) => page.match(/<aside class="pd-feedback"[\s\S]*?<\/aside>/)?.[0];
const scripts = (page) => (page.match(/<script\b/g) ?? []).length;
const EMAIL = { site: { feedback: { email: 'docs@example.com' } } };

test('with site.feedback.email a page ends, before the footer, with Yes and No mailto links holding the encoded title and answer', () => {
  const file = folder('email', EMAIL);
  const out = path.join(tmp, 'email', 'rate-limits.html');
  const r = run(['render', file, '--format', 'html', '--standalone', '--base-url', 'https://docs.example.com/guides/', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const page = fs.readFileSync(out, 'utf8');
  const aside = asideOf(page);
  assert.ok(aside, 'the page has the feedback prompt');
  assert.match(aside, /aria-label="Was this page helpful\?"><p>Was this page helpful\? <a /);
  const body = '&#38;body=https%3A%2F%2Fdocs.example.com%2Fguides%2Frate-limits.html';
  assert.ok(aside.includes(`<a href="mailto:docs@example.com?subject=Rate%20limits%20%26%20quotas%3A%20Yes${body}">Yes</a>`), aside);
  assert.ok(aside.includes(`<a href="mailto:docs@example.com?subject=Rate%20limits%20%26%20quotas%3A%20No${body}">No</a>`), aside);
  assert.ok(page.indexOf(aside) > page.indexOf('</main>') && page.indexOf(aside) < page.indexOf('<footer role="contentinfo"'), 'after the text, before the footer');
  assert.match(page, /@media print \{ \.pd-feedback \{ display: none; \} \}/, 'hidden in print');
});

test('the prompt adds no script, form or tracking; without site.feedback there is none', () => {
  const withIt = run(['render', folder('scripts', EMAIL), '--format', 'html', '--standalone']);
  const without = run(['render', folder('plain', null), '--format', 'html', '--standalone']);
  assert.equal(withIt.status, 0, withIt.stderr);
  assert.equal(without.status, 0, without.stderr);
  assert.ok(asideOf(withIt.stdout));
  assert.equal(scripts(withIt.stdout), scripts(without.stdout), 'no script tag added');
  assert.doesNotMatch(asideOf(withIt.stdout), /<form|<img|<script|\son[a-z]+=/);
  assert.doesNotMatch(without.stdout, /pd-feedback|Was this page helpful/);
});

test('meta.feedback false removes it; nb writes "Var denne siden nyttig?"', () => {
  const off = run(['render', folder('off', EMAIL, { ...doc, meta: { ...doc.meta, feedback: false } }), '--format', 'html', '--standalone']);
  assert.equal(off.status, 0, off.stderr);
  assert.doesNotMatch(off.stdout, /pd-feedback|Was this page helpful/);
  const nb = run(['render', folder('nb', EMAIL, { ...doc, meta: { ...doc.meta, lang: 'nb' } }), '--format', 'html', '--standalone']);
  assert.equal(nb.status, 0, nb.stderr);
  assert.match(asideOf(nb.stdout), /<p>Var denne siden nyttig\? <a href="mailto:docs@example\.com\?subject=Rate%20limits%20%26%20quotas%3A%20Ja&#38;body=limits\.json">Ja<\/a> <a [^>]*>Nei<\/a><\/p>/);
});

test('a javascript: template is a config error, exit 2', () => {
  const r = run(['render', folder('bad', { site: { feedback: { issueUrl: 'javascript:alert(1)//{title}' } } }), '--format', 'html', '--standalone']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /"site\.feedback\.issueUrl" must be an http, https or mailto address/);
});

test('the config reader takes an email or an http, https or mailto issueUrl, and nothing else', () => {
  for (const feedback of [{ email: 'docs@example.com' }, { issueUrl: 'https://forge.example.com/issues/new?title={title}&labels={answer}' }, { issueUrl: 'mailto:docs@example.com?subject={answer}%20{title}' }]) {
    assert.deepEqual(parseConfig({ site: { feedback } }).site, { feedback });
  }
  const wrong = [
    [{ issueUrl: 'javascript:alert(1)//{title}' }, /"site\.feedback\.issueUrl" must be/],
    [{ issueUrl: 'ftp://forge.example.com/{title}' }, /"site\.feedback\.issueUrl" must be/],
    [{ email: 'docs@example.com?bcc=all@example.com' }, /"site\.feedback\.email" must be one email address/],
    [{ email: 'docs@example.com', issueUrl: 'https://forge.example.com/issues/new' }, /"site\.feedback" must be/],
    [{ url: 'https://forge.example.com' }, /"site\.feedback" must be/],
  ];
  for (const [feedback, message] of wrong) assert.throws(() => parseConfig({ site: { feedback } }), message, JSON.stringify(feedback));
  assert.throws(() => parseConfig({ site: { feedbak: {} } }), /unknown key "site\.feedbak"/);
});

test('an issueUrl template has {title}, {path}, {url} and {answer} filled in, each encoded, in one pass', () => {
  const base = path.join(tmp, 'site');
  fs.mkdirSync(path.join(base, 'api guides'), { recursive: true });
  const file = path.join(base, 'api guides', 'limits.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  const feedback = { issueUrl: 'https://forge.example.com/issues/new?title=Feedback:%20{title}&labels={answer}&body={url}%20{path}' };
  const html = feedbackHtml(doc, file, { feedback, base: fs.realpathSync(base), title: '{url} & more', url: 'https://docs.example.com/a b' });
  const href = (answer) => `https://forge.example.com/issues/new?title=Feedback:%20%7Burl%7D%20%26%20more&#38;labels=${answer}&#38;body=https%3A%2F%2Fdocs.example.com%2Fa%20b%20api%20guides/limits.json`;
  assert.ok(html.includes(`<a href="${href('yes')}">Yes</a> <a href="${href('no')}">No</a>`), html);
  assert.equal(feedbackHtml({ ...doc, meta: { feedback: 'false' } }, file, { feedback }), '');
  assert.equal(feedbackHtml(doc, file, {}), '', 'no site.feedback, no prompt');
});

test('the prompt is localised for en, nb, de, fr and es, English for any other language', () => {
  assert.deepEqual(feedbackWords('nb-NO'), ['Var denne siden nyttig?', 'Ja', 'Nei']);
  assert.deepEqual(feedbackWords('de'), ['War diese Seite hilfreich?', 'Ja', 'Nein']);
  assert.deepEqual(feedbackWords('fr'), ['Cette page vous a-t-elle \u00e9t\u00e9 utile ?', 'Oui', 'Non']);
  assert.deepEqual(feedbackWords('es'), ['\u00bfTe ha sido \u00fatil esta p\u00e1gina?', 'S\u00ed', 'No']);
  assert.deepEqual(feedbackWords('ja'), ['Was this page helpful?', 'Yes', 'No']);
});
