// SPDX-License-Identifier: Apache-2.0
// check --junit and --gitlab write the problems check finds as JUnit XML (a suite per check, a case per
// file, a failure per problem) and as a GitLab Code Quality list, each problem at the line --sarif gives.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { xmlEscape } from './check-junit.js';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-reports-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
process.chdir(tmp);

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const pretty = (doc) => JSON.stringify(doc, null, 2);
const words = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });
fs.mkdirSync('docs');
fs.writeFileSync('docs/a-type.json', pretty({ blocks: [{ type: 'nope' }] }));
fs.writeFileSync('docs/b-alt.json', pretty({ blocks: [words('A harbour.'), { type: 'image', src: 'https://example.com/harbour.png' }] }));
fs.writeFileSync('docs/c-link.json', pretty({ blocks: [words('See below.'), words('More.'), linked('the guide', './gone.json')] }));
fs.mkdirSync('clean');
fs.writeFileSync('clean/ok.json', pretty({ blocks: [words('All good here.')] }));

const attr = (tag, name) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1];

/** The suites of a JUnit report as { name, tests, failures, cases: { name, failures: [message] } }. */
function suites(xml) {
  return [...xml.matchAll(/<testsuite( [^>]*)>([\s\S]*?)<\/testsuite>/g)].map(([, head, body]) => ({
    name: attr(head, 'name'),
    tests: Number(attr(head, 'tests')),
    failures: Number(attr(head, 'failures')),
    cases: [...body.matchAll(/<testcase( [^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)].map(([, c, inner = '']) => ({
      name: attr(c, 'name'),
      failures: [...inner.matchAll(/<failure( [^>]*)>/g)].map(([, f]) => attr(f, 'message')),
    })),
  }));
}

test('check --junit gives a suite per check, a case per file and a failure per problem, with the counts', async () => {
  const r = await call(['check', '--junit', 'docs']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, '');
  assert.match(r.stdout, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<testsuites /);
  const sarif = JSON.parse((await call(['check', '--sarif', 'docs'])).stdout).runs[0].results;
  const all = suites(r.stdout);
  assert.deepEqual(all.map((s) => s.name), ['validate', 'lint', 'links']);
  for (const s of all) {
    assert.equal(s.tests, 3, s.name);
    assert.deepEqual(s.cases.map((c) => c.name), ['docs/a-type.json', 'docs/b-alt.json', 'docs/c-link.json']);
    assert.equal(s.failures, 1, s.name);
    const failing = s.cases.filter((c) => c.failures.length);
    assert.equal(failing.length, 1, s.name);
    assert.equal(failing[0].failures.length, sarif.filter((x) => x.ruleId.startsWith(`${s.name}/`)).length, s.name);
  }
  const [, lint, links] = all;
  const alt = sarif.find((x) => x.ruleId === 'lint/image-alt');
  assert.equal(lint.cases[1].failures[0], `image-alt at /blocks/1, line ${alt.locations[0].physicalLocation.region.startLine}: the image has no alt text; say what it shows in alt`);
  const gone = sarif.find((x) => x.ruleId === 'links/missing');
  assert.match(links.cases[2].failures[0], new RegExp(`^missing at /blocks/2, line ${gone.locations[0].physicalLocation.region.startLine}: .*gone\\.json.* is not there$`));
  assert.match(r.stdout, /<testsuites name="portable-doc check" tests="9" failures="3" errors="0">/);
});

test('check --gitlab gives an issue per problem at --sarif\'s line, with a fingerprint that holds across runs', async () => {
  const r = await call(['check', '--gitlab', 'docs']);
  assert.equal(r.status, 1, r.stderr);
  const issues = JSON.parse(r.stdout);
  const sarif = JSON.parse((await call(['check', '--sarif', 'docs'])).stdout).runs[0].results;
  assert.equal(issues.length, sarif.length);
  assert.deepEqual(new Set(issues.map((x) => x.check_name.split('/')[0])), new Set(['validate', 'lint', 'links']));
  for (const [i, issue] of issues.entries()) {
    const at = sarif[i].locations[0].physicalLocation;
    assert.equal(issue.check_name, sarif[i].ruleId);
    assert.equal(issue.location.path, at.artifactLocation.uri);
    assert.equal(issue.location.lines.begin, at.region.startLine, issue.description);
    assert.equal(issue.severity, issue.check_name.startsWith('lint/') ? 'minor' : 'major');
    assert.ok(issue.description.includes(sarif[i].message.text), issue.description);
    assert.match(issue.fingerprint, /^[0-9a-f]{64}$/);
  }
  assert.equal(new Set(issues.map((x) => x.fingerprint)).size, issues.length, 'each fingerprint once');
  const again = JSON.parse((await call(['check', '--gitlab', 'docs'])).stdout);
  assert.deepEqual(again.map((x) => x.fingerprint), issues.map((x) => x.fingerprint));
});

test('a clean folder gives no failures and an empty Code Quality list, and exits 0', async () => {
  const junit = await call(['check', '--junit', 'clean']);
  assert.equal(junit.status, 0, junit.stderr);
  assert.deepEqual(suites(junit.stdout).map((s) => [s.name, s.tests, s.failures]), [['validate', 1, 0], ['lint', 1, 0], ['links', 1, 0]]);
  assert.doesNotMatch(junit.stdout, /<failure/);
  const gitlab = await call(['check', '--gitlab', 'clean']);
  assert.equal(gitlab.status, 0, gitlab.stderr);
  assert.deepEqual(JSON.parse(gitlab.stdout), []);
});

test('-o writes either report to a file; two report forms, or one with --json, are a usage error', async () => {
  const r = await call(['check', '--junit', '-o', 'check.xml', '--skip', 'validate,links', 'docs']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, '');
  assert.deepEqual(suites(fs.readFileSync('check.xml', 'utf8')).map((s) => s.name), ['lint']);
  const g = await call(['check', '--gitlab', '-o', 'gl.json', 'clean']);
  assert.equal(g.status, 0, g.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync('gl.json', 'utf8')), []);
  for (const args of [['--junit', '--gitlab'], ['--json', '--junit'], ['--sarif', '--gitlab'], ['--github', '--junit']]) {
    const u = await call(['check', ...args, 'docs']);
    assert.equal(u.status, 2, args.join(' '));
    assert.equal(u.stdout, '');
  }
});

test('XML text escapes the five specials and turns characters XML cannot hold into U+FFFD', () => {
  assert.equal(xmlEscape(`a<b>&"c'\u0001\uD800`), 'a&lt;b&gt;&amp;&quot;c&apos;��');
  assert.equal(xmlEscape('tab\there 😀'), 'tab\there 😀');
});
