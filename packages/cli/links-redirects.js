// SPDX-License-Identifier: Apache-2.0
// `links --check --external --fix-redirects`: a web link whose site answers with a permanent redirect (301, 308)
// is rewritten to the address the redirects end at, when that answers 200, as relink writes it. Each hop is
// asked only when it is public (links-external.js), so a redirect to a private or loopback address is refused
// and named. A temporary redirect (302, 303, 307) is listed and left. CLI only: nothing else here fetches.

import { validate } from '@portable-doc/validate';
import { relinkFile } from './commands/relink.js';
import { addresses } from './link-list.js';
import { REDIRECTS, asked, follow, isWeb } from './links-external.js';
import { fixedLine } from './links-fix.js';
import { isRenderable, load } from './shared.js';
import { shown } from './words.js';

const PERMANENT = new Set([301, 308]);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/**
 * What to do with an address `follow` answered: null when it did not redirect (links --check --external
 * names those); else { kind, to, status }: 'fix' (only permanent redirects, ending at a 200), 'temporary' (a
 * redirect on the way is not permanent), 'refused' (one leads to an address that is not public), 'redirects'
 * (more than REDIRECTS) or 'left' (permanent, but the end does not answer 200).
 */
export function redirectVerdict({ status, url, chain }) {
  if (!chain.length) return null;
  const kind = status === 'refused' || status === 'redirects' ? status : !chain.every((s) => PERMANENT.has(s)) ? 'temporary' : status === 200 ? 'fix' : 'left';
  return { kind, to: url, status: kind === 'temporary' ? chain.find((s) => !PERMANENT.has(s)) : status };
}

// The new address for a link: the end of its redirects, its own #fragment kept when the end has none.
const withFragment = (href, to) => (to.includes('#') || !href.includes('#') ? to : to + href.slice(href.indexOf('#')));

const LEFT = {
  temporary: (r) => `temporary ${shown(r.from)} -> ${shown(r.to)} at ${shown(r.path)} (${r.status}), left as it is`,
  refused: (r) => `refused ${shown(r.from)} at ${shown(r.path)}: it redirects to ${shown(r.to)}, which is not a public address`,
  redirects: (r) => `stopped ${shown(r.from)} at ${shown(r.path)}: more than ${REDIRECTS} redirects, left as it is`,
  left: (r) => `moved ${shown(r.from)} -> ${shown(r.to)} at ${shown(r.path)}, which answers ${r.status}; left as it is`,
};

/**
 * `links --check --external --fix-redirects [--dry-run]` over `inputs` (files, folders already walked): each
 * distinct web address asked once, 8 at a time. Prints one line per fix and per redirect left, then a summary.
 * Only a .json doc is written, and not when it would no longer validate. Exit 2 when a file cannot be read or
 * written, 1 with --dry-run when there is a link to fix, else 0. `io.fetch` and `io.addressRefusal` are for tests.
 */
export async function redirectRun(inputs, io, { dryRun = false, timeout } = {}) {
  const options = { ...(io.fetch ? { fetch: io.fetch } : {}), ...(io.addressRefusal ? { refusal: io.addressRefusal } : {}), ...(timeout ? { timeout } : {}) };
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await load(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ file, input, places: addresses(blocksOf(input.doc)).filter((a) => isWeb(a.href)) });
  }
  const queue = [...new Set(docs.flatMap((d) => d.places.map((a) => asked(a.href))))];
  const answers = new Map();
  const worker = async () => {
    while (queue.length) {
      const href = queue.shift();
      answers.set(href, redirectVerdict(await follow(href, options)));
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, queue.length) }, worker));
  let [fixed, left] = [0, 0];
  for (const { file, input, places } of docs) {
    const rows = places.flatMap((a) => {
      const v = answers.get(asked(a.href));
      return v ? [{ ...v, place: a, file: input.name, path: a.path, from: a.href, to: v.kind === 'fix' ? withFragment(a.href, v.to) : v.to }] : [];
    });
    for (const r of rows.filter((r) => r.kind !== 'fix')) io.stdout(`${r.file}: ${LEFT[r.kind](r)}\n`);
    left += rows.filter((r) => r.kind !== 'fix').length;
    const fixes = rows.filter((r) => r.kind === 'fix');
    if (!fixes.length) continue;
    const leave = (why) => {
      io.stderr(`${input.name}: ${shown(`links not fixed, left as they are, as ${why}`)}\n`);
      left += fixes.length;
    };
    if (!/\.json$/i.test(file) || !isRenderable(input.doc)) {
      leave('only a .json doc is rewritten');
      continue;
    }
    if (!dryRun) {
      const valid = validate(input.doc).ok;
      const why = relinkFile(file, input.doc, fixes.map((r) => ({ sets: r.place.sets, to: r.to })), (doc) => (valid && !validate(doc).ok ? 'the doc would no longer validate' : undefined));
      if (why) {
        io.stderr(`${input.name}: ${why.shown}\n`);
        if (why.message.startsWith('cannot write')) failed = true;
        left += fixes.length;
        continue;
      }
    }
    for (const r of fixes) io.stdout(fixedLine(r, dryRun));
    fixed += fixes.length;
  }
  io.stdout(`${fixed} ${dryRun ? 'to fix, no file written' : 'fixed'}, ${left} left (${answers.size} web address${answers.size === 1 ? '' : 'es'} asked)\n`);
  return failed ? 2 : dryRun && fixed ? 1 : 0;
}
