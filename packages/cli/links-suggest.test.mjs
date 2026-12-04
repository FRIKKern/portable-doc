// links --check ends each missing line with the nearest real #anchor or file, when one is within 2 edits.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });

test('links --check suggests the nearest #anchor and file; a name with nothing near gets none; exit stays 1', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-suggest-'));
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify({ blocks: [heading('Usage')] }));
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [heading('Install'), linked('#instal'), linked('./gide.json'), linked('#zzzzzz'), linked('./guide.json#usag')] }));
  const r = await call(['links', '--check', file]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(
    r.stdout,
    `${file}: missing #instal at /blocks/1; did you mean #install?\n` +
      `${file}: missing ./gide.json at /blocks/2; did you mean ./guide.json?\n` +
      `${file}: missing #zzzzzz at /blocks/3\n` +
      `${file}: missing ./guide.json#usag at /blocks/4; did you mean ./guide.json#usage?\n` +
      '4 relative or #name links checked, 4 missing; 0 other links skipped (URLs, /paths, mailto:, tel:, data:)\n',
  );
  fs.rmSync(dir, { recursive: true });
});

// links --suggest: plain-words mentions of another doc's title or heading, as links to put in.
const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const MENTION_DOCS = {
  'api.json': { title: 'API reference', blocks: [{ type: 'heading', level: 2, content: [t('Rate limits')] }, { type: 'heading', level: 2, content: [t('errors')] }] },
  'guide.json': { title: 'Guide', blocks: [para(t('See the '), t('Rate limits section, then Rate limits again.', ['bold'])), para(t('Mind the errors.'))] },
  'notes.json': { blocks: [para(t('Rate limits', [{ type: 'link', href: './api.json#rate-limits' }])), para(t('rate limits', ['code'])), { type: 'code', code: 'Rate limits' }, para(t('In the API reference.'))] },
};
function mentionFolder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-mentions-'));
  for (const [name, doc] of Object.entries(MENTION_DOCS)) fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);
  return dir;
}

test('links --suggest names the first unlinked mention of a heading with its anchor; links, code and one lowercase word are left', async () => {
  const dir = mentionFolder();
  const r = await call(['links', '--suggest', dir]);
  assert.equal(r.status, 0, r.stderr);
  const [guide, notes] = ['guide.json', 'notes.json'].map((n) => path.join(dir, n));
  // notes.json links the heading already, so only its words naming the doc's title are a new address.
  assert.equal(r.stdout, `${guide}: /blocks/0: "Rate limits" -> ./api.json#rate-limits\n${notes}: /blocks/3: "API reference" -> ./api.json\n`);
  const json = await call(['links', '--suggest', '--json', dir]);
  assert.deepEqual(JSON.parse(json.stdout)[0], { file: guide, path: '/blocks/0', words: 'Rate limits', target: './api.json#rate-limits' });
  fs.rmSync(dir, { recursive: true });
});

test('links --suggest --apply links only the first mention, keeping its bold, and a second run finds nothing', async () => {
  const dir = mentionFolder();
  const r = await call(['links', '--suggest', '--apply', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /guide\.json: linked \/blocks\/0: "Rate limits" -> \.\/api\.json#rate-limits\n/);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'guide.json'), 'utf8'));
  assert.deepEqual(doc.blocks[0].content, [
    t('See the '),
    t('Rate limits', ['bold', { type: 'link', href: './api.json#rate-limits' }]),
    t(' section, then Rate limits again.', ['bold']),
  ]);
  assert.deepEqual(doc.blocks[1], MENTION_DOCS['guide.json'].blocks[1]);
  assert.equal((await call(['links', '--suggest', dir])).stdout, 'no unlinked mentions\n');
  fs.rmSync(dir, { recursive: true });
});

test('links --apply needs --suggest, and --suggest needs files', async () => {
  assert.equal((await call(['links', '--apply', 'x.json'])).status, 2);
  assert.equal((await call(['links', '--suggest', '--check', 'x.json'])).status, 2);
  assert.match((await call(['links', '--suggest'])).stderr, /needs files, not stdin/);
});
