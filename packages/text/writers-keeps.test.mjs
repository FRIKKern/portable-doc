// SPDX-License-Identifier: Apache-2.0
// What a writer declares for the writers-keep tests (`keeps` in its file's keeps, in its writer file)
// is read by them: each topic names a test (writers-keep-<topic>.test.mjs, writers-escape, writers-parse
// or writers-block-coverage), and each field is one that test takes from the writer files. A misspelt
// topic or field would excuse nothing and so would be lost; here it fails by name.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { WRITERS } from '../../scripts/lib/writers.mjs';

const here = new URL('./', import.meta.url);
const fileOf = (topic) => (['escape', 'parse', 'block-coverage'].includes(topic) ? `writers-${topic}.test.mjs` : `writers-keep-${topic}.test.mjs`);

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
  assert.ok(declared > 0, 'no declaration was read');
});

// The fields that are losses, each a reason or rows of reasons: every one of them says why in words.
const REASONS = ['unread', 'excused', 'listed', 'noAnchors', 'noPlace', 'firstWords', 'dayOnly', 'wordsThenAddress'];
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' && !(x instanceof RegExp) ? Object.values(x).flatMap(strings) : []);
const said = (s) => s.trim().split(/\s+/).length >= 3;

test('every reason a writer gives for a loss says why in words', () => {
  let reasons = 0;
  for (const w of WRITERS) {
    for (const [topic, k] of Object.entries(w.keeps ?? {})) {
      for (const field of REASONS.filter((f) => k[f] !== undefined)) {
        // A rows field: each row; a map of fields: each of its values; a reason: itself.
        const parts = Array.isArray(k[field]) && field !== 'wordsThenAddress' ? k[field] : typeof k[field] === 'object' && !Array.isArray(k[field]) && k[field] !== null ? Object.values(k[field]) : [k[field]];
        for (const part of parts) {
          reasons += 1;
          // A row's why is its last string, after its kind (which may itself run to three words) and before its
          // `only`; a wordsThenAddress row is [why, read], its read a function or the name of one.
          const why = !Array.isArray(part) ? undefined : field === 'wordsThenAddress' ? part[0] : part.filter((x) => typeof x === 'string').at(-1);
          assert.ok(Array.isArray(part) ? typeof why === 'string' && said(why) : strings(part).some(said), `${w.name} ${topic}.${field}: ${JSON.stringify(part)} says no why`);
        }
      }
    }
  }
  assert.ok(reasons > 0, 'no reason was read');
});
