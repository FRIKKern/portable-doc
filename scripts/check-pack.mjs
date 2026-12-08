import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { draw } from './lib/heatmap.mjs';
import { EDITOR_DIR, barkparkEditorHashes, checkEditor, editorHashes } from './lib/editor.mjs';
import { BARKPARK_PACK, PACK_DIRS, checkPack, checkSource, diff, hashes, stampId } from './lib/pack.mjs';

const { values } = parseArgs({ options: { against: { type: 'string' } } });
const root = fileURLToPath(new URL('..', import.meta.url));
if (values.against === '') {
  console.error('check-pack: --against needs a Barkpark directory');
  process.exit(1);
}
// Check the pack paths before any of the checks open input files.
const unsafe = [];
for (const name of [...PACK_DIRS, 'SOURCE.json', 'packages', EDITOR_DIR]) {
  const at = path.join(root, name);
  const stat = fs.lstatSync(at, { throwIfNoEntry: false });
  if (!stat) continue;
  const sourceFile = name === 'SOURCE.json';
  if (sourceFile ? !stat.isFile() : !stat.isDirectory()) {
    const reason = stat.isSymbolicLink() ? 'a symlink' : `expected ${sourceFile ? 'a regular file' : 'a directory'}`;
    unsafe.push(`${name}: ${reason}`);
    break;
  }
  if (!PACK_DIRS.includes(name)) continue;
  for (const entry of fs.readdirSync(at, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() && !entry.isDirectory()) {
      unsafe.push(`${path.relative(root, path.join(entry.parentPath, entry.name))}: ${entry.isSymbolicLink() ? 'a symlink' : 'a special file'}`);
    }
  }
}
if (unsafe.length) {
  console.error(unsafe.join('\n'));
  process.exit(1);
}
const conformance = draw(root);
const errors = [...checkPack(root), ...conformance.errors, ...checkSource(root), ...checkEditor(root)];

if (values.against) {
  const d = diff(hashes(root), hashes(path.join(values.against, BARKPARK_PACK)));
  for (const kind of ['added', 'changed', 'removed']) for (const f of d[kind]) errors.push(`${f}: stale, ${kind} in Barkpark`);
  const e = diff(editorHashes(root), barkparkEditorHashes(values.against));
  for (const kind of ['added', 'changed', 'removed']) for (const f of e[kind]) errors.push(`${EDITOR_DIR}/${f}: stale, ${kind} in Barkpark`);
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`pack ok: stamp ${stampId(root)}, ${Object.keys(hashes(root)).length} files, ${conformance.reports.length} conformance reports, editor ${Object.keys(editorHashes(root)).length} files${values.against ? ', same as Barkpark' : ''}`);
