// links lists wikilinks, and links --check resolves each [[target]] against the docs given:
// a title or file name, and a #heading in it, case ignored; an unmatched one is missing, with did-you-mean.
// One file checked alone looks a [[target]] up among the docs in its folder too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { missingWikilinks, wikiPages, wikilinks } from './wikilinks.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const wiki = (target, alias) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see ' }, { type: 'wikilink', target, children: [{ type: 'text', value: target }], ...(alias ? { alias } : {}) }] });

/** A temp folder of two docs: guide.json titled Guide with an Install heading, notes.json linking to it. */
function folder(targets) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wikilinks-'));
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify({ title: 'Guide', blocks: [heading('Install')] }));
  fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify({ title: 'Notes', blocks: targets.map((t) => wiki(t)) }));
  return dir;
}

test('wikilinks finds each wikilink with its target, alias as its words', () => {
  assert.deepEqual(wikilinks([heading('Intro'), wiki('Setup', 'the setup')]), [{ href: '[[Setup]]', text: 'the setup', path: '/blocks/1', kind: 'wikilink', target: 'Setup' }]);
});

test('[[Guide]] and [[guide#install]] resolve in a folder of two docs; [[Gide]] is missing with did-you-mean Guide', () => {
  const docs = [
    { file: 'docs/guide.json', doc: { title: 'Guide', blocks: [heading('Install')] } },
    { file: 'docs/notes.json', doc: { title: 'Notes', blocks: [wiki('Guide'), wiki('guide#install'), wiki('Gide')] } },
  ];
  const r = missingWikilinks('docs/notes.json', docs[1].doc, wikiPages(docs));
  assert.equal(r.checked, 3);
  assert.deepEqual(r.missing, [{ href: '[[Gide]]', path: '/blocks/2', near: '[[Guide]]' }]);
});

test('a missing #heading in a found doc names the nearest anchor; a file name matches too', () => {
  const docs = [{ file: 'guide.json', doc: { blocks: [heading('Install')] } }];
  const r = missingWikilinks('x.json', { blocks: [wiki('GUIDE#instal'), wiki('guide#Install')] }, wikiPages(docs));
  assert.deepEqual(r.missing, [{ href: '[[GUIDE#instal]]', path: '/blocks/0', near: '[[GUIDE#install]]' }]);
});

test('links lists a wikilink, in text and --json', async () => {
  const dir = folder(['Guide']);
  const file = path.join(dir, 'notes.json');
  const text = await call(['links', file]);
  assert.equal(text.status, 0, text.stderr);
  assert.equal(text.stdout, '[[Guide]]  Guide  /blocks/0\n');
  const json = await call(['links', '--json', file]);
  assert.deepEqual(JSON.parse(json.stdout), [{ href: '[[Guide]]', text: 'Guide', path: '/blocks/0', kind: 'wikilink', target: 'Guide' }]);
  fs.rmSync(dir, { recursive: true });
});

test('links --check on the folder passes [[Guide]] and [[guide#install]], prints [[Gide]] missing and exits 1', async () => {
  const dir = folder(['Guide', 'guide#install', 'Gide']);
  const r = await call(['links', '--check', dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(
    r.stdout,
    `${path.join(dir, 'notes.json')}: missing [[Gide]] at /blocks/2; did you mean [[Guide]]?\n` +
      '3 relative, #name or wikilinks checked, 1 missing; 0 other links skipped (URLs, /paths, mailto:, tel:, data:)\n',
  );
  fs.rmSync(dir, { recursive: true });
});

test('links --check on notes.json skips a dangling .json symlink beside it and still finds [[Guide]]', async () => {
  const dir = folder(['Guide']);
  fs.symlinkSync(path.join(dir, 'gone.json'), path.join(dir, '.#notes.json'));
  const r = await call(['links', '--check', path.join(dir, 'notes.json')]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /1 relative, #name or wikilinks? checked, 0 missing/);
  fs.rmSync(dir, { recursive: true });
});

test('links --check on notes.json alone finds [[Guide]] and [[guide#install]] in its folder; [[Gide]] still missing', async () => {
  const dir = folder(['Guide', 'guide#install']);
  const file = path.join(dir, 'notes.json');
  const ok = await call(['links', '--check', file]);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  fs.writeFileSync(file, JSON.stringify({ title: 'Notes', blocks: [wiki('Guide'), wiki('Gide')] }));
  const r = await call(['links', '--check', file]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /: missing \[\[Gide\]\] at \/blocks\/1; did you mean \[\[Guide\]\]\?\n/);
  fs.rmSync(dir, { recursive: true });
});
