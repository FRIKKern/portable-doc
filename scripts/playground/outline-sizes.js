// The Outline's sizes: each top-level heading's section words and reading minutes, counted as
// `portable-doc stats --sections` counts them (the same sectionStats() and stats(), from the CLI's
// browser-safe part), and, when the Settings carry a budget, how near each section and the doc come
// to it: near at 90 percent of sectionWords or sectionMinutes, over past it, as check flags it.
// A plain function: the tests run it without a browser.
import { stats } from '../../packages/cli/doc-stats.js';
import { levelOf } from '../../packages/cli/block-walk.js';
import { isTopHeading, sectionStats } from '../../packages/cli/section-stats.js';
import { blocksOf, prettyBytes } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/** A section at or past this percent of a limit is near it. */
export const NEAR_PERCENT = 90;

/** A section over OUTSIZED_WORDS words and more than OUTSIZED_TIMES its siblings' median words is outsized. */
export const OUTSIZED_TIMES = 3;
export const OUTSIZED_WORDS = 300;

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Sets each heading row's outsized: { times, line } when its section is far longer than its siblings
// (the other headings of its level under the same parent heading), else null. A lone heading has none.
function markOutsized(blocks, root, rows) {
  const groups = new Map();
  const parents = [];
  blocks.forEach((b, i) => {
    if (!isTopHeading(b)) return;
    const level = levelOf(b);
    while (parents.length && parents.at(-1).level >= level) parents.pop();
    const key = `${parents.at(-1)?.path ?? ''} ${level}`;
    const path = `${root}/${i}`;
    parents.push({ level, path });
    groups.set(key, [...(groups.get(key) ?? []), path]);
  });
  for (const paths of groups.values()) {
    for (const path of paths) {
      const row = rows.get(path);
      const others = paths.filter((p) => p !== path).map((p) => rows.get(p).words);
      const mid = others.length ? median(others) : 0;
      const big = others.length > 0 && row.words > OUTSIZED_WORDS && row.words > OUTSIZED_TIMES * mid;
      const times = mid > 0 ? Math.round((row.words * 10) / mid) / 10 : null;
      const n = others.length;
      const of = `the median of its ${n} sibling section${n === 1 ? '' : 's'} (${mid} words)`;
      row.outsized = big ? { times, line: times === null ? `${row.words} words, against ${of}` : `${times}x ${of}` } : null;
    }
  }
}

// One count against the most a limit allows: { percent, state, line }, null when the limit is unset.
function against(n, most, key, unit) {
  if (most === undefined) return null;
  const percent = Math.floor((n * 100) / most);
  const state = n > most ? 'over' : percent >= NEAR_PERCENT ? 'near' : null;
  return { percent, state, line: `${n} ${unit}, ${percent}% of ${key} (${most})${state === 'over' ? ', over' : ''}` };
}

// A size with its budget use: { words, minutes, state, title }, state 'over', 'near' or null.
function sized(words, minutes, budget, wordsKey, minutesKey) {
  const uses = [against(words, budget?.[wordsKey], wordsKey, 'words'), against(minutes, budget?.[minutesKey], minutesKey, 'min')].filter(Boolean);
  const state = uses.some((u) => u.state === 'over') ? 'over' : uses.some((u) => u.state === 'near') ? 'near' : null;
  return { words, minutes, state, title: uses.length ? uses.map((u) => u.line).join('; ') : `${words} words, ${minutes} min read` };
}

/**
 * The sizes the Outline shows for `doc` (a blocks array or { blocks }) under a config's budget
 * (null: none): { doc, intro, rows }. `doc` is the whole doc's size against docWords and docMinutes,
 * `intro` the blocks before the first heading against the section limits (null with none), and
 * `rows` a Map from each top-level heading's JSON pointer (as headingsOf writes it) to its section's
 * size: the headings of the shallowest level against sectionWords and sectionMinutes, deeper ones
 * counted to their next heading of the same or a higher level, with no colour. Each row's outsized
 * is { times, line } when its section is far longer than its siblings (markOutsized), else null. A doc whose blocks
 * pass the editor's cap is not counted: { tooBig: true }.
 */
export function outlineSizes(doc, config, cap = MAX_DOC_BYTES) {
  const blocks = blocksOf(doc);
  if (overCap(prettyBytes(blocks, cap), cap)) return { tooBig: true };
  const budget = config?.budget ?? null;
  const root = Array.isArray(doc) ? '' : '/blocks';
  const rows = new Map();
  let intro = null;
  for (const s of sectionStats(blocks)) {
    const size = sized(s.words, s.minutes, budget, 'sectionWords', 'sectionMinutes');
    if (s.heading === null) intro = size;
    else rows.set(root + s.path.slice('/blocks'.length), size);
  }
  // Deeper top-level headings: their own sections, uncoloured, as the budget counts only the shallowest.
  blocks.forEach((b, i) => {
    const path = `${root}/${i}`;
    if (!isTopHeading(b) || rows.has(path)) return;
    const level = levelOf(b);
    const end = blocks.findIndex((x, j) => j > i && isTopHeading(x) && levelOf(x) <= level);
    const s = stats(blocks.slice(i, end === -1 ? undefined : end));
    rows.set(path, sized(s.words, s.minutes, null));
  });
  markOutsized(blocks, root, rows);
  const whole = stats(blocks);
  return { doc: sized(whole.words, whole.minutes, budget, 'docWords', 'docMinutes'), intro, rows };
}

/** The Outline's summary line: the doc's words and minutes, and the intro's when it has one. */
export function summaryLine(sizes) {
  const intro = sizes.intro ? `; intro ${sizes.intro.words} words` : '';
  return `${sizes.doc.words} words, ${sizes.doc.minutes} min read${intro}`;
}
