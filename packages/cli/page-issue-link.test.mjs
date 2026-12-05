// render --standalone's Report a problem with this page link: portable-doc.json's issueUrl with {title}, {path}
// and {url} filled in, each URL-encoded, beside Edit this page in the contentinfo footer.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { issueHref } from './page-footer.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-issue-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const ISSUE = 'https://forge.example.com/issues/new?title=Docs:%20{title}&body={url}';
const doc = { title: 'Rate limits & quotas', meta: { updated: '2026-03-05' }, blocks: [{ type: 'paragraph', text: 'Each key gets 100 calls a minute.' }] };
// A folder holding the doc and a portable-doc.json with `config`.
const folder = (name, config) => {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'limits.json'), JSON.stringify(doc));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return path.join(dir, 'limits.json');
};
const footerOf = (page) => page.match(/<footer role="contentinfo" class="pd-page-footer">[\s\S]*?<\/footer>/)?.[0];

test('a page gets a Report a problem link with its title and published address encoded, after Edit this page', () => {
  const file = folder('both', { editUrl: 'https://forge.example.com/edit/main/{path}', issueUrl: ISSUE });
  const out = path.join(tmp, 'both', 'rate-limits.html');
  const r = run(['render', file, '--format', 'html', '--standalone', '--base-url', 'https://docs.example.com/guides/', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const footer = footerOf(fs.readFileSync(out, 'utf8'));
  assert.ok(footer, 'the page has a contentinfo footer');
  const link = '<a href="https://forge.example.com/issues/new?title=Docs:%20Rate%20limits%20%26%20quotas&#38;body=https%3A%2F%2Fdocs.example.com%2Fguides%2Frate-limits.html">Report a problem with this page</a>';
  assert.ok(footer.includes(link), footer);
  assert.ok(footer.indexOf('Edit this page') < footer.indexOf(link), 'beside the Edit link, after it');
});

test('without --base-url {url} is empty; without issueUrl there is no link', () => {
  const file = folder('nobase', { issueUrl: ISSUE });
  const r = run(['render', file, '--format', 'html', '--standalone']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(footerOf(r.stdout), /<a href="https:\/\/forge\.example\.com\/issues\/new\?title=Docs:%20Rate%20limits%20%26%20quotas&#38;body=">Report a problem with this page<\/a>/);
  const none = run(['render', folder('none', { editUrl: 'https://forge.example.com/edit/main/{path}' }), '--format', 'html', '--standalone']);
  assert.equal(none.status, 0, none.stderr);
  assert.match(footerOf(none.stdout), /Edit this page/);
  assert.doesNotMatch(none.stdout, /Report a problem/);
});

test('--no-footer leaves the link out', () => {
  const r = run(['render', folder('off', { issueUrl: ISSUE }), '--format', 'html', '--standalone', '--no-footer']);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /pd-page-footer|Report a problem/);
});

test('an issueUrl that is no http(s) address, such as javascript:, is a config error, exit 2', () => {
  for (const issueUrl of ['javascript:alert(1)//{title}', 'ftp://forge.example.com/issues', 42]) {
    const r = run(['render', folder(`bad-${String(issueUrl).length}`, { issueUrl }), '--format', 'html', '--standalone']);
    assert.equal(r.status, 2, String(issueUrl));
    assert.match(r.stderr, /"issueUrl" must be an http or https address/);
  }
});

test('issueHref fills {path} with the doc\'s path from the base, each part encoded, in one pass', () => {
  const base = path.join(tmp, 'site');
  fs.mkdirSync(path.join(base, 'api guides'), { recursive: true });
  const file = path.join(base, 'api guides', 'limits.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  const href = issueHref('https://forge.example.com/issues/new?title={title}&path={path}&from={url}', { title: '{url} & more', file, base: fs.realpathSync(base), url: 'https://docs.example.com/a b' });
  assert.equal(href, 'https://forge.example.com/issues/new?title=%7Burl%7D%20%26%20more&path=api%20guides/limits.json&from=https%3A%2F%2Fdocs.example.com%2Fa%20b');
});
