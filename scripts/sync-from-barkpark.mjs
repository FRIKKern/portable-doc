import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { makeDocSchema } from '../packages/cli/doc-schema.js';
import { jsonText } from '../packages/cli/json.js';
import { readBlockSchema } from '../packages/validate/spec-merge.js';
import { draw } from './lib/heatmap.mjs';
import { BARKPARK_EDITOR, copyEditor, editorErrors, editorHashes, prefixed } from './lib/editor.mjs';
import { BARKPARK_PACK, BARKPARK_REPO, PACK_DIRS, VSCODE_SCHEMA, checkPack, diff, hashes, sha256, stampId } from './lib/pack.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'pr-body': { type: 'string' } },
});
if (positionals.length !== 1) {
  console.error('usage: node scripts/sync-from-barkpark.mjs <barkpark checkout> [--pr-body <file>]');
  process.exit(2);
}

// Barkpark's license, recorded in SOURCE.json for THIRD-PARTY.md (scripts/third-party.test.mjs holds the two equal).
const LICENSE = 'Apache-2.0';
const barkpark = positionals[0];
const source = path.join(barkpark, BARKPARK_PACK);
const root = fileURLToPath(new URL('..', import.meta.url));
const sourceErrors = [...checkPack(source), ...draw(source).errors, ...editorErrors(barkpark)];
if (sourceErrors.length) {
  console.error(`Barkpark's pack or editor at ${barkpark} is not valid, nothing copied:\n${sourceErrors.join('\n')}`);
  process.exit(1);
}

const commit = execFileSync('git', ['-C', barkpark, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const schemaFile = path.join(root, VSCODE_SCHEMA);
// Core and its packs where Barkpark's spec is split (its decision 0014), so no pack's types drop out of the schema.
const blockSchema = readBlockSchema(path.join(source, 'spec'));
const schema = Buffer.from(jsonText(makeDocSchema(blockSchema)));
const all = () => ({
  ...hashes(root),
  ...prefixed(editorHashes(root)),
  ...(fs.existsSync(schemaFile) && { [VSCODE_SCHEMA]: sha256(schemaFile) }),
});
const before = { stamp: stampId(root), files: all() };
for (const dir of PACK_DIRS) {
  fs.rmSync(path.join(root, dir), { recursive: true, force: true });
  fs.cpSync(path.join(source, dir), path.join(root, dir), { recursive: true });
}
const editor = copyEditor(barkpark, root);
const files = hashes(root);
fs.writeFileSync(path.join(root, 'SOURCE.json'), `${JSON.stringify({ repo: BARKPARK_REPO, commit, path: BARKPARK_PACK, license: LICENSE, files, editor }, null, 2)}\n`);
if (!fs.existsSync(schemaFile) || !fs.readFileSync(schemaFile).equals(schema)) {
  fs.mkdirSync(path.dirname(schemaFile), { recursive: true });
  fs.writeFileSync(schemaFile, schema);
}

const after = stampId(root);
const d = diff(before.files, all());
const title = `Sync from Barkpark ${commit.slice(0, 12)}: stamp ${before.stamp} → ${after}`;

if (values['pr-body']) {
  const list = (kind) => d[kind].map((f) => `- \`${f}\``).join('\n') || '- none';
  fs.writeFileSync(values['pr-body'], `| | |
|---|---|
| Barkpark commit | [\`${commit.slice(0, 12)}\`](https://github.com/FRIKKern/barkpark/commit/${commit}) |
| Old stamp | \`${before.stamp}\` |
| New stamp | \`${after}\` |
| Files | ${d.added.length} added, ${d.changed.length} changed, ${d.removed.length} removed |

Written by \`scripts/sync-from-barkpark.mjs\` from \`${BARKPARK_PACK}\` and \`${BARKPARK_EDITOR}\`. Barkpark is the source (Z9): fix it there, never here.

### Added
${list('added')}

### Changed
${list('changed')}

### Removed
${list('removed')}
`);
}
console.log(title);
