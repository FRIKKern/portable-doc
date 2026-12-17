import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFiles, sha256 } from './pack.mjs';

export const RENDERERS = [{ renderer: 'ref', compare: 'dom', reference: true }, { renderer: 'text-b', compare: 'text' }];

export function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

// The sync runs without npm install, including in the synthetic checkouts.
export function syncScripts(root) {
  const scripts = fileURLToPath(new URL('../', import.meta.url));
  fs.cpSync(scripts, path.join(root, 'scripts'), { recursive: true, filter: (f) => !f.endsWith('.test.mjs') });
  const cli = path.join(root, 'packages', 'cli');
  fs.mkdirSync(cli, { recursive: true });
  for (const file of ['doc-schema.js', 'json.js']) {
    fs.copyFileSync(new URL(`../../packages/cli/${file}`, import.meta.url), path.join(cli, file));
  }
  const validate = path.join(root, 'packages', 'validate');
  fs.mkdirSync(validate, { recursive: true });
  fs.copyFileSync(new URL('../../packages/validate/spec-merge.js', import.meta.url), path.join(validate, 'spec-merge.js'));
  return root;
}

export function stamp(packRoot) {
  const goldens = path.join(packRoot, 'goldens');
  const files = Object.fromEntries(listFiles(goldens).filter((f) => f !== 'stamp.json').map((f) => [f, sha256(path.join(goldens, f))]));
  write(path.join(goldens, 'stamp.json'), `${JSON.stringify({ render_version: 'synthetic', files }, null, 2)}\n`);
}

export function report(packRoot, { renderer, compare, reference }, types, status) {
  const rows = types.map((type) => ({ type, ...status(renderer, type) }));
  const value = { renderer, compare, ...(reference && { reference }), pack_stamp: sha256(path.join(packRoot, 'goldens', 'stamp.json')), ran_at_sha: 'b'.repeat(40), rows };
  write(path.join(packRoot, 'conformance', `${renderer}.json`), `${JSON.stringify(value, null, 2)}\n`);
}

// A stand-in for Barkpark's paper editor: three source files, plus what git ignores there.
export function editor(dir, { tag = 'a' } = {}) {
  write(path.join(dir, 'package.json'), `{"name":"synthetic-editor","version":"0.0.0-${tag}"}\n`);
  write(path.join(dir, 'src', 'index.js'), `export const tag = '${tag}';\n`);
  write(path.join(dir, '.gitignore'), 'node_modules/\n/dist/\n');
  return dir;
}

export function pack(packRoot, { blocks = 80, types = Array.from({ length: blocks }, (_, i) => `b${i}`), tag = 'a', specTag = tag, locale = true, spec, renderers = RENDERERS, status = () => ({ status: 'pass' }) } = {}) {
  write(path.join(packRoot, 'spec', 'blocks.schema.json'), spec ? `${JSON.stringify(spec)}\n` : `{"title":"synthetic ${specTag}"}\n`);
  for (const type of types) {
    const golden = {
      type,
      tag,
      input: { type },
      expectedHtml: '<p>synthetic</p>',
      shape: [{ tag: 'p', classes: [], data: {}, children: [{ text: 'synthetic' }] }],
    };
    write(path.join(packRoot, 'goldens', 'blocks', `${type}.golden.json`), `${JSON.stringify(golden)}\n`);
  }
  if (locale) write(path.join(packRoot, 'goldens', 'locales', 'nb.golden.json'), `{"tag":"${tag}"}\n`);
  stamp(packRoot);
  for (const r of renderers) report(packRoot, r, types, status);
  return packRoot;
}
