// Loaded with `node --import`: writes every file this process reads or imports to REPO_READS, one path a line.
// Its node children do the same when NODE_OPTIONS carries the import. scripts/docs-site-inputs.test.mjs runs a site
// build under it. esbuild reads files in its own process; playgroundInputs (playground/build.mjs) names those.
import fs from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';

const log = process.env.REPO_READS;
if (!log) throw new Error('REPO_READS names no file');
const append = fs.appendFileSync;
const seen = new Set();
function note(file) {
  const name = file instanceof URL || String(file).startsWith('file:') ? fileURLToPath(String(file).split(/[?#]/)[0]) : typeof file === 'string' || Buffer.isBuffer(file) ? String(file) : null;
  if (name === null || seen.has(name)) return;
  seen.add(name);
  append(log, `${name.startsWith('/') ? name : `${process.cwd()}/${name}`}\n`);
}
for (const [holder, names] of [[fs, ['readFileSync', 'readFile', 'copyFileSync', 'copyFile', 'cpSync', 'openSync', 'open', 'createReadStream']], [fs.promises, ['readFile', 'copyFile', 'cp', 'open']]]) {
  for (const name of names) {
    const real = holder[name];
    holder[name] = function noted(file, ...rest) { note(file); return real.call(this, file, ...rest); };
  }
}
syncBuiltinESMExports();
registerHooks({ load(url, context, next) { if (url.startsWith('file:')) note(url); return next(url, context); } });
