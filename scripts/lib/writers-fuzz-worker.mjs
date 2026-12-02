// SPDX-License-Identifier: Apache-2.0
// The writers' fuzz worker, run by writers-fuzz.mjs: each doc through every writer in the registry
// (writers.mjs), round-trip Markdown and its read back among them. It posts `{ start }` as each doc
// starts, then `{ done, types }`, or `{ fail }` with the first failing doc shrunk. A doc fails on a
// throw, on a writer using DOC_CPU_MS of CPU on it, or on a word the doc got from random-doc.mjs
// that a writer's output (and what it reads back as) lacks, unless the writer lists its path as
// lost, or the word test would count it as an editor loss (editor-losses.mjs).
import { parentPort, workerData } from 'node:worker_threads';
import { EDITOR_LOSSES, lossKind } from './editor-losses.mjs';
import { blockTypes, ourWords, randomDoc, wordsIn } from './random-doc.mjs';
import { shrink } from './writers-fuzz.mjs';
import { WRITERS } from './writers.mjs';

// CPU time, not the wall clock (scripts/lib/cpu-budget.mjs says why); one writer on one small doc.
export const DOC_CPU_MS = 2000;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
/** The HTML's text content, and its images' alt text, as the word test reads it. */
const htmlText = (html) =>
  html
    .replace(/<[^>]*\balt="([^"]*)"[^>]*>/g, ' $1 ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e]);

const strings = (x) => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);

/** The words a writer wrote: of its output, and of the blocks it reads back as. */
function written(writer, { output, readBack }) {
  const words = new Set(wordsIn(writer.writes === 'html' ? htmlText(output) : output));
  if (readBack) for (const s of strings(readBack)) for (const w of wordsIn(s)) words.add(w);
  return words;
}

/** How `blocks` fails, as { kind, writer, detail }, or null when every writer takes it. */
export function checkDoc(blocks, writers = WRITERS) {
  const words = ourWords(blocks);
  for (const writer of writers) {
    const started = process.cpuUsage();
    let result;
    try {
      result = writer.write(blocks);
    } catch (e) {
      return { kind: 'a throw', writer: writer.name, detail: String(e?.stack ?? e) };
    }
    const { user, system } = process.cpuUsage(started);
    const ms = Math.round((user + system) / 1000);
    if (ms >= DOC_CPU_MS) return { kind: 'a slow doc', writer: writer.name, detail: `${ms} ms of CPU, limit ${DOC_CPU_MS} ms` };
    const have = written(writer, result);
    const lost = result.lost ?? [];
    const missing = words.filter(([w, , path]) => !have.has(w) && !lost.some((l) => path === l || path.startsWith(`${l}/`)));
    const lostIn = (place) => missing.filter(([, , p]) => p.startsWith(place));
    const counted = EDITOR_LOSSES.filter(([name]) => name === writer.name).map(([, kind]) => kind);
    const dropped = missing.filter(([, key, path]) => !counted.includes(lossKind(writer.name, 'fuzz', key, path, blocks, lostIn)));
    if (dropped.length) return { kind: 'a lost word', writer: writer.name, detail: dropped.slice(0, 5).map(([w, , path]) => `${w.slice(0, 40)} at ${path}`).join(', ') };
  }
  return null;
}

async function run({ seeds, docs }) {
  const items = docs ? docs.map((doc, i) => ({ start: `doc ${i}`, make: () => doc })) : seeds.map((seed) => ({ start: `seed ${seed}`, seed, make: () => randomDoc(seed) }));
  const types = new Set();
  for (const { start, seed, make } of items) {
    parentPort.postMessage({ start, seed });
    let blocks;
    try {
      blocks = make();
    } catch (e) {
      return parentPort.postMessage({ fail: { start, seed, kind: 'a doc not made', writer: 'random-doc.mjs', detail: String(e?.stack ?? e), doc: [] } });
    }
    for (const t of blockTypes(blocks)) types.add(t);
    const found = checkDoc(blocks);
    if (!found) continue;
    const same = (doc) => {
      parentPort.postMessage({ start: `${start}, shrinking`, seed });
      const again = checkDoc(doc);
      return again !== null && again.kind === found.kind && again.writer === found.writer;
    };
    const doc = await shrink(blocks, same);
    return parentPort.postMessage({ fail: { start, seed, ...(checkDoc(doc) ?? found), doc } });
  }
  parentPort.postMessage({ done: items.length, types: [...types].sort() });
}

// Run only as the worker: the test imports checkDoc to try it on a broken writer.
if (parentPort && workerData) await run(workerData);
