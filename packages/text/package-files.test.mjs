import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { assertPack } from '../../scripts/lib/npm-pack.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));

// The package is private, but its pack is checked as the published ones are (scripts/pack-files.test.mjs).
// Its import formats (formats/<id>.js, typed by formats.d.ts) and writers (writers/<name>.js, typed by
// writers.d.ts) go with it: @portable-doc/text/formats/<id> and @portable-doc/text/writers/<name>.
test('the package holds its runtime code, its import formats and writers, its types and its README, and no script', () => {
  const runtime = fs.readdirSync(here).filter((f) => f.endsWith('.js'));
  const folder = (name) => fs.readdirSync(new URL(`./${name}/`, import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `${name}/${f}`);
  assertPack(here, ['README.md', 'formats.d.ts', 'index.d.ts', 'package.json', 'writers.d.ts', ...runtime, ...folder('formats'), ...folder('writers')]);
});
