// THROWAWAY (measurement only, never merged): the noise floor of growth-ratio methods on one runner.
// Each method reads the CPU ratio of a 4x larger input; every method runs on the same shape in the
// same job, in rotated order per repetition, so they see the same runner.
import v8 from 'node:v8';
import { runInNewContext } from 'node:vm';
import { threadMicros } from '../../../scripts/lib/thread-cpu.mjs';

let gc = () => {};
try {
  v8.setFlagsFromString('--expose-gc');
  gc = runInNewContext('gc');
} catch {}
export const gcWorks = () => typeof gc === 'function' && gc.name === 'gc';

const sorted = (xs) => [...xs].sort((a, b) => a - b);
export const median = (xs) => {
  const a = sorted(xs);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
const fastest = (xs) => Math.min(...xs);

function window(measure, small, k, settle) {
  if (settle) gc();
  let total = 0;
  for (let j = 0; j < k; j++) total += measure(small);
  return total / k;
}
function one(measure, n, settle) {
  if (settle) gc();
  return measure(n);
}

export const methods = [
  ['median5', (m, s, l) => {
    const S = [], L = [];
    for (let i = 0; i < 5; i++) { S.push(m(s)); L.push(m(l)); }
    return median(L) / median(S);
  }],
  ['fastest7', (m, s, l) => {
    const S = [], L = [];
    for (let i = 0; i < 7; i++) { S.push(m(s)); L.push(m(l)); }
    return fastest(L) / fastest(S);
  }],
  ['paired7', (m, s, l) => {
    const r = [];
    for (let i = 0; i < 7; i++) {
      let a, b;
      if (i % 2 === 0) { a = m(s); b = m(l); } else { b = m(l); a = m(s); }
      r.push(b / a);
    }
    return median(r);
  }],
  ['even5', (m, s, l) => {
    const k = l / s;
    const r = [];
    for (let i = 0; i < 5; i++) {
      let a, b;
      if (i % 2 === 0) { a = window(m, s, k, false); b = m(l); } else { b = m(l); a = window(m, s, k, false); }
      r.push(b / a);
    }
    return median(r);
  }],
  ['even5gc', (m, s, l) => {
    const k = l / s;
    const r = [];
    for (let i = 0; i < 5; i++) {
      let a, b;
      if (i % 2 === 0) { a = window(m, s, k, true); b = one(m, l, true); } else { b = one(m, l, true); a = window(m, s, k, true); }
      r.push(b / a);
    }
    return median(r);
  }],
];

const pct = (a, p) => a[Math.max(0, Math.ceil(p * a.length) - 1)];

/** Runs every method `reps` times on `measure` (small -> large), rotated, and prints one row per method. */
export function noise(t, label, measure, small, large, reps) {
  measure(small);
  measure(small);
  const out = new Map(methods.map(([name]) => [name, { ratios: [], cpu: [] }]));
  for (let rep = 0; rep < reps; rep++) {
    for (let j = 0; j < methods.length; j++) {
      const [name, method] = methods[(rep + j) % methods.length];
      let ratio;
      const cpu = threadMicros(() => { ratio = method(measure, small, large); });
      out.get(name).ratios.push(ratio);
      out.get(name).cpu.push(cpu);
    }
  }
  for (const [name, { ratios, cpu }] of out) {
    const a = sorted(ratios);
    const f = (x) => x.toFixed(2);
    t.diagnostic(
      `NOISE|${label}|${name}|n=${a.length}|min=${f(a[0])}|med=${f(median(a))}|p90=${f(pct(a, 0.9))}|max=${f(a[a.length - 1])}` +
        `|cpu_s=${(median(cpu) / 1e6).toFixed(2)}|${ratios.map(f).join(',')}`,
    );
  }
}

let sink = 0;
export const spin = (iters) => {
  let x = sink | 0;
  for (let i = 0; i < iters; i++) x = (Math.imul(x, 1103515245) + 12345) | 0;
  sink = x;
};
export const build = (count) => {
  const a = [];
  for (let i = 0; i < count; i++) a.push({ i, s: `x${i}` });
  sink += a.length;
};
export const copies = (n, q) => {
  const arr = new Array(n * q).fill(1);
  for (let i = 0; i < n; i++) sink += arr.slice(0, i * q).length;
};
export const sinkValue = () => sink;
