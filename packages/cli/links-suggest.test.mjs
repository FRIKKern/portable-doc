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
