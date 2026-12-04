// SPDX-License-Identifier: Apache-2.0
// Every types file a package names (package.json `types`, `typings` and each `types` condition in
// `exports`) parses as TypeScript. A declaration merged into the middle of another (as fromCanvas once
// landed inside fromDita's return type in packages/text/index.d.ts) breaks every TypeScript user of the
// package, and no runtime test notices: this one names the file and line. A parse only, no type check,
// so it runs in seconds in `npm run fences`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('..', import.meta.url));

// Every `types` path in an `exports` value, through any conditions; a pattern's target is checked as written.
const typesIn = (value) => (value && typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => (k === 'types' && typeof v === 'string' ? [v] : typesIn(v))) : []);

/** Each types file the packages name, as a path from the repo root (packages/editor is Barkpark's copy, left to its sync). */
export function typesFiles() {
  const out = new Set();
  for (const dir of fs.readdirSync(path.join(root, 'packages')).sort()) {
    const at = path.join(root, 'packages', dir, 'package.json');
    if (dir === 'editor' || !fs.existsSync(at)) continue;
    const pkg = JSON.parse(fs.readFileSync(at, 'utf8'));
    for (const file of [pkg.types, pkg.typings, ...typesIn(pkg.exports)].filter((f) => typeof f === 'string' && !f.includes('*'))) out.add(path.posix.join('packages', dir, path.posix.normalize(file)));
  }
  return [...out].sort();
}

/** `file: line:col message` for each syntax error in the TypeScript text `text`. */
export function parseErrors(file, text) {
  const host = ts.createCompilerHost({ noEmit: true, noResolve: true });
  const read = host.getSourceFile;
  host.getSourceFile = (name, ...rest) => (name === file ? ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true) : read(name, ...rest));
  const program = ts.createProgram([file], { noEmit: true, noResolve: true, noLib: true, types: [] }, host);
  return program.getSyntacticDiagnostics().map((d) => {
    const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
    return `${file}:${line + 1}:${character + 1} ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`;
  });
}

test('every types file a package names parses as TypeScript', () => {
  const files = typesFiles();
  assert.ok(files.includes('packages/text/index.d.ts'), files.join(', '));
  const missing = files.filter((file) => !fs.existsSync(path.join(root, file)));
  // A types file that is built (a dist/ one) is checked where the build left it.
  const here = files.filter((file) => !missing.includes(file));
  assert.ok(here.length >= 2, here.join(', '));
  const errors = here.flatMap((file) => parseErrors(file, fs.readFileSync(path.join(root, file), 'utf8')));
  assert.deepEqual(errors, [], 'Fix: a declaration is cut or merged into another; close the one before it (its `};`) and open the doc comment of the next one (`/**`)');
});

test('a declaration landed inside another is a parse error naming its line', () => {
  const broken = "export function a(): {\n  x: number;\n * a comment that lost its opening\n */\nexport function b(): number;\n";
  const errors = parseErrors('broken.d.ts', broken);
  assert.ok(errors.length > 0 && errors[0].startsWith('broken.d.ts:3:'), errors.join('\n'));
  assert.deepEqual(parseErrors('fine.d.ts', 'export function a(): { x: number };\n/** b */\nexport function b(): number;\n'), []);
});
