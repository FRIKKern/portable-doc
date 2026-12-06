// SPDX-License-Identifier: Apache-2.0
// Preloaded (--import, set by docs-clock.mjs exampleEnv) into the docs site's example runs: `new Date()`,
// `Date()` and `Date.now()` give SOURCE_DATE_EPOCH, so a command that prints today shows the build's day.
// A Date made from a value is untouched; the clock stands still, which no example waits on.
const seconds = Number(process.env.SOURCE_DATE_EPOCH);
if (Number.isSafeInteger(seconds) && seconds >= 0) {
  const RealDate = globalThis.Date;
  const at = seconds * 1000;
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length === 0 ? [at] : args, newTarget),
    apply: () => new RealDate(at).toString(),
    get: (target, key, receiver) => (key === 'now' ? () => at : Reflect.get(target, key, receiver)),
  });
}
