import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { formatFiles } from '../../packages/cli/import-format-files.js';
import { WRITER_FOLDERS, writerFileUrls } from '../../packages/cli/writer-files.js';
import { TEXT_FORMATS } from '../../packages/cli/text-formats.js';
import { readBlockSchema } from '../../packages/validate/spec-schema.js';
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

// The text tabs' writers: the only writer files the bundle takes.
const TABS = new Set(TEXT_FORMATS.map((row) => row.name));

/**
 * The module the bundle takes for @portable-doc/text's writer files (#text-writer-files, which
 * text-formats.js reads for the playground's text tabs): each file in packages/text/writers/ whose format is
 * a tab (has a label) imported by name and handed to writerFiles as Node's loader hands them, made at build
 * time as the format files are; the writers that are no tab stay out of the bundle.
 */
export function writerFilesModule(files = writerFileUrls([WRITER_FOLDERS[0]]).filter((url) => TABS.has(path.basename(fileURLToPath(url), '.js')))) {
  const at = (file) => JSON.stringify(fileURLToPath(file));
  const named = (file) => JSON.stringify(path.relative(root, fileURLToPath(file)).split(path.sep).join('/'));
  const rows = new URL('../../packages/cli/writer-rows.js', import.meta.url);
  return [
    `import { writerFiles } from ${at(rows)};`,
    // `writer` alone: a file's `keeps` is the writers-keep tests' and stays out of the bundle.
    ...files.map((file, i) => `import { writer as w${i} } from ${at(file)};`),
    `export const WRITER_FILES = writerFiles([${files.map((file, i) => `[${named(file)}, { writer: w${i} }]`).join(', ')}]);`,
    '',
  ].join('\n');
}

/**
 * The module the bundle takes for validate's schema (#block-schema): the spec's block schema, core and
 * its packs merged (packages/validate/spec-schema.js), as a literal. A browser has no spec folder to read,
 * so it is read here, at build time, as the format files are.
 */
export function blockSchemaModule(schema = readBlockSchema()) {
  return `export default ${JSON.stringify(schema)};\n`;
}

/**
 * esbuild's buildSync for code that reaches import's table (packages/cli/import-formats.js, as the
 * playground's file-types.js does) or the text tabs (packages/cli/text-formats.js, as outputs.js does):
 * `options` with #import-format-files, #text-writer-files and validate's #block-schema taken by
 * formatFilesModule's, writerFilesModule's and blockSchemaModule's modules, written to a temporary folder
 * for the build and removed after it. A plain buildSync of such code fails on the Node loaders' node:
 * imports, naming them, and its validate checks against spec/blocks.schema.json alone.
 */
export function browserBuildSync(options) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-playground-formats-'));
  const formats = path.join(dir, 'format-files.js');
  const writers = path.join(dir, 'writer-files.js');
  const schema = path.join(dir, 'block-schema.js');
  fs.writeFileSync(formats, formatFilesModule());
  fs.writeFileSync(writers, writerFilesModule());
  fs.writeFileSync(schema, blockSchemaModule());
  try {
    return buildSync({ ...options, alias: { ...options.alias, '#import-format-files': formats, '#text-writer-files': writers, '#block-schema': schema } });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// One minified IIFE: React, react-dom/client, the react package from its TSX
// source, the validator and the error words. A classic script, so the page also
// works opened from disk (browsers refuse module scripts over file://). No
// source map and no paths in the output, so the same inputs give the same bytes.
const bundleOptions = (cap) => ({
  absWorkingDir: root,
  entryPoints: ['scripts/playground/main.jsx'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2022'],
  jsx: 'automatic',
  loader: { '.md': 'text' },
  define: { 'process.env.NODE_ENV': '"production"', 'globalThis.PLAYGROUND_DOC_CAP': String(cap) },
  minify: true,
  sourcemap: false,
  legalComments: 'eof',
  write: false,
  logLevel: 'silent',
});

/** `cap`: the doc cap baked in, DOC_CAP_BYTES unless a test asks for a smaller one. */
export function bundlePlayground({ cap = DOC_CAP_BYTES } = {}) {
  const result = browserBuildSync(bundleOptions(cap));
  if (result.outputFiles.length !== 1) throw new Error(`playground bundle: expected one output, got ${result.outputFiles.length}`);
  return Buffer.from(result.outputFiles[0].contents);
}

/** Every file esbuild reads for the bundle, as absolute paths; the three modules made for the build are among them, in its temporary folder. */
export function playgroundInputs() {
  const { metafile } = browserBuildSync({ ...bundleOptions(DOC_CAP_BYTES), metafile: true });
  return Object.keys(metafile.inputs).map((file) => path.resolve(root, file));
}
