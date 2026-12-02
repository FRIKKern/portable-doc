// Seeded random inputs for the import fuzz tests (import-fuzz.test.mjs here and in packages/cli),
// and the loop that feeds them. Markdown comes from a grammar of what readMarkdown handles, HTML
// from tags nested well and badly; each piece is sometimes broken (cut short, its closer left off)
// or random characters. A failing input is shrunk, by lines then characters, to what still fails.
import { validate } from '@portable-doc/validate';
import { FENCE_TYPES } from './index.js';
import { seeded } from './import-work-cases.mjs';

// FUZZ_SEED picks the first seed, FUZZ_COUNT how many: FUZZ_COUNT=5000 runs longer by hand.
export const FUZZ = { seed: process.env.FUZZ_SEED ? Number(process.env.FUZZ_SEED) : 1, count: Number(process.env.FUZZ_COUNT) || 300 };
// CPU milliseconds one import may take; the inputs are small, so even a slow runner is far under it.
export const CPU_MS = 1000;

export const pick = (rnd, list) => list[rnd(list.length)];
const many = (rnd, n, make, sep = '') => Array.from({ length: rnd(n + 1) }, () => make(rnd)).join(sep);

/** Random characters: printable, control, lone surrogates, a BOM, line ends. */
export const noise = (rnd) =>
  many(rnd, 24, () => String.fromCharCode(pick(rnd, [() => 32 + rnd(95), () => rnd(32), () => 0xd800 + rnd(0x800), () => 0xfeff, () => 0x80 + rnd(0x700)])()));
const WORDS = ['word', 'é', '😀', '**b**', '_i_', '`c`', '~~s~~', '***', '[l](/u)', '[l](<a b>)', '![a](/i.png)', '[[Note]]', '[[Note#h|alias]]', '![[Pic.png|20]]',
  '$x^2$', '$$', '[^1]', '[^n]', '<b>', '</i>', '<br>', '&amp;', '&#0;', '&#xD800;', '\\|', '|', '\\', '#tag', '{#id}', '^blk', '<https://x.y>', 'a\u0000b', '[!note]', '{{< x >}}', '[ ]', 'x:'];
const words = (rnd) => many(rnd, 5, () => pick(rnd, WORDS), ' ') || 'w';
/** A random JSON value as text, sometimes shaped as a block. */
const json = (rnd, size = 3) => {
  if (size <= 0 || rnd(3) === 0) return pick(rnd, ['0', '-1.5e3', 'true', 'null', '"s"', '"\\u0000"', JSON.stringify(words(rnd))]);
  if (rnd(3) === 0) return `{"type":${JSON.stringify(pick(rnd, ['paragraph', 'heading', 'callout', 'table', 'code', 'nope', '']))},"content":${json(rnd, size - 1)},"level":${pick(rnd, ['1', '9', '"2"'])}}`;
  return rnd(2) ? `[${many(rnd, 3, (r) => json(r, size - 1), ',')}]` : `{${many(rnd, 3, (r) => `${JSON.stringify(words(r))}:${json(r, size - 1)}`, ',')}}`;
};

const fence = (rnd) => {
  const mark = pick(rnd, ['`', '~']).repeat(3 + rnd(3));
  const info = pick(rnd, ['', 'js', 'portabledoc', 'mermaid', 'math', 'csv', '`x`', '{.py}', pick(rnd, FENCE_TYPES)]);
  const body = info === 'portabledoc' || rnd(4) === 0 ? json(rnd) : many(rnd, 3, words, '\n');
  return `${mark}${info}\n${body}${rnd(5) === 0 ? '' : `\n${rnd(6) === 0 ? mark.slice(1) : mark}`}`;
};
const table = (rnd) => {
  const cols = 1 + rnd(4);
  const row = (r) => `|${Array.from({ length: cols + r(3) - 1 }, () => ` ${pick(r, [words(r), 'a\\|b', '', '`|`'])} `).join('|')}|`;
  return [row(rnd), `|${Array.from({ length: cols }, () => pick(rnd, ['-', ':-', '-:', ':-:', '--x'])).join('|')}|`, many(rnd, 3, row, '\n')].join('\n');
};

// Each a block of Markdown, some broken: an unclosed fence, <details> or $$, a table with stray cells.
const BLOCKS = [
  (rnd) => `${'#'.repeat(1 + rnd(7))} ${words(rnd)}${pick(rnd, ['', ' {#h1}', ' {: #h .c}', ' #'])}`,
  (rnd) => `${words(rnd)}\n${pick(rnd, ['===', '---', words(rnd)])}`,
  fence,
  table,
  (rnd) => `> [!${pick(rnd, ['note', 'TIP', 'warning', 'x', ''])}]${pick(rnd, ['', '+', '-'])} ${words(rnd)}\n> ${words(rnd)}`,
  (rnd) => `<details${pick(rnd, ['', ' open'])}><summary>${words(rnd)}</summary>\n\n${words(rnd)}\n${rnd(4) ? '\n</details>' : ''}`,
  (rnd) => pick(rnd, ['<div>', '<div class="x">\n', '<table><tr><td>x</td></tr></table>', '<!-- c', '<script>x</script>', '</div>', '<pre>\n\n</pre>', '<?php ?>']),
  (rnd) => `[^${pick(rnd, ['1', 'n', ''])}]: ${words(rnd)}${rnd(2) ? `\n    ${words(rnd)}` : ''}`,
  (rnd) => `$$${rnd(2) ? '\n' : ''}${words(rnd)}${rnd(4) ? '\n$$' : ''}`,
  (rnd) => pick(rnd, ['---', '***', '* * *', '[x]: /u "t"', '    indented code', '\t\tcode', '!!! note "t"\n    body', '::: tip\nx\n:::', '{{< note >}}\nx\n{{< /note >}}']),
  noise,
  words,
];
// List markers and quote prefixes put before a block's lines, to nest it.
const PREFIXES = ['> ', '- ', '* ', '1. ', '9) ', '- [ ] ', '- [x] ', '  ', '\t'];
const nest = (rnd, text) => {
  for (let n = rnd(4); n > 0; n--) {
    const m = pick(rnd, PREFIXES);
    const rest = m.startsWith('>') ? m : ' '.repeat(m.length);
    text = text.split('\n').map((line, i) => (i === 0 ? m : rest) + line).join('\n');
  }
  return text;
};
const FRONT = [
  '', '', '', '---\ntitle: T\ntags: [a, b]\n---\n', '---\ntitle: x\nlist:\n  - a\n  - 2\n---\n', '---\nk: |\n  a\n  b\n---\n', '---\n---\n',
  '---\ntitle: [x\n', '---\n- a\n---\n', '+++\ntitle = "x"\n+++\n', '---\nk: "a\\nb"\nk: 1\n---\n', '---\ntitle: 10\ndraft: yes\n---\n',
];

/** Random Markdown: front matter, up to 12 blocks, nested and broken at random, sometimes with \r\n or \r line ends, sometimes cut short. */
export function markdownOf(rnd) {
  let md = pick(rnd, FRONT) + many(rnd, 12, (r) => nest(r, pick(r, BLOCKS)(r)), pick(rnd, ['\n', '\n\n', '\n\n']));
  if (rnd(8) === 0) md = md.replace(/\n/g, pick(rnd, ['\r\n', '\r']));
  return rnd(6) === 0 ? md.slice(0, rnd(md.length + 1)) : md;
}

const TAGS = ['p', 'div', 'h1', 'h3', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'em', 'strong', 'a', 'table', 'thead', 'tbody', 'tr', 'td', 'th',
  'details', 'summary', 'figure', 'figcaption', 'img', 'br', 'hr', 'span', 'article', 'main', 'nav', 'header', 'footer', 'aside', 'script', 'style',
  'iframe', 'input', 'sup', 'del', 'b', 'i', 'dl', 'dt', 'dd', 'math', 'svg', 'caption', 'textarea', 'template', 'x-y'];
const ATTRS = ['', '', ' class="note"', ' href="/u"', ' href="javascript:x"', ' src="x.png" alt="a"', ' colspan="3"', ' rowspan="0"', ' colspan="-1"',
  ' type="checkbox" checked', ' open', ' id="x"', ' hidden', ' style="display:none"', ' role="alert"', ' class="admonition warning"', ' data-x="&quot;', " a='b"];
const TEXT = ['text', '&amp;', '&lt;', '&nbsp;', '&#x1F600;', '&#0;', '&#xD800;', '&bogus;', '&', '&#99999999;', '<', '<!-- c -->', '<!-- open', '<![CDATA[x]]>', '\n'];
const element = (rnd, size) => {
  if (size <= 0 || rnd(3) === 0) return rnd(5) === 0 ? noise(rnd) : pick(rnd, TEXT) + words(rnd);
  const tag = pick(rnd, TAGS);
  const inner = many(rnd, 4, (r) => element(r, size - 1));
  return `<${tag}${pick(rnd, ATTRS)}>${inner}${pick(rnd, [`</${tag}>`, `</${tag}>`, `</${tag}>`, '', `</${pick(rnd, TAGS)}>`])}`;
};

/** A random HTML page: tags nested well and badly, tables, entities, scripts; sometimes a whole page with a <title>, sometimes cut short. */
export function htmlOf(rnd) {
  const body = many(rnd, 6, (r) => element(r, 1 + r(6)));
  const html = rnd(3) ? body : `<!doctype html><html><head><title>${words(rnd)}</title></head><body>${body}</body></html>`;
  return rnd(6) === 0 ? html.slice(0, rnd(html.length + 1)) : html;
}

/** What is wrong with an import's result, or undefined: blocks that do not validate, or a notice with no code or an undefined field. */
export function resultProblem({ blocks, notices }) {
  const v = validate({ blocks });
  if (!v.ok) return `the blocks do not validate: ${JSON.stringify(v.errors.slice(0, 3))}`;
  if (!Array.isArray(notices)) return 'notices is not a list';
  for (const n of notices) {
    if (!n || typeof n !== 'object' || typeof n.code !== 'string') return `a notice without a code: ${JSON.stringify(n)}`;
    const blank = Object.keys(n).filter((k) => n[k] === undefined);
    if (blank.length) return `notice ${n.code} has ${blank.join(', ')} undefined`;
  }
}

/** `read(input)`'s problem: it threw, it took CPU_MS or more of CPU, or `problem` of its result says one. */
export function importProblem(read, problem, input) {
  try {
    const started = process.cpuUsage();
    const out = read(input);
    const { user, system } = process.cpuUsage(started);
    if ((user + system) / 1000 >= CPU_MS) return `took ${Math.round((user + system) / 1000)} ms of CPU, limit ${CPU_MS} ms`;
    return problem(out, input);
  } catch (error) {
    return `threw ${error?.stack ?? error}`;
  }
}

/** `input` made smaller, lines then characters, while `fails` still holds; at most `tries` attempts. */
export function shrink(input, fails, tries = 1000) {
  let best = input;
  for (const unit of ['\n', '']) {
    let parts = unit ? best.split(unit) : Array.from(best);
    for (let size = Math.max(1, parts.length >> 1); size >= 1 && tries > 0; size >>= 1) {
      for (let at = 0; at < parts.length && tries > 0; tries--) {
        const next = parts.slice(0, at).concat(parts.slice(at + size));
        if (fails(next.join(unit))) parts = next;
        else at += size;
      }
    }
    best = parts.join(unit);
  }
  return best;
}

/**
 * Feed `count` inputs to `check`, input s made by `make(seeded(s))`; `check(input)` returns a problem
 * (text) or undefined. The first with a problem throws an Error naming its seed, the problem and the
 * input shrunk to what still has one.
 */
export function fuzz(label, make, check, { seed = FUZZ.seed, count = FUZZ.count } = {}) {
  for (let s = seed; s < seed + count; s++) {
    const input = make(seeded(s));
    const problem = check(input);
    if (problem === undefined) continue;
    const small = shrink(input, (x) => check(x) !== undefined);
    throw new Error(`${label}: seed ${s} (FUZZ_SEED=${s} FUZZ_COUNT=1 runs it alone): ${problem}\nshrunk input (${small.length} of ${input.length} characters): ${JSON.stringify(small)}`);
  }
}
