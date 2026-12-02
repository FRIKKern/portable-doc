import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';
import { callTool } from '../mcp/tools.js';

// Runs the CLI from a temp git root, so the config search stops there.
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

const heading = (text) => ({ type: 'heading', level: 2, text });
const doc = () => ({
  blocks: [
    { type: 'heading', level: 1, content: [{ type: 'text', value: 'Install ' }, { type: 'text', value: 'The', marks: [{ type: 'bold' }] }, { type: 'text', value: ' Tool' }] },
    heading('Set up GitHub'),
    heading('API keys'),
    heading('Step one: Pick a host'),
  ],
});

function repo(lintConfig) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'case-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: lintConfig }));
  return dir;
}

const caseRows = (blocks, headingCase, terms) => lint(blocks, String, { headingCase, terms }).filter((p) => p.rule === 'heading-case');

test('sentence case flags "Install The Tool" and leaves a term, an acronym and the word after a colon', () => {
  const rows = caseRows(doc().blocks, 'sentence', { Github: 'GitHub' });
  assert.deepEqual(rows, [{ rule: 'heading-case', path: '/blocks/0', message: 'the heading "Install The Tool" is not in sentence case; write "Install the tool"' }]);
  assert.deepEqual(caseRows(doc().blocks, undefined), [], 'off unless a case is set');
});

test('title case flags "Install the tool", leaves its minor word lower and flags a minor word left capitalised', () => {
  assert.deepEqual(caseRows([heading('Install the tool')], 'title').map((p) => p.message), ['the heading "Install the tool" is not in title case; write "Install the Tool"']);
  assert.deepEqual(caseRows([heading('Pick Of The Day')], 'title').map((p) => p.message), ['the heading "Pick Of The Day" is not in title case; write "Pick of the Day"']);
  assert.deepEqual(caseRows([heading('Install the Tool'), heading('Set up the API')], 'title'), []);
});

test('fix recases the heading\'s text leaves and keeps the bold mark', () => {
  const blocks = doc().blocks;
  const { fixes } = fixDoc(blocks, new Set(), { Github: 'GitHub' }, 'sentence');
  assert.deepEqual(fixes, [{ rule: 'heading-case', path: '/blocks/0', message: 'Install The Tool -> Install the tool' }]);
  assert.deepEqual(blocks[0].content, [{ type: 'text', value: 'Install ' }, { type: 'text', value: 'the', marks: [{ type: 'bold' }] }, { type: 'text', value: ' tool' }]);
  assert.deepEqual(fixDoc(doc().blocks, new Set(['heading-case']), undefined, 'sentence').fixes, []);
});

test('an http:// link, image src and card action are insecure-link; localhost and https are not', () => {
  const blocks = [
    { type: 'paragraph', content: [{ type: 'text', value: 'the tide table', marks: [{ type: 'link', href: 'http://example.com/tides' }] }] },
    { type: 'image', src: 'http://example.com/a.png', alt: 'A harbour at dawn' },
    { type: 'paragraph', content: [{ type: 'text', value: 'local', marks: [{ type: 'link', href: 'http://localhost:3000/' }] }, { type: 'text', value: ' and ' }, { type: 'text', value: 'loop', marks: [{ type: 'link', href: 'http://127.0.0.1/x' }] }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'safe', marks: [{ type: 'link', href: 'https://example.com/' }] }] },
    { type: 'card', slots: { action: [{ type: 'action', label: 'Book a berth', href: 'http://example.com/book' }] } },
  ];
  const rows = lint(blocks).filter((p) => p.rule === 'insecure-link');
  assert.deepEqual(rows.map((p) => p.path), ['/blocks/0', '/blocks/1', '/blocks/4/slots/action/0']);
  assert.equal(rows[0].message, 'http://example.com/tides is sent unencrypted; use https://example.com/tides if the site serves it');
});

test('lint reads lint.headingCase from portable-doc.json, --fix writes "Install the tool", check flags it, and a wrong case is refused', async () => {
  const dir = repo({ headingCase: 'sentence', terms: { Github: 'GitHub' } });
  const listed = await call(dir, ['lint', '--json', 'doc.json']);
  assert.equal(listed.status, 1);
  assert.deepEqual(JSON.parse(listed.stdout).map((p) => [p.rule, p.path]), [['heading-case', '/blocks/0']]);
  assert.equal((await call(dir, ['check', 'doc.json'])).status, 1);
  const fixed = await call(dir, ['lint', 'doc.json', '--fix', '--write']);
  assert.equal(fixed.status, 0, fixed.stderr);
  assert.match(fixed.stderr, /fixed heading-case at \/blocks\/0: Install The Tool -> Install the tool/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8')).blocks[0].content[1].value, 'the');
  const title = repo({ headingCase: 'title' });
  assert.match((await call(title, ['lint', 'doc.json'])).stdout, /heading-case at \/blocks\/2: the heading "API keys" is not in title case; write "API Keys"/);
  const wrong = await call(repo({ headingCase: 'upper' }), ['lint', 'doc.json']);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /"lint.headingCase" must be "sentence" or "title"/);
});

test('MCP lint takes heading_case, fixes with it, and refuses another value', async () => {
  const got = (await callTool({}, 'lint', { doc: doc(), heading_case: 'sentence', terms: { Github: 'GitHub' } })).structuredContent;
  assert.deepEqual(got.problems.map((p) => p.rule), ['heading-case']);
  const fixed = (await callTool({}, 'lint', { doc: doc(), heading_case: 'sentence', terms: { Github: 'GitHub' }, fix: true })).structuredContent;
  assert.deepEqual(fixed.fixed, [{ rule: 'heading-case', path: '/blocks/0', before: 'Install The Tool', after: 'Install the tool' }]);
  assert.deepEqual(fixed.problems, []);
  await assert.rejects(callTool({}, 'lint', { doc: doc(), heading_case: 'upper' }), /heading_case must be sentence or title/);
  const checked = (await callTool({}, 'check', { doc: doc(), heading_case: 'title' })).structuredContent;
  assert.ok(checked.problems.some((p) => p.rule === 'heading-case'));
});
