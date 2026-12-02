// import reads an .mdx page through readMdx, alone or in a folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

const PAGE = "import Tabs from '@theme/Tabs';\n\n<Tabs>\n<TabItem value=\"a\">\n\nOne.\n\n</TabItem>\n</Tabs>\n\n<Admonition type=\"tip\">\nShort.\n</Admonition>\n";

test('import page.mdx, alone or in a folder, writes a tabs block and a callout and no import line', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mdx-'));
  fs.mkdirSync(path.join(dir, 'in'));
  fs.writeFileSync(path.join(dir, 'in', 'page.mdx'), PAGE);
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), stdinIsTTY: false };
  assert.equal(await main(['import', path.join(dir, 'in', 'page.mdx')], io), 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).blocks.map((b) => b.type), ['tabs', 'callout']);
  assert.equal(r.stdout.includes('import'), false);
  assert.match(r.stderr, /page\.mdx:1: mdx_esm_dropped at \/blocks\n/);
  assert.equal(await main(['import', path.join(dir, 'in'), '-o', path.join(dir, 'out')], io), 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'out', 'page.json'), 'utf8'));
  assert.deepEqual(doc.blocks.map((b) => b.type), ['tabs', 'callout']);
  fs.rmSync(dir, { recursive: true, force: true });
});
