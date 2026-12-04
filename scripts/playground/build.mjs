import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { formatFiles } from '../../packages/cli/import-format-files.js';
import { DOC_CAP_BYTES } from './share.js';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

/**
 * The module the bundle takes for import's format files (#import-format-files): each file in the two
 * format folders imported by name, in the order Node finds them, handed to formatRows as Node's loader
 * hands them. A browser has no folder to read, so the list is made here, at build time, and never kept.
 */
export function formatFilesModule(files = formatFiles()) {
  const at = (file) => JSON.stringify(fileURLToPath(file));
  const named = (file) => JSON.stringify(path.relative(root, fileURLToPath(file)).split(path.sep).join('/'));
  const rows = new URL('../../packages/cli/import-format-rows.js', import.meta.url);
  return [
    `import { formatRows } from ${at(rows)};`,
    ...files.map((file, i) => `import * as f${i} from ${at(file)};`),
    `export const FORMAT_ROWS = formatRows([${files.map((file, i) => `[${named(file)}, f${i}]`).join(', ')}]);`,
    '',
  ].join('\n');
}

// One minified IIFE: React, react-dom/client, the react package from its TSX
// source, the validator and the error words. A classic script, so the page also
// works opened from disk (browsers refuse module scripts over file://). No
// source map and no paths in the output, so the same inputs give the same bytes.
/** `cap`: the doc cap baked in, DOC_CAP_BYTES unless a test asks for a smaller one. */
export function bundlePlayground({ cap = DOC_CAP_BYTES } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-playground-formats-'));
  const formats = path.join(dir, 'format-files.js');
  fs.writeFileSync(formats, formatFilesModule());
  try {
    return bundle(cap, formats);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function bundle(cap, formats) {
  const result = buildSync({
    absWorkingDir: root,
    entryPoints: ['scripts/playground/main.jsx'],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    jsx: 'automatic',
    loader: { '.md': 'text' },
    alias: { '#import-format-files': formats },
    define: { 'process.env.NODE_ENV': '"production"', 'globalThis.PLAYGROUND_DOC_CAP': String(cap) },
    minify: true,
    sourcemap: false,
    legalComments: 'eof',
    write: false,
    logLevel: 'silent',
  });
  if (result.outputFiles.length !== 1) throw new Error(`playground bundle: expected one output, got ${result.outputFiles.length}`);
  return Buffer.from(result.outputFiles[0].contents);
}
