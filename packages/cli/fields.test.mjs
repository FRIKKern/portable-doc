// SPDX-License-Identifier: Apache-2.0
// portable-doc fields lists a doc's field blocks, gives their JSON Schema and fills them from checked
// answers, writing nothing when one is refused. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const INTAKE = {
  title: 'Berth intake',
  blocks: [
    { type: 'heading', level: 1, text: 'Berth intake' },
    { type: 'field-string', id: 'owner', label: 'Owner', value: 'Ann Example', required: true },
    { type: 'field-number', label: 'Boats', min: 0, max: 9 },
    { type: 'field-boolean', id: 'insured', label: 'Insured', value: false },
    { type: 'field-select', id: 'status', label: 'Status', value: 'draft', options: [{ value: 'draft', label: 'Draft' }, { value: 'live', label: 'Live' }] },
    { type: 'section', blocks: [{ type: 'field-datetime', id: 'arrives', label: 'Arrives' }] },
  ],
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-fields-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const put = (name, value) => (fs.writeFileSync(path.join(tmp, name), JSON.stringify(value)), path.join(tmp, name));
const DOC = put('intake.json', INTAKE);
const BEFORE = fs.readFileSync(DOC, 'utf8');

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true, stdoutIsTTY: false };
  r.status = await main(['fields', ...args], io);
  return r;
}

test('fields lists each field with its id, type, label and value, nested ones too', async () => {
  const r = await cli([DOC, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map(({ id, type, value }) => [id, type, value]), [
    ['owner', 'field-string', 'Ann Example'],
    ['boats', 'field-number', null],
    ['insured', 'field-boolean', false],
    ['status', 'field-select', 'draft'],
    ['arrives', 'field-datetime', null],
  ]);
  const text = await cli([DOC]);
  assert.match(text.stdout, /^owner +field-string +Owner +Ann Example$/m);
  assert.match(text.stdout, /^boats +field-number +Boats +\(none\)$/m);
});

test('--schema types each field from its block, the select as an enum, and marks required ones', async () => {
  const r = await cli([DOC, '--schema']);
  assert.equal(r.status, 0, r.stderr);
  const schema = JSON.parse(r.stdout);
  assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.required, ['owner']);
  assert.deepEqual(schema.properties, {
    owner: { title: 'Owner', type: 'string' },
    boats: { title: 'Boats', type: 'number', minimum: 0, maximum: 9 },
    insured: { title: 'Insured', type: 'boolean' },
    status: { title: 'Status', enum: ['draft', 'live'] },
    arrives: { title: 'Arrives', type: 'string', format: 'date-time' },
  });
});

test('--set fills valid answers, prints the doc, and writes it with -o', async () => {
  const answers = put('good.json', { boats: 2, insured: true, status: 'live', arrives: '2026-12-10T09:30' });
  const out = path.join(tmp, 'filled.json');
  const r = await cli([DOC, '--set', answers, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /filled 4 fields/);
  const filled = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(filled.blocks[2].value, 2);
  assert.equal(filled.blocks[3].value, true);
  assert.equal(filled.blocks[4].value, 'live');
  assert.equal(filled.blocks[5].blocks[0].value, '2026-12-10T09:30');
  const printed = await cli([DOC, '--set', answers]);
  assert.deepEqual(JSON.parse(printed.stdout), filled);
  assert.equal(fs.readFileSync(DOC, 'utf8'), BEFORE, 'without --write the input is left as it is');
});

test('a string for the number field, an unknown key and an unlisted option each name the field and write nothing', async () => {
  for (const [answers, field, words] of [
    [{ boats: 'two' }, 'boats', /takes a number, not a string/],
    [{ berth: 'North pier' }, 'berth', /matches no field id/],
    [{ status: 'gone' }, 'status', /takes one of "draft", "live"/],
  ]) {
    const file = put('bad.json', answers);
    const r = await cli([DOC, '--set', file, '--write']);
    assert.equal(r.status, 1, `${field}: ${r.stderr}`);
    assert.match(r.stderr, new RegExp(`field "${field}" `));
    assert.match(r.stderr, words);
    assert.equal(r.stdout, '');
    assert.equal(fs.readFileSync(DOC, 'utf8'), BEFORE, `${field}: the doc is not written`);
  }
});

test('--set refuses answers that are not an object, and -o without --set', async () => {
  assert.equal((await cli([DOC, '--set', put('list.json', [1])])).status, 2);
  assert.equal((await cli([DOC, '-o', path.join(tmp, 'x.json')])).status, 2);
});
