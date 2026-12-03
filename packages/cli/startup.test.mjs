// portable-doc starts fast: a hook or an editor that runs --version or validate on every save
// pays only for what that command needs. Each run reports its own CPU time and every module it
// resolved, from a preload, so the budget is the child's and the module list is exact.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';

const bin = fileURLToPath(new URL('./bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-startup-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const watch = path.join(tmp, 'watch.mjs');
fs.writeFileSync(watch, `import fs from 'node:fs';
import module from 'node:module';
const loaded = [];
module.registerHooks({ resolve(specifier, context, next) { const resolved = next(specifier, context); loaded.push(resolved.url); return resolved; } });
process.on('exit', () => { const { user, system } = process.cpuUsage(); fs.writeFileSync(process.env.STARTUP_REPORT, JSON.stringify({ cpu: user + system, loaded })); });
`);

/** Run the bin with `args`: its result, its CPU time in microseconds and the URL of every module it resolved. */
function started(args) {
  const report = path.join(tmp, `report-${args.length}-${args[0]}.json`);
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(watch).href, bin, ...args], { encoding: 'utf8', input: '', env: { ...process.env, STARTUP_REPORT: report } });
  assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
  return { ...r, ...JSON.parse(fs.readFileSync(report, 'utf8')) };
}

const HEAVY = /\/node_modules\/(?:react|react-dom|markdown-it)\/|\/packages\/react\/|\/packages\/cli\/(?:lsp[-.]|commands\/lsp\.js)/;
const commandFiles = (loaded) => loaded.filter((url) => url.includes('/packages/cli/commands/'));

test('the preload can see what loads', () => {
  assert.equal(typeof module.registerHooks, 'function', 'node:module registerHooks (Node 22.15 or later) is needed to list the modules');
  const { loaded } = started(['--version']);
  assert.ok(loaded.some((url) => url.endsWith('/packages/cli/registry.js')), loaded.join('\n'));
});

test('--version answers under 200 ms of CPU and loads no command, React, markdown-it or LSP module', () => {
  const { stdout, cpu, loaded } = started(['--version']);
  assert.match(stdout, /^\d+\.\d+\.\d+\S*\n$/);
  withinBudget(200, cpu, '--version');
  assert.deepEqual(loaded.filter((url) => HEAVY.test(url)), []);
  assert.deepEqual(commandFiles(loaded), []);
});

test('--help lists every command from the manifest with no command file loaded', () => {
  const { stdout, loaded } = started(['--help']);
  assert.match(stdout, /\n {2}validate \[file\.\.\.\]/);
  assert.deepEqual(commandFiles(loaded), []);
});

test('validate on a small doc answers under 400 ms of CPU and loads its own command, no React or LSP module', () => {
  const doc = path.join(tmp, 'small.json');
  fs.writeFileSync(doc, JSON.stringify({ title: 'Small', blocks: [{ type: 'paragraph', text: 'Small.' }, { type: 'paragraph', text: 'One line.' }] }));
  const { cpu, loaded } = started(['validate', doc]);
  withinBudget(400, cpu, 'validate');
  assert.deepEqual(loaded.filter((url) => HEAVY.test(url) && !url.includes('/markdown-it/')), []);
  const commands = commandFiles(loaded);
  assert.ok(commands.some((url) => url.endsWith('/commands/validate.js')), commands.join('\n'));
  assert.ok(commands.length < 5, `validate loads only what it needs, not ${commands.length} command files:\n${commands.join('\n')}`);
});
