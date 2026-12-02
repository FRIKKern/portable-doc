import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixDoc } from './lint-fix.js';

// Each CLI run is from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const text = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const heading = (...content) => ({ type: 'heading', level: 2, content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const link = (href) => ({ type: 'paragraph', content: [{ type: 'link', href, children: [text('the tide tables')] }] });
const terms = { Github: 'GitHub', docker: 'Docker' };
const doc = () => ({ blocks: [heading('Install ', text('The', [{ type: 'bold' }]), ' Tool'), heading('Set up GitHub'), heading('API keys'), heading('Run it in Docker'), heading('Tides: When to sail')] });
const cases = (blocks, headingCase) => lint(blocks, String, { terms, headingCase }).filter((p) => p.rule === 'heading-case').map((p) => [p.path, p.message]);

/** A temp git root holding doc.json and a portable-doc.json with `lint`. */
function repo(lintConfig) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'case-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: lintConfig }));
  return dir;
}

test('sentence case flags "Install The Tool"; a term, an acronym, a mixed-case name and a word after a colon are not', () => {
  assert.deepEqual(cases(doc().blocks, 'sentence'), [['/blocks/0', 'the heading "Install The Tool" is not in sentence case; write "Install the tool"']]);
});

test('title case flags "Install the tool" and a minor word left capitalised; without headingCase the rule finds nothing', () => {
  const blocks = [heading('Install the tool'), heading('Charts Of The Harbour'), heading('Install the Tool'), heading('Set Up GitHub')];
  assert.deepEqual(cases(blocks, 'title'), [
    ['/blocks/0', 'the heading "Install the tool" is not in title case; write "Install the Tool"'],
    ['/blocks/1', 'the heading "Charts Of The Harbour" is not in title case; write "Charts of the Harbour"'],
  ]);
  assert.deepEqual(cases(blocks, undefined), []);
});

test('fixDoc recases the heading leaf by leaf, keeping the bold mark', () => {
  const blocks = doc().blocks;
  const { fixes } = fixDoc(blocks, new Set(), terms, 'sentence');
  assert.deepEqual(fixes, [{ rule: 'heading-case', path: '/blocks/0', message: 'Install The Tool -> Install the tool' }]);
  assert.deepEqual(blocks[0].content, [text('Install '), text('the', [{ type: 'bold' }]), text(' tool')]);
  assert.equal(fixDoc(doc().blocks, new Set(['heading-case']), terms, 'sentence').fixes.length, 0);
});

test('lint takes headingCase from portable-doc.json, and lint --fix --write recases the heading', async () => {
  const dir = repo({ headingCase: 'sentence', terms });
  const found = await call(dir, ['lint', 'doc.json', '--json']);
  assert.equal(found.status, 1);
  assert.deepEqual(JSON.parse(found.stdout).map((p) => [p.rule, p.path]), [['heading-case', '/blocks/0']]);
  const fixed = await call(dir, ['lint', 'doc.json', '--fix', '--write']);
  assert.equal(fixed.status, 0, fixed.stderr);
  assert.match(fixed.stderr, /fixed heading-case at \/blocks\/0: Install The Tool -> Install the tool/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8')).blocks[0].content.map((t) => t.value).join(''), 'Install the tool');
  const bad = await call(repo({ headingCase: 'upper' }), ['lint', 'doc.json']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"lint.headingCase" must be "sentence" or "title"/);
});

test('an http:// link, image src or card action is insecure-link with its https form; localhost and 127.0.0.1 are not', () => {
  const blocks = [
    link('http://example.com/tides'),
    link('https://example.com/tides'),
    link('http://localhost:3000/tides'),
    link('http://127.0.0.1/tides'),
    { type: 'image', src: 'HTTP://example.com/harbour.jpg', alt: 'The harbour at dawn' },
    { type: 'card', slots: { title: [heading('Tides')], action: [link('http://example.org/book')] } },
  ];
  const found = lint(blocks).filter((p) => p.rule === 'insecure-link');
  assert.deepEqual(found.map((p) => p.path), ['/blocks/0', '/blocks/4', '/blocks/5/slots/action/0']);
  assert.equal(found[0].message, 'the address http://example.com/tides is not encrypted; use https://example.com/tides if the site serves it');
  assert.match(found[1].message, /use https:\/\/example\.com\/harbour\.jpg/);
  assert.equal(fixDoc(blocks, new Set()).fixes.length, 0);
});

test('MCP lint takes heading_case, fixes with it, and refuses another case', async () => {
  const reply = async (args) => (await callTool({}, 'lint', { doc: doc(), terms, ...args })).structuredContent;
  assert.deepEqual((await reply({ heading_case: 'sentence' })).problems.map((p) => [p.rule, p.path]), [['heading-case', '/blocks/0']]);
  assert.deepEqual((await reply({})).problems, []);
  const fixed = await reply({ heading_case: 'sentence', fix: true });
  assert.deepEqual(fixed.fixed, [{ rule: 'heading-case', path: '/blocks/0', before: 'Install The Tool', after: 'Install the tool' }]);
  assert.deepEqual(fixed.problems, []);
  await assert.rejects(callTool({}, 'lint', { doc: doc(), heading_case: 'upper' }), /heading_case must be "sentence" or "title"/);
});
