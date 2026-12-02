import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');

test('render --format confluence prints storage format: a callout as a panel macro, code as the code macro, an expandable as expand', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-confluence-'));
  const file = path.join(dir, 'page.json');
  const blocks = [
    { type: 'callout', tone: 'info', title: 'Heads up', content: [{ type: 'text', value: 'Read me.' }] },
    { type: 'code', lang: 'js', value: 'let a = 1;' },
    { type: 'expandable', summary: 'Details', blocks: [{ type: 'paragraph', text: 'More.' }] },
  ];
  fs.writeFileSync(file, JSON.stringify({ title: 'Page', blocks }));
  const r = spawnSync(process.execPath, [bin, 'render', file, '--format', 'confluence'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    [
      '<ac:structured-macro ac:name="info"><ac:parameter ac:name="title">Heads up</ac:parameter><ac:rich-text-body><p>Read me.</p></ac:rich-text-body></ac:structured-macro>',
      '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">javascript</ac:parameter><ac:plain-text-body><![CDATA[let a = 1;]]></ac:plain-text-body></ac:structured-macro>',
      '<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">Details</ac:parameter><ac:rich-text-body><p>More.</p></ac:rich-text-body></ac:structured-macro>',
      '',
    ].join('\n'),
  );
});
