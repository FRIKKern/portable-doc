// SPDX-License-Identifier: Apache-2.0
// The writers' fuzz test's runner (packages/text/writers-fuzz.test.mjs). The docs are written in a
// worker (writers-fuzz-worker.mjs), which says which doc it starts; a doc with no end by the hang
// deadline is stopped there, which a writer stuck in a loop in this thread could not be. shrink
// cuts a failing doc down: it takes blocks out while the doc still validates and still fails.
import { Worker } from 'node:worker_threads';
import { blockSchema, validate } from '@portable-doc/validate';
import { HANG_MS } from './hang.mjs';

const BLOCK_TYPES = new Set(blockSchema.properties.type.enum);
const isBlock = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && BLOCK_TYPES.has(v.type);

/**
 * Run the worker on `{ seeds }` (a random doc each) or `{ docs }` (blocks lists). Resolves with
 * the worker's last word, `{ done, types }` or `{ fail }`, or with `{ hang: { start, seed } }`
 * for the doc that had not ended `hangMs` after it started.
 */
export function runInWorker(work, hangMs = HANG_MS) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./writers-fuzz-worker.mjs', import.meta.url), { workerData: work });
    let at = null;
    let timer = null;
    let settled = false;
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      fn(value);
    };
    worker.on('message', (m) => {
      if (m.start === undefined) return settle(resolve, m);
      at = m;
      clearTimeout(timer);
      // hang deadline: a doc that has not ended by now never will.
      timer = setTimeout(() => settle(resolve, { hang: at }), hangMs);
    });
    worker.on('error', (e) => settle(reject, e));
    worker.on('exit', (code) => settle(reject, new Error(`the fuzz worker stopped (exit ${code}) at ${at?.start ?? 'its start'}`)));
  });
}

/** The path of each block in `x`, each before the blocks inside it. */
function blockPaths(x, path = [], out = []) {
  if (Array.isArray(x)) {
    x.forEach((y, i) => {
      if (isBlock(y)) out.push([...path, i]);
      blockPaths(y, [...path, i], out);
    });
  }
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) blockPaths(v, [...path, k], out);
  return out;
}

function without(blocks, path) {
  const out = structuredClone(blocks);
  path.slice(0, -1).reduce((x, k) => x[k], out).splice(path.at(-1), 1);
  return out;
}

/**
 * The smallest doc found by taking blocks out of `blocks` (each with what it holds) while the doc
 * validates and `fails(doc)` (sync or async) still says it fails. Stops after `tries` tries.
 */
export async function shrink(blocks, fails, tries = Infinity) {
  let small = blocks;
  let left = tries;
  for (let cut = true; cut; ) {
    cut = false;
    for (const path of blockPaths(small)) {
      if (left-- <= 0) return small;
      const next = without(small, path);
      if (validate({ blocks: next }).ok && (await fails(next))) {
        small = next;
        cut = true;
        break;
      }
    }
  }
  return small;
}
