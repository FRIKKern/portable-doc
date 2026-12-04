// SPDX-License-Identifier: Apache-2.0
// portable-doc glossary: each glossary term's first use in every doc with the address of its definition,
// --link making those uses links, the terms nobody uses and, with --undefined, the jargon nobody defined.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-glossary-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Each run starts in `dir`, a temp folder with a .git in it, so the config search stops there.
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

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const link = (href) => ({ type: 'link', href });
const heading = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const para = (id, ...content) => ({ id, type: 'paragraph', content });

// Three terms: two level-2 headings (Tide window with an alias) and a table row.
const GLOSSARY = {
  title: 'Glossary',
  blocks: [
    heading(1, 'Glossary'),
    heading(2, 'API'),
    para('api-is', t('The interface programs call.')),
    heading(2, 'Tide window'),
    para('window-is', t('The hours a boat can pass the bar.')),
    para('window-also', t('Also: slack water')),
    { id: 'gear', type: 'table', head: [[t('Term')], [t('Meaning')]], rows: [[[t('Bollard')], [t('A post to tie up to.')]]] },
  ],
};
const GUIDES = {
  'deploy.json': {
    title: 'Deploy',
    blocks: [
      heading(2, 'API keys'),
      para('call', t('Call the '), t('API', ['bold']), t(' before the tide window closes; the API answers.')),
      { id: 'run', type: 'code', code: 'curl API' },
      para('ask', t('Ask NASA about the ESA plan.')),
    ],
  },
  'moor.json': { title: 'Moor', blocks: [para('moor', { type: 'code', value: 'API' }, { type: 'text', id: 'w', value: ' Moor in slack water. NASA and ESA agree.' })] },
  'ops.json': { title: 'Ops', blocks: [para('ops', t('NASA runs the night shift.'))] },
};

let n = 0;
/** A temp git root holding glossary.json and guides/ with the three guides; `config` as portable-doc.json when given. */
function folder(config) {
  const dir = path.join(tmp, `run-${n++}`);
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'guides'));
  fs.writeFileSync(path.join(dir, 'glossary.json'), JSON.stringify(GLOSSARY));
  for (const [name, doc] of Object.entries(GUIDES)) fs.writeFileSync(path.join(dir, 'guides', name), JSON.stringify(doc));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return dir;
}
const doc = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, 'guides', name), 'utf8'));
const g = (name) => path.join('guides', name);

test('lists each term\'s first use in each guide with its anchor, an alias leading to its term, and the unused term', async () => {
  const dir = folder();
  const r = await call(dir, ['glossary', 'guides', '--glossary', 'glossary.json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    `${g('deploy.json')}: /blocks/1: API -> ../glossary.json#api\n` +
      `${g('deploy.json')}: /blocks/1: Tide window -> ../glossary.json#tide-window\n` +
      `${g('moor.json')}: /blocks/0: Tide window -> ../glossary.json#tide-window\n` +
      'unused:\n  Bollard\n',
  );
  // Listing writes nothing.
  assert.deepEqual(doc(dir, 'deploy.json'), GUIDES['deploy.json']);
});

test('--link links only the first use in each doc, not in headings or code, keeping marks and ids', async () => {
  const dir = folder();
  const r = await call(dir, ['glossary', 'guides', '--glossary', 'glossary.json', '--link']);
  assert.equal(r.status, 0, r.stderr);
  const deploy = doc(dir, 'deploy.json');
  assert.deepEqual(deploy.blocks[0], GUIDES['deploy.json'].blocks[0], 'the heading is left alone');
  assert.deepEqual(deploy.blocks[1], para('call', t('Call the '), t('API', ['bold', link('../glossary.json#api')]), t(' before the '), t('tide window', [link('../glossary.json#tide-window')]), t(' closes; the API answers.')));
  assert.deepEqual(deploy.blocks.slice(2), GUIDES['deploy.json'].blocks.slice(2), 'code is left alone');
  assert.deepEqual(doc(dir, 'moor.json').blocks, [para('moor', { type: 'code', value: 'API' }, { type: 'text', id: 'w', value: ' Moor in ' }, t('slack water', [link('../glossary.json#tide-window')]), t('. NASA and ESA agree.'))]);
  assert.deepEqual(doc(dir, 'ops.json'), GUIDES['ops.json'], 'a guide with no term is not rewritten');
  assert.equal(fs.readFileSync(path.join(dir, 'guides', 'deploy.json'), 'utf8'), `${JSON.stringify(deploy, null, 2)}\n`, 'written as format writes it');
  // A first use linked to its definition counts as linked: a second run links nothing more.
  const again = await call(dir, ['glossary', 'guides', '--glossary', 'glossary.json', '--link']);
  assert.equal(again.stdout, 'unused:\n  Bollard\n');
  assert.deepEqual(doc(dir, 'deploy.json'), deploy);
});

test('--undefined lists a word with two capitals used in three docs that the glossary lacks, not one in two', async () => {
  const dir = folder();
  const r = await call(dir, ['glossary', 'guides', '--glossary', 'glossary.json', '--undefined']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.endsWith('unused:\n  Bollard\nundefined:\n  NASA  3 docs\n'), r.stdout);
});

test('--json prints { links, unused, undefined }; portable-doc.json\'s glossary stands in for --glossary', async () => {
  const dir = folder({ glossary: 'glossary.json' });
  const r = await call(dir, ['glossary', 'guides', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(out), ['links', 'unused', 'undefined']);
  assert.deepEqual(out.links[0], { file: g('deploy.json'), path: '/blocks/1', term: 'API', anchor: 'api', href: '../glossary.json#api' });
  assert.equal(out.links.length, 3);
  assert.deepEqual(out.unused, ['Bollard']);
  assert.deepEqual(out.undefined, [{ word: 'NASA', docs: 3 }]);
});

test('with no glossary doc, or one that cannot be read, it exits 2 and says what to give', async () => {
  const dir = folder();
  const none = await call(dir, ['glossary', 'guides']);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /--glossary <doc>/);
  const missing = await call(dir, ['glossary', 'guides', '--glossary', 'nope.json']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /nope\.json/);
});
