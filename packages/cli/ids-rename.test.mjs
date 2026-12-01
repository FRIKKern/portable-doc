import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const linkTo = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const doc = {
  blocks: [
    { type: 'heading', id: 'setup', level: 2, content: [{ type: 'text', value: 'Setup' }] },
    { type: 'paragraph', id: 'tide', content: [{ type: 'text', value: 'First do the ' }, linkTo('#setup', 'setup')] },
    { type: 'paragraph', content: [linkTo('#setup', 'Back to setup'), { type: 'text', value: ', or ' }, linkTo('#setup-2', 'another')] },
    { type: 'paragraph', content: [linkTo('./other.json#setup', 'Elsewhere')] },
  ],
};

test('ids --rename changes the block id and rewrites the doc\'s #links to it, and only those', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ids-rename-'));
  try {
    const file = path.join(dir, 'notes.json');
    const out = path.join(dir, 'out.json');
    fs.writeFileSync(file, JSON.stringify(doc));
    const r = await call(['ids', file, '--rename', 'setup', 'install', '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, `${file}: /blocks/0: id install, 2 links moved\n`);
    const got = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(got.blocks[0].id, 'install');
    assert.equal(got.blocks[1].content[1].marks[0].href, '#install');
    assert.equal(got.blocks[2].content[0].marks[0].href, '#install');
    assert.equal(got.blocks[2].content[2].marks[0].href, '#setup-2', 'another id is left alone');
    assert.equal(got.blocks[3].content[0].marks[0].href, './other.json#setup', 'another doc\'s #setup is left alone');
    assert.equal(got.blocks[2].id, undefined, '--rename adds no ids');
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).blocks[0].id, 'setup', 'the input is unchanged');

    const piped = await call(['ids', '--rename', 'setup', 'install'], JSON.stringify(doc));
    assert.equal(piped.status, 0, piped.stderr);
    assert.deepEqual(JSON.parse(piped.stdout), got);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ids --rename refuses an id in use, an unknown id or an empty one, and writes nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ids-rename-'));
  try {
    const file = path.join(dir, 'notes.json');
    const out = path.join(dir, 'out.json');
    fs.writeFileSync(file, JSON.stringify(doc));

    const clash = await call(['ids', file, '--rename', 'setup', 'tide', '-o', out]);
    assert.equal(clash.status, 2);
    assert.match(clash.stderr, /id tide is already used, at \/blocks\/1; nothing written/);
    assert.equal(fs.existsSync(out), false);

    const unknown = await call(['ids', file, '--rename', 'nope', 'x', '-o', out]);
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /no block has id nope; .*setup/);
    assert.equal(fs.existsSync(out), false);

    const near = await call(['ids', file, '--rename', 'setpu', 'x', '-o', out]);
    assert.equal(near.status, 2);
    assert.match(near.stderr, /did you mean setup\?/);

    const empty = await call(['ids', file, '--rename', 'setup', '', '-o', out]);
    assert.equal(empty.status, 2);
    assert.match(empty.stderr, /an id cannot be empty/);
    assert.equal(fs.existsSync(out), false);

    const short = await call(['ids', file, '--rename', 'setup']);
    assert.equal(short.status, 2);
    assert.match(short.stderr, /--rename needs the old id and the new one/);

    const checked = await call(['ids', file, '--check', '--rename', 'setup', 'install']);
    assert.equal(checked.status, 2);
    assert.match(checked.stderr, /takes no --rename/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
