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

const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: 'there' }] }] });
const heading = (text) => ({ type: 'heading', level: 2, text });
const guide = { title: 'Guide', blocks: [heading('Installation'), heading('Usage'), link('#install'), link('#usage')] };
const notes = { title: 'Notes', blocks: [link('./guide.json#install'), link('./other.json#install'), wiki('Guide#install'), link('https://example.com/guide.json#install')] };
const other = { title: 'Other', blocks: [heading('Install'), link('#install')] };

test('relink --redirects rewrites links to a renamed anchor, skips a stale entry, and --dry-run writes nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relink-redirects-'));
  try {
    const docs = path.join(dir, 'docs');
    fs.mkdirSync(docs);
    const at = (name) => path.join(docs, name);
    const map = path.join(dir, 'map.json');
    fs.writeFileSync(at('guide.json'), JSON.stringify(guide));
    fs.writeFileSync(at('notes.json'), JSON.stringify(notes));
    fs.writeFileSync(at('other.json'), JSON.stringify(other));
    // other.json still has #install, so its entry is a stale redirect.
    fs.writeFileSync(map, JSON.stringify([{ doc: 'guide.json', from: 'install', to: 'installation' }, { doc: at('other.json'), from: 'install', to: 'setup' }]));
    const before = fs.readdirSync(docs).map((f) => fs.readFileSync(at(f), 'utf8'));
    const stale = `${map}: ${at('other.json')} #install -> #setup skipped: #install is still there (stale redirect)\n`;
    const lines =
      `${at('guide.json')}: /blocks/2: #install -> #installation\n` +
      `${at('notes.json')}: /blocks/0: ./guide.json#install -> ./guide.json#installation\n` +
      `${at('notes.json')}: /blocks/2: [[Guide#install]] -> [[Guide#installation]]\n`;

    const dry = await call(['relink', '--redirects', map, docs, '--dry-run']);
    assert.equal(dry.status, 1, dry.stderr);
    assert.equal(dry.stdout, lines);
    assert.equal(dry.stderr, stale);
    assert.deepEqual(fs.readdirSync(docs).map((f) => fs.readFileSync(at(f), 'utf8')), before);

    const json = await call(['relink', '--redirects', map, docs, '--dry-run', '--json']);
    assert.equal(json.status, 1, json.stderr);
    const rows = JSON.parse(json.stdout);
    assert.deepEqual(rows.at(-1), { skipped: [{ doc: at('other.json'), from: 'install', to: 'setup', why: '#install is still there (stale redirect)' }] });
    assert.deepEqual(rows.slice(0, -1).map((r) => r.to), ['#installation', './guide.json#installation', '[[Guide#installation]]']);

    const r = await call(['relink', '--redirects', map, docs]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, lines);
    assert.equal(r.stderr, stale);
    assert.deepEqual(JSON.parse(fs.readFileSync(at('guide.json'), 'utf8')), { ...guide, blocks: [...guide.blocks.slice(0, 2), link('#installation'), link('#usage')] });
    assert.deepEqual(JSON.parse(fs.readFileSync(at('notes.json'), 'utf8')), { ...notes, blocks: [link('./guide.json#installation'), link('./other.json#install'), wiki('Guide#installation'), notes.blocks[3]] });
    assert.deepEqual(JSON.parse(fs.readFileSync(at('other.json'), 'utf8')), other);

    const again = await call(['relink', '--redirects', map, docs]);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(again.stdout, `no link to an anchor in ${map}\n`);

    fs.writeFileSync(map, '{"not": "a map"}');
    const bad = await call(['relink', '--redirects', map, docs]);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /not a redirects map/);
    const both = await call(['relink', '--redirects', map, docs, '--prefix']);
    assert.equal(both.status, 2);
    assert.match(both.stderr, /--redirects goes without --prefix/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
