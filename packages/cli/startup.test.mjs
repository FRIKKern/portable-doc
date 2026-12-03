// SPDX-License-Identifier: Apache-2.0
// portable-doc starts fast: a hook or an editor runs --version or validate on every save, so the bin
// lists the commands from commands/manifest.json and loads a command's file only when it runs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-startup-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const put = (name, text) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, text);
  return file;
};
// The child's own CPU time, written as it exits: CPU time, not wall time (scripts/lib/cpu-budget.mjs).
const cpu = put('cpu.mjs', "import fs from 'node:fs';\nprocess.on('exit', () => { const { user, system } = process.cpuUsage(); fs.writeFileSync(process.env.PD_CPU, String(user + system)); });\n");
// Every module the child resolves, one URL per line.
put('hooks.mjs', "import fs from 'node:fs';\nlet log;\nexport function initialize(data) { log = data.log; }\nexport async function resolve(specifier, context, next) { const r = await next(specifier, context); fs.appendFileSync(log, `${r.url}\\n`); return r; }\n");
const trace = put('trace.mjs', "import { register } from 'node:module';\nregister('./hooks.mjs', import.meta.url, { data: { log: process.env.PD_TRACE } });\n");
const doc = put('small.json', JSON.stringify({ title: 'Small', blocks: [{ type: 'heading', level: 1, text: 'Small' }, { type: 'paragraph', text: 'A small doc.' }] }));

let runs = 0;
function runBin(preload, args) {
  const out = path.join(tmp, `out-${++runs}`);
  const r = spawnSync(process.execPath, ['--import', preload, bin, ...args], { input: '', encoding: 'utf8', env: { ...process.env, PD_CPU: out, PD_TRACE: out } });
  return { ...r, out: fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '' };
}
const cpuOf = (r) => {
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.out, /^\d+$/, 'the child wrote its CPU time');
  return Number(r.out);
};
const modulesOf = (args) => {
  const r = runBin(trace, args);
  assert.equal(r.status, 0, r.stderr);
  return r.out.split('\n').filter(Boolean);
};
// React (and the renderer), markdown-it and the language server: what a start must not pay for.
const HEAVY = /\/node_modules\/(?:react|react-dom|markdown-it)\/|\/packages\/react\/|\/packages\/cli\/(?:lsp[^/]*|commands\/lsp)\.js$/;
const LSP_OR_REACT = /\/node_modules\/(?:react|react-dom)\/|\/packages\/react\/|\/packages\/cli\/(?:lsp[^/]*|commands\/lsp)\.js$/;

test('--version answers within 200 ms of CPU and loads no command, react, markdown-it or lsp module', () => {
  const r = runBin(cpu, ['--version']);
  assert.match(r.stdout, /^\d+\.\d+\.\d+\S*\n$/);
  withinBudget(200, cpuOf(r), 'portable-doc --version');
  const modules = modulesOf(['--version']);
  assert.ok(modules.some((url) => url.endsWith('/packages/cli/index.js')), 'the trace saw the bin load index.js');
  assert.deepEqual(modules.filter((url) => HEAVY.test(url) || /\/packages\/cli\/commands\//.test(url)), []);
});

test('validate on a small doc answers within 400 ms of CPU and loads its own command, not react or the lsp', () => {
  const r = runBin(cpu, ['validate', doc]);
  assert.equal(r.stdout, `${doc}: ok\n`);
  withinBudget(400, cpuOf(r), 'portable-doc validate');
  const modules = modulesOf(['validate', doc]);
  assert.ok(modules.some((url) => url.endsWith('/packages/cli/commands/validate.js')), 'the trace saw validate load');
  assert.deepEqual(modules.filter((url) => LSP_OR_REACT.test(url)), []);
  assert.deepEqual(modules.filter((url) => /\/packages\/cli\/commands\/(?:render|book|preview|convert|lsp|completion)\.js$/.test(url)), [], 'no other command\'s file');
});

test('--help lists every command from the manifest and loads no command file', () => {
  const r = runBin(trace, ['--help']);
  assert.equal(r.status, 0, r.stderr);
  const names = JSON.parse(fs.readFileSync(path.join(here, 'commands', 'manifest.json'), 'utf8')).map((c) => c.name);
  for (const name of names) assert.match(r.stdout, new RegExp(`\\n {2}${name} `), name);
  assert.deepEqual(r.out.split('\n').filter((url) => /\/packages\/cli\/commands\//.test(url)), []);
});
