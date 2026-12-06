// render --standalone's "Was this page helpful?" prompt: portable-doc.json's site.feedback gives Yes and No as plain
// mailto: or issue links with the page's title and the answer filled in, each URL-encoded; the page sends nothing.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feedback-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const doc = (meta = {}) => ({ title: 'Rate limits & quotas', meta: { updated: '2026-03-05', ...meta }, blocks: [{ type: 'paragraph', text: 'Each key gets 100 calls a minute.' }] });
// A folder holding the doc and, with `config`, a portable-doc.json.
const folder = (name, config, meta) => {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'limits.json'), JSON.stringify(doc(meta)));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return path.join(dir, 'limits.json');
};
const render = (file, ...more) => {
  const r = run(['render', file, '--format', 'html', '--standalone', ...more]);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
const promptOf = (page) => page.match(/<aside class="pd-feedback"[\s\S]*?<\/aside>/)?.[0];
const scripts = (page) => page.match(/<script\b/g).length;
const EMAIL = { site: { feedback: { email: 'docs@example.com' } } };

test('with site.feedback.email a page ends, before its footer, with Yes and No mailto links naming the title and answer', () => {
  const page = render(folder('email', EMAIL));
  const prompt = promptOf(page);
  assert.ok(prompt, 'the page has the prompt');
  assert.match(prompt, /Was this page helpful\?/);
  assert.ok(prompt.includes('<a href="mailto:docs@example.com?subject=Rate%20limits%20%26%20quotas%3A%20Yes&#38;body='), prompt);
  assert.ok(prompt.includes('<a href="mailto:docs@example.com?subject=Rate%20limits%20%26%20quotas%3A%20No&#38;body='), prompt);
  assert.match(prompt, />Yes<\/a> <a [^>]+>No<\/a>/);
  const body = page.slice(page.indexOf('</head>'));
  assert.ok(body.indexOf('</main>') < body.indexOf('<aside class="pd-feedback"'), 'after the doc');
  assert.ok(body.indexOf('<aside class="pd-feedback"') < body.indexOf('<footer role="contentinfo"'), 'before the footer');
  // Nothing runs: the same scripts and policy as a page without it; hidden in print.
  const plain = render(folder('plain', null));
  assert.equal(scripts(page), scripts(plain));
  assert.equal(page.match(/Content-Security-Policy" content="[^"]*"/)[0], plain.match(/Content-Security-Policy" content="[^"]*"/)[0]);
  assert.match(page, /@media print \{ \.pd-feedback \{ display: none; \} \}/);
  assert.equal(promptOf(plain), undefined);
});

test('an issueUrl template gets the title, page address and answer encoded', () => {
  const issueUrl = 'https://forge.example.com/issues/new?title=Feedback:%20{title}&labels={answer}&body={url}';
  const file = folder('issue', { site: { feedback: { issueUrl } } });
  const out = path.join(tmp, 'issue', 'limits.html');
  render(file, '--base-url', 'https://docs.example.com/guides/', '-o', out);
  const prompt = promptOf(fs.readFileSync(out, 'utf8'));
  for (const answer of ['Yes', 'No']) {
    const href = `https://forge.example.com/issues/new?title=Feedback:%20Rate%20limits%20%26%20quotas&#38;labels=${answer}&#38;body=https%3A%2F%2Fdocs.example.com%2Fguides%2Flimits.html`;
    assert.ok(prompt.includes(`<a href="${href}">${answer}</a>`), prompt);
  }
});

test('a feedback address that is no http, https or mailto, such as javascript:, is a config error, exit 2', () => {
  const bad = [{ issueUrl: 'javascript:alert(1)//{title}' }, { issueUrl: 'ftp://forge.example.com/{answer}' }, { email: 'docs@example.com?bcc=x@example.com' }, { email: 'a@example.com', issueUrl: 'https://forge.example.com/' }];
  bad.forEach((feedback, i) => {
    const r = run(['render', folder(`bad-${i}`, { site: { feedback } }), '--format', 'html', '--standalone']);
    assert.equal(r.status, 2, JSON.stringify(feedback));
    assert.match(r.stderr, /"site\.feedback(\.email|\.issueUrl)?" must/, r.stderr);
  });
});

test('meta.feedback false leaves the prompt off that doc', () => {
  assert.equal(promptOf(render(folder('off', EMAIL, { feedback: false }))), undefined);
});

test('the prompt is written in meta.lang\'s words: nb asks "Var denne siden nyttig?"', () => {
  const prompt = promptOf(render(folder('nb', EMAIL, { lang: 'nb-NO' })));
  assert.match(prompt, /aria-label="Var denne siden nyttig\?"><p>Var denne siden nyttig\? <a [^>]+>Ja<\/a> <a [^>]+>Nei<\/a>/);
  assert.ok(prompt.includes('subject=Rate%20limits%20%26%20quotas%3A%20Ja'), prompt);
  assert.match(promptOf(render(folder('de', EMAIL, { lang: 'de' }))), /War diese Seite hilfreich\?/);
});
