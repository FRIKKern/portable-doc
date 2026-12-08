import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { write } from './synthetic.mjs';

// The build and npm's report are fixed in the fixture. The release script reads a real archive.
export function releaseFixture(t, name, manifest, files, missing) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'release test-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const script = `pack-${name}-release.mjs`;
  fs.mkdirSync(path.join(tmp, 'scripts'));
  fs.copyFileSync(new URL(`../${script}`, import.meta.url), path.join(tmp, 'scripts', script));
  fs.cpSync(import.meta.dirname, path.join(tmp, 'scripts', 'lib'), { recursive: true });

  const pkg = path.join(tmp, 'packages', name);
  const asset = 'synthetic\n';
  const source = { asset: { sha256: createHash('sha256').update(asset).digest('hex') } };
  write(path.join(pkg, 'package.json'), JSON.stringify(manifest));
  write(path.join(pkg, 'SOURCE.json'), JSON.stringify(source));
  write(path.join(pkg, 'dist', 'bp-paper-code.js'), asset);
  write(path.join(pkg, 'paper-surface.css'), asset);
  const content = (file) => file === 'package.json' ? JSON.stringify(manifest) : file === 'SOURCE.json' ? JSON.stringify(source) : asset;
  for (const file of files) if (file !== missing) write(path.join(tmp, 'package', file), content(file));
  const filename = `portable-doc-${name}-${manifest.version}.tgz`;
  const archive = path.join(tmp, filename);
  execFileSync('tar', ['-czf', archive, '-C', tmp, 'package']);
  const entries = files.map((path) => ({ path, size: Buffer.byteLength(content(path)) }));
  const packed = { filename, files: entries, entryCount: entries.length, unpackedSize: entries.reduce((n, file) => n + file.size, 0) };
  const npm = path.join(tmp, 'bin', 'npm');
  write(npm, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
if (process.argv[2] === 'pack') {
  const dest = process.argv[process.argv.indexOf('--pack-destination') + 1];
  fs.copyFileSync(${JSON.stringify(archive)}, path.join(dest, ${JSON.stringify(filename)}));
  console.log(${JSON.stringify(JSON.stringify([packed]))});
}
`);
  fs.chmodSync(npm, 0o755);
  execFileSync('git', ['init', '-q', tmp]);
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'synthetic'], { cwd: tmp });
  return {
    tmp,
    run: (out) => spawnSync(process.execPath, [path.join(tmp, 'scripts', script), out], {
      cwd: tmp, encoding: 'utf8', env: { ...process.env, GITHUB_SHA: '', PATH: `${path.dirname(npm)}${path.delimiter}${process.env.PATH}` },
    }),
  };
}
