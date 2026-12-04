// SPDX-License-Identifier: Apache-2.0
// What a writer declares for the writers-keep tests (`keeps` on its registry entry, in its writer file)
// is read by them: each topic names a test (writers-keep-<topic>.test.mjs, writers-escape or
// writers-parse), and each field is one that test takes from the writer files. A misspelt topic or field
// would excuse nothing and so would be lost; here it fails by name.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { WRITERS } from '../../scripts/lib/writers.mjs';

const here = new URL('./', import.meta.url);
const fileOf = (topic) => (topic === 'escape' || topic === 'parse' ? `writers-${topic}.test.mjs` : `writers-keep-${topic}.test.mjs`);

/** The fields the test of `topic` takes: declared(topic, field), excusedOf(topic) for excused (or the rows field it names), readOf(topic) for unread. */
function fieldsRead(topic) {
  const source = fs.readFileSync(new URL(fileOf(topic), here), 'utf8');
  const t = topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const fields = new Set([...source.matchAll(new RegExp(`declared\\('${t}', '([^']+)'\\)`, 'g'))].map((m) => m[1]));
  for (const m of source.matchAll(new RegExp(`excusedOf\\('${t}'(?:, [^,)]*, '([^']+)')?\\)`, 'g'))) fields.add(m[1] ?? 'excused');
  if (new RegExp(`readOf\\('${t}'\\)`).test(source)) fields.add('unread');
  return fields;
}

test("each writer's keeps names a writers test and a field it reads", () => {
  const wrong = [];
  let declared = 0;
  for (const w of WRITERS) {
    for (const [topic, fields] of Object.entries(w.keeps ?? {})) {
      if (!fs.existsSync(new URL(fileOf(topic), here))) {
        wrong.push(`${w.name}: keeps['${topic}'] names no test (${fileOf(topic)})`);
        continue;
      }
      const read = fieldsRead(topic);
      for (const field of Object.keys(fields)) {
        declared += 1;
        if (!read.has(field)) wrong.push(`${w.name}: keeps['${topic}'].${field} is not read by ${fileOf(topic)}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
  assert.ok(declared > 300, `${declared} declarations`);
});

test('an unread or excused reason says why in words', () => {
  for (const w of WRITERS) {
    for (const [topic, k] of Object.entries(w.keeps ?? {})) {
      if (k.unread !== undefined) assert.ok(typeof k.unread === 'string' && k.unread.trim().split(/\s+/).length >= 3, `${w.name} ${topic}: unread`);
      for (const row of [...(Array.isArray(k.excused) ? k.excused : []), ...(Array.isArray(k.listed) ? k.listed : [])]) assert.ok(row.some((x) => typeof x === 'string' && x.trim().split(/\s+/).length >= 3), `${w.name} ${topic}: an excused row with no why`);
    }
  }
});
