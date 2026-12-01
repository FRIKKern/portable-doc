import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { CODES, validate } from '@portable-doc/validate';
import { generateDocsSite } from './generate-docs-site.mjs';
import { mistakeExampleId, playgroundExamples } from './playground/examples.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mistakes-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const broken = fs.readdirSync(new URL('../fixtures/broken/', import.meta.url));

test('every Try it link on codes.html names an example the playground has, and that doc fails with its code', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const codes = fs.readFileSync(path.join(out, 'codes.html'), 'utf8');
  const examples = new Map(playgroundExamples().map((example) => [example.id, example]));
  const sections = [...codes.matchAll(/<section class="code" id="([a-z_]+)">([\s\S]*?)<\/section>/g)];
  assert.equal(sections.length, CODES.length);
  let linked = 0;
  for (const [, code, html] of sections) {
    const hasFixture = broken.some((name) => name.startsWith(`${code}-`) && name.endsWith('.json'));
    const link = /<a class="try-it" href="playground\.html#example=([^"]+)">Try it in the playground<\/a>/.exec(html);
    if (!hasFixture) {
      assert.equal(link, null, `${code}: no fixture, so no link`);
      continue;
    }
    assert.ok(link, `${code}: has a fixture but no Try it link`);
    const id = decodeURIComponent(link[1]);
    assert.equal(id, mistakeExampleId(code));
    const example = examples.get(id);
    assert.ok(example, `${code}: the playground has no example ${id}`);
    assert.equal(example.group, 'Mistakes');
    const result = validate(example.doc);
    assert.equal(result.ok, false, `${code}: the example doc passes`);
    assert.ok(result.errors.some((error) => error.code === code), `${code}: the example fails with ${result.errors.map((e) => e.code).join(', ')}`);
    linked++;
  }
  assert.ok(linked > 0, 'no code was linked');
  assert.equal([...examples.values()].filter((example) => example.group === 'Mistakes').length, linked, 'every Mistakes example is linked from codes.html');
});
