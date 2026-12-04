// SPDX-License-Identifier: Apache-2.0
// packages/validate's prepack (`in`) and postpack (`out`). validate reads its schema through
// schema.js, which in the repo re-exports spec/blocks.schema.json, outside the package, so a packed
// validate could not load. `in` copies the schema into the package as blocks.schema.json, then points
// schema.js at the copy; `out` points it back, then removes the copy. Each write lands by rename, so
// anything loading validate meanwhile reads one whole schema.js or the other, both the same schema.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const SPEC = at('../spec/blocks.schema.json');
const COPY = at('../packages/validate/blocks.schema.json');
const SCHEMA_JS = at('../packages/validate/schema.js');
const line = (from) => `export { default } from '${from}' with { type: 'json' };`;
const FROM_SPEC = line('../../spec/blocks.schema.json');
const FROM_COPY = line('./blocks.schema.json');

/** Write `text` to `file` by rename, so a reader never sees half of it. */
function put(file, text) {
  fs.writeFileSync(`${file}.tmp`, text);
  fs.renameSync(`${file}.tmp`, file);
}

/** Point schema.js's export line at `to`; it already is, or reads `from`. */
function point(from, to) {
  const text = fs.readFileSync(SCHEMA_JS, 'utf8');
  if (text.includes(to)) return;
  if (!text.includes(from)) throw new Error(`packages/validate/schema.js has neither export line; it should end with: ${FROM_SPEC}`);
  put(SCHEMA_JS, text.replace(from, to));
}

const step = process.argv[2];
if (step === 'in') {
  put(COPY, fs.readFileSync(SPEC, 'utf8'));
  point(FROM_SPEC, FROM_COPY);
} else if (step === 'out') {
  point(FROM_COPY, FROM_SPEC);
  fs.rmSync(COPY, { force: true });
} else {
  console.error('usage: node scripts/pack-validate-schema.mjs in|out');
  process.exitCode = 2;
}
