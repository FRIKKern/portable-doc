// The playground's Start here group also offers the docs `portable-doc new --template` writes,
// each opened by a short #example=template-<name> link, after the starters.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { TEMPLATES } from '../packages/cli/templates.js';
import { playgroundExamples } from './playground/examples.mjs';
import { opening } from './playground/ways-in.js';

const examples = playgroundExamples();
const empty = { getItem: () => null, setItem() {} };
const labels = { guide: 'Guide', changelog: 'Changelog', meeting: 'Meeting notes' };

test('Start here holds the starters, then one example per template, each as new --template writes it', () => {
  assert.deepEqual(Object.keys(TEMPLATES), ['guide', 'changelog', 'meeting']);
  const start = examples.filter((example) => example.group === 'Start here');
  assert.deepEqual(start.map((example) => example.id), ['starter', 'onboarding', 'ten-lines', 'three-mistakes', 'template-guide', 'template-changelog', 'template-meeting']);
  assert.deepEqual(examples.slice(0, start.length), start, 'Start here comes first');
  for (const [name, label] of Object.entries(labels)) {
    const example = examples.find((one) => one.id === `template-${name}`);
    assert.equal(example.label, label);
    assert.deepEqual(example.doc, TEMPLATES[name].make(label), name);
    assert.deepEqual(validate(example.doc), { ok: true }, name);
  }
  assert.equal(new Set(examples.map((example) => example.id)).size, examples.length, 'example ids repeat');
});

test('#example=template-guide opens the guide', async () => {
  const opened = await opening(examples, '#example=template-guide', empty);
  assert.equal(opened.exampleId, 'template-guide');
  assert.equal(opened.broken, undefined);
  assert.deepEqual(JSON.parse(opened.text), TEMPLATES.guide.make('Guide'));
});
