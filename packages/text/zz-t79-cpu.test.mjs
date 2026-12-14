// THROWAWAY (measurement only, never merged): T79's input (nested empty links with rejected raw labels, x16000)
// on this branch's importer (f94d0966) and on 0c7385c7's (copied to .t79-old/text), interleaved in one process.
// Each run is read in underBudget's units: thread CPU ms over the runner slowdown (cpu-budget.mjs), with
// REFERENCE measured right before each pair.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { MAX_SLOWDOWN, REFERENCE_MS, referenceMs } from '../../scripts/lib/cpu-budget.mjs';
import { threadCpu, threadMicrosSince } from '../../scripts/lib/thread-cpu.mjs';
import { fromMarkdown as fromNew } from './index.js';
import { fromMarkdown as fromOld } from '../../.t79-old/text/index.js';

const piece = '[[>[<style>]</style>](x)]() ';
const t = (value) => ({ type: 'text', value });
const expected = (n) => [t('[[>[](x)]() '.repeat(n).trimEnd())];
const content = (fromMarkdown, md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true });
  const [block] = blocks;
  assert.equal(block.type, 'paragraph');
  return block.content;
};
const SOURCE = piece.repeat(16000);
const EXPECTED = expected(16000);
const run = (fromMarkdown) => {
  const started = threadCpu();
  const result = content(fromMarkdown, SOURCE);
  const used = threadMicrosSince(started) / 1000;
  assert.deepEqual(result, EXPECTED);
  return used;
};
const sides = { new: fromNew, old: fromOld };
const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const f = (x) => x.toFixed(1);

for (const round of [1, 2]) {
  test(`T79CPU round ${round}`, (t) => {
    t.diagnostic(`T79CPU node ${process.version} threadCpuUsage ${Boolean(process.threadCpuUsage)} REFERENCE_MS ${REFERENCE_MS}`);
    // Warm both as T79 is warm: its growth check runs 4000 and 16000 before the budget run.
    for (const side of ['new', 'old']) {
      for (const n of [1000, 4000, 4000]) assert.deepEqual(content(sides[side], piece.repeat(n)), expected(n));
      run(sides[side]);
    }
    const rows = { new: [], old: [] };
    for (let pair = 0; pair < 7; pair++) {
      const ref = referenceMs();
      const slowdown = Math.min(MAX_SLOWDOWN, Math.max(1, ref / REFERENCE_MS));
      const order = pair % 2 === 0 ? ['new', 'old'] : ['old', 'new'];
      const used = {};
      for (const side of order) used[side] = run(sides[side]);
      for (const side of order) rows[side].push({ raw: used[side], ref, slowdown, units: used[side] / slowdown });
      t.diagnostic(
        `T79CPU r${round} pair ${pair + 1} order ${order.join('>')} ref ${f(ref)} ms slowdown ${slowdown.toFixed(2)} ` +
          `new raw ${f(used.new)} units ${f(used.new / slowdown)} | old raw ${f(used.old)} units ${f(used.old / slowdown)} | new/old ${(used.new / used.old).toFixed(3)}`,
      );
    }
    for (const side of ['new', 'old']) {
      const units = rows[side].map((r) => r.units);
      const raw = rows[side].map((r) => r.raw);
      t.diagnostic(
        `T79CPU r${round} SUMMARY ${side} units: fastest ${f(Math.min(...units))} median ${f(median(units))} max ${f(Math.max(...units))} ` +
          `| raw: fastest ${f(Math.min(...raw))} median ${f(median(raw))} max ${f(Math.max(...raw))} | all units ${units.map(f).join(',')}`,
      );
    }
    const ratios = rows.new.map((r, i) => r.raw / rows.old[i].raw);
    t.diagnostic(`T79CPU r${round} SUMMARY pair ratio new/old median ${median(ratios).toFixed(3)} all ${ratios.map((x) => x.toFixed(3)).join(',')}`);
  });
}
