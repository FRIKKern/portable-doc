import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';
import { blockSchema } from '@portable-doc/validate';
import { starter } from './commands/new.js';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const TYPES = [...Object.keys(blockSchema.definitions.blocks), ...Object.keys(blockSchema.definitions.aliases)];

// One program over the .d.ts and one .ts file per case; each file's diagnostic messages, by name.
function compile(dts, cases) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-schema-ts-'));
  try {
    fs.writeFileSync(path.join(dir, 'portable-doc.d.ts'), dts);
    const roots = Object.entries(cases).map(([name, source]) => {
      const file = path.join(dir, `${name}.ts`);
      fs.writeFileSync(file, `import type { Block, PortableDoc } from './portable-doc';\n${source}\n`);
      return file;
    });
    const options = { strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, types: [], skipDefaultLibCheck: true, noErrorTruncation: true };
    const byFile = { 'portable-doc': [], global: [] };
    for (const name of Object.keys(cases)) byFile[name] = [];
    for (const d of ts.getPreEmitDiagnostics(ts.createProgram(roots, options))) {
      const name = d.file ? path.basename(d.file.fileName).replace(/\.d\.ts$|\.ts$/, '') : 'global';
      (byFile[name] ?? byFile.global).push(ts.flattenDiagnosticMessageText(d.messageText, '\n'));
    }
    return byFile;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('schema --ts writes declarations that accept the starter doc and refuse an unknown field or type', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-schema-ts-out-'));
  let dts;
  try {
    const file = path.join(dir, 'portable-doc.d.ts');
    const r = await call(['schema', '--ts', '-o', file]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    dts = fs.readFileSync(file, 'utf8');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.equal((await call(['schema', '--ts'])).stdout, dts, 'stdout and -o give the same bytes');
  for (const type of TYPES) assert.ok(dts.includes(`\n  type: ${JSON.stringify(type)};\n`), `${type} has an interface`);

  const result = compile(dts, {
    good: `const doc: PortableDoc = ${JSON.stringify(starter('Typed'), null, 2)};\nconst types: Array<Block['type']> = ${JSON.stringify(TYPES)};`,
    field: `const doc: PortableDoc = { blocks: [{ type: 'heading', level: 2, text: 'A', colour: 'red' }] };`,
    unknown: `const doc: PortableDoc = [{ type: 'no-such-block', text: 'A' }];`,
  });
  assert.deepEqual(result['portable-doc'], [], 'the declarations type-check');
  assert.deepEqual(result.global, []);
  assert.deepEqual(result.good, [], 'the starter doc and every type name are accepted');
  assert.ok(result.field.some((m) => m.includes('colour')), `a heading with an unknown field is refused: ${result.field.join(' / ')}`);
  assert.ok(result.unknown.length > 0, 'a block of an unknown type is refused');
});

test('schema --ts --type prints that block type interface alone, an alias giving its type', async () => {
  const r = await call(['schema', '--ts', '--type', 'heading']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^export interface HeadingBlock \{\n {2}type: "heading";\n/);
  assert.equal(r.stdout.split('interface ').length, 2, 'one interface');
  assert.ok(!r.stdout.includes('PortableDoc'));
  assert.equal((await call(['schema', '--ts', '--type', 'h2'])).stdout, r.stdout);

  const typo = await call(['schema', '--ts', '--type', 'hedaing']);
  assert.equal(typo.status, 2);
  assert.equal(typo.stdout, '');
  assert.match(typo.stderr, /unknown block type "hedaing"\nDid you mean heading\?/);
});
