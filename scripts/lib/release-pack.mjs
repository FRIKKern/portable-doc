import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveOutputPath } from './output-path.mjs';

export function prepareReleaseOutput(output, root) {
  const outputDir = resolveOutputPath(output);
  assert.notEqual(outputDir, root, 'output directory must not be the repository root');
  if (fs.existsSync(outputDir)) assert.deepEqual(fs.readdirSync(outputDir), [], 'output directory must be empty');
  else fs.mkdirSync(outputDir, { recursive: true });
  return outputDir;
}

export function verifyPackIntegrity(tarball, packed) {
  const digest = createHash('sha512').update(fs.readFileSync(tarball)).digest('base64');
  assert.equal(`sha512-${digest}`, packed.integrity, 'tarball SHA-512 differs from npm pack integrity');
}

/** Compare what npm reported with the regular files it actually packed. */
export function verifyExtractedPack(unpack, packed) {
  assert.deepEqual(fs.readdirSync(unpack), ['package'], 'tarball must contain one package directory');
  const packageDir = path.join(unpack, 'package');
  assert(fs.lstatSync(packageDir).isDirectory(), 'tarball package entry must be a directory');
  const actual = fs.readdirSync(packageDir, { recursive: true, withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return [];
    const full = path.join(entry.parentPath, entry.name);
    const name = path.relative(packageDir, full).split(path.sep).join('/');
    assert(entry.isFile(), `tarball entry must be a regular file: ${name}`);
    return [{ path: name, size: fs.lstatSync(full).size }];
  });
  const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const expected = packed.files.map(({ path, size }) => ({ path, size })).sort(byPath);
  assert.deepEqual(actual.sort(byPath), expected, 'tarball files differ from npm pack');
  assert.equal(actual.length, packed.entryCount, 'tarball entry count differs from npm pack');
  assert.equal(actual.reduce((sum, { size }) => sum + size, 0), packed.unpackedSize, 'tarball unpacked size differs from npm pack');
  return actual.map(({ path }) => path);
}
