import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { loadTools } from './tools.js';

test('TRANSCRIPT.md is what the transcript script writes today, and importing the script writes nothing', async () => {
  const file = new URL('TRANSCRIPT.md', import.meta.url);
  const before = fs.statSync(file).mtimeMs;
  const { transcript } = await import('./transcript.mjs');
  assert.equal(fs.statSync(file).mtimeMs, before);
  const fresh = await transcript();
  assert.match(fresh, /## 5\. Render it through the reader/);
  assert.equal(fs.readFileSync(file, 'utf8'), fresh, 'stale: run node packages/mcp/transcript.mjs');
});

test('a new tool file leaves TRANSCRIPT.md as it is: step 0 shows only the tools the steps call', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-transcript-tools-'));
  try {
    const kit = JSON.stringify(new URL('./tool-kit.js', import.meta.url).href);
    fs.writeFileSync(
      path.join(dir, 'scratch.js'),
      `import { DOC, LOCAL, result } from ${kit};\nexport const order = 0;\nexport const help = 'says scratch';\nexport const flow = 'scratch.js';\n` +
        "export const readme = '| `scratch` | `doc` | `{ scratch }` |';\n" +
        "export const schema = { annotations: LOCAL, description: 'scratch', inputSchema: { type: 'object', properties: { doc: DOC }, required: ['doc'], additionalProperties: false } };\n" +
        'export const handler = () => result({ scratch: true });\n',
    );
    const { toolsStep } = await import('./transcript.mjs');
    const names = (await loadTools()).map((t) => t.name);
    const extra = (await loadTools(pathToFileURL(`${dir}${path.sep}`))).map((t) => t.name);
    assert.deepEqual(extra, ['scratch']);
    const step = toolsStep([...extra, ...names]).join('\n');
    assert.equal(step, toolsStep(names).join('\n'));
    assert.ok(!step.includes('scratch'));
    assert.ok(fs.readFileSync(new URL('TRANSCRIPT.md', import.meta.url), 'utf8').includes(`${step}\n`), 'stale: run node packages/mcp/transcript.mjs');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('transcript --live with neither BARKPARK_URL nor BARKPARK_TOKEN exits 2, names both and leaves LIVE.md alone', () => {
  const file = new URL('LIVE.md', import.meta.url);
  const before = fs.statSync(file).mtimeMs;
  const env = { ...process.env };
  delete env.BARKPARK_URL;
  delete env.BARKPARK_TOKEN;
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('transcript.mjs', import.meta.url)), '--live'], { env, encoding: 'utf8' });
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /BARKPARK_URL/);
  assert.match(run.stderr, /BARKPARK_TOKEN/);
  assert.equal(fs.statSync(file).mtimeMs, before);
});

test('transcript with an unknown argument exits 2, names it and leaves TRANSCRIPT.md and LIVE.md alone', () => {
  const files = ['TRANSCRIPT.md', 'LIVE.md'].map((name) => new URL(name, import.meta.url));
  const before = files.map((file) => fs.statSync(file).mtimeMs);
  for (const arg of ['--liv', '--help']) {
    const run = spawnSync(process.execPath, [fileURLToPath(new URL('transcript.mjs', import.meta.url)), arg], { encoding: 'utf8' });
    assert.equal(run.status, 2, arg);
    assert.ok(run.stderr.includes(arg), run.stderr);
    assert.match(run.stderr, /usage: node packages\/mcp\/transcript\.mjs \[--live\]/);
    assert.equal(run.stdout, '', arg);
  }
  assert.deepEqual(files.map((file) => fs.statSync(file).mtimeMs), before);
});

test('transcript --live passes BARKPARK_TIMEOUT_MS on to the server it starts, and only when set', async () => {
  const { liveEnv } = await import('./transcript.mjs');
  const base = { BARKPARK_URL: 'https://reader.example', BARKPARK_TOKEN: 'synthetic', HOME: '/nowhere' };
  assert.deepEqual(liveEnv({ ...base, BARKPARK_TIMEOUT_MS: '30000' }), { BARKPARK_URL: 'https://reader.example', BARKPARK_TOKEN: 'synthetic', BARKPARK_TIMEOUT_MS: '30000' });
  assert.deepEqual(liveEnv(base), { BARKPARK_URL: 'https://reader.example', BARKPARK_TOKEN: 'synthetic' });
});
