import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');

test('render --format slack-blocks prints Block Kit messages as JSON: a header, a section, a divider', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-slack-blocks-'));
  const file = path.join(dir, 'page.json');
  const blocks = [
    { type: 'heading', level: 1, content: [{ type: 'text', value: 'Launch' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'Ships today.' }] },
    { type: 'divider' },
  ];
  fs.writeFileSync(file, JSON.stringify({ title: 'Page', blocks }));
  const r = spawnSync(process.execPath, [bin, 'render', file, '--format', 'slack-blocks'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.endsWith('}\n'));
  assert.deepEqual(JSON.parse(r.stdout), {
    messages: [
      {
        blocks: [
          { type: 'header', text: { type: 'plain_text', text: 'Launch', emoji: true } },
          { type: 'section', text: { type: 'mrkdwn', text: 'Ships today.' } },
          { type: 'divider' },
        ],
      },
    ],
  });
});
