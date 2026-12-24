// SPDX-License-Identifier: Apache-2.0
// The import fuzz tests' helper (import-fuzz.test.mjs here, packages/cli/import-fuzz.test.mjs): seeded
// generators of random Markdown, HTML and notebooks, a shrinker, the checks every import result meets,
// and a runner that reads each input in a worker so an import that hangs is named by its seed too.
// Each input is made from its own seed alone, so `FUZZ_SEED=<seed> FUZZ_COUNT=1` gives it again.
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { validate } from '@portable-doc/validate';
import { readTwice } from '../../scripts/lib/cpu-budget.mjs';
import { threadCpu, threadMicrosSince } from '../../scripts/lib/thread-cpu.mjs';
import { seeded } from './import-work-cases.mjs';

/** The seeds of a run: FUZZ_SEED (default 1) and the FUZZ_COUNT (default 300) after it. */
export function fuzzSeeds(env = process.env) {
  const first = Number.parseInt(env.FUZZ_SEED ?? '', 10);
  const count = Number.parseInt(env.FUZZ_COUNT ?? '', 10);
  const from = Number.isSafeInteger(first) ? first : 1;
  return Array.from({ length: count > 0 ? count : 300 }, (_, i) => from + i);
}

/** CPU milliseconds one input's checks may take; over it the input fails as too slow. */
export const INPUT_CPU_MS = 1500;
/** Milliseconds with no next input from the worker before the input it is on counts as hung. */
export const HANG_MS = 20_000;

// ── generators ──────────────────────────────────────────────────────────

const pick = (rnd, list) => list[rnd(list.length)];
const WORDS = ['alpha', 'beta', 'x', 'Café', '日本', '😀', 'a_b', '*', '_', '`', '\\', '|', '[', ']', '<', '>', '&', '$', '{', '}', ':', '#', '!', '~', '^', '=', '"', "'", '%'];
const ODD = ['\0', '\r', '\r\n', '\t', ' ', '​', '﻿', '\ud800', '\udc00', ' ', '\u001b[31m', '\x7f', '�'];

/** A few random code points: any plane, lone surrogates and control characters among them. */
export function randomBytes(rnd, n = 1 + rnd(12)) {
  let s = '';
  for (let i = 0; i < n; i++) {
    const k = rnd(4);
    s += k === 0 ? pick(rnd, ODD) : k === 1 ? String.fromCharCode(rnd(0x80)) : k === 2 ? String.fromCharCode(rnd(0x10000)) : String.fromCodePoint(rnd(0x110000));
  }
  return s;
}

function words(rnd, n = 1 + rnd(6)) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(rnd(12) === 0 ? randomBytes(rnd, 1 + rnd(3)) : pick(rnd, WORDS));
  return out.join(rnd(5) === 0 ? '' : ' ');
}

/** Inline Markdown: marks, code, links, images, wikilinks, math, footnote markers, HTML and entities. */
function inline(rnd) {
  const parts = [];
  for (let i = 1 + rnd(5); i > 0; i--) {
    const w = words(rnd, 1 + rnd(3));
    parts.push(
      pick(rnd, [
        w, w, `**${w}**`, `*${w}*`, `_${w}_`, `~~${w}~~`, `\`${w}\``, `\`\`${w}\``, `[${w}](https://example.com/${rnd(9)} "t")`, `[${w}](<a b>)`, `![${w}](img${rnd(9)}.png)`,
        `[${w}][ref${rnd(3)}]`, `[[Page ${w}]]`, `[[Page|${w}]]`, `[[Page#${w}]]`, `![[pic${rnd(4)}.png]]`, '[[', `$${w}$`, `$$${w}$$`, `\\(${w}\\)`, '$',
        `[^${rnd(4)}]`, `[^n${rnd(3)}]`, `<span class="x">${w}</span>`, `<kbd>${w}`, '</b>', '&amp;', '&#x1F600;', '&#0;', '&bogus;', `<https://example.com/${w}>`,
        `${w}^{2}`, `{{< ref "${w}" >}}`, `{#id${rnd(3)}}`, '\\', '  ',
      ]),
    );
  }
  return parts.join(' ');
}

function jsonValue(rnd, room) {
  const k = rnd(room > 0 ? 9 : 5);
  if (k === 0) return null;
  if (k === 1) return pick(rnd, [true, false, 0, -1, 1e308, 0.5, 2 ** 53]);
  if (k <= 3) return pick(rnd, ['paragraph', 'heading', 'list', 'callout', 'code', 'table', 'image', 'text', words(rnd)]);
  if (k === 4) return randomBytes(rnd, 3);
  if (k <= 6) return Array.from({ length: rnd(4) }, () => jsonValue(rnd, room - 1));
  const o = {};
  if (rnd(2)) o.type = pick(rnd, ['paragraph', 'heading', 'list', 'callout', 'code', 'table', 'quote', 'expandable', 'columns', 'nope']);
  for (let i = rnd(4); i > 0; i--) o[pick(rnd, ['content', 'children', 'blocks', 'items', 'value', 'level', 'id', 'rows', 'tone', 'text', 'src', words(rnd, 1)])] = jsonValue(rnd, room - 1);
  return o;
}

/** A fence of any kind: language, info string, portabledoc with random JSON; sometimes never closed. */
function fence(rnd) {
  const mark = pick(rnd, ['```', '~~~', '````', '```']);
  const lang = pick(rnd, ['', 'js', 'python {.x}', 'mermaid', 'math', 'portabledoc', 'portabledoc', 'text title="a b"', 'diff', '{{< highlight go "linenos=table" >}}', '`x`']);
  const body = lang === 'portabledoc' ? JSON.stringify(rnd(4) ? jsonValue(rnd, 4) : Array.from({ length: 1 + rnd(3) }, () => jsonValue(rnd, 3)), null, rnd(2) ? 2 : 0) : Array.from({ length: rnd(4) }, () => words(rnd)).join('\n');
  const close = rnd(6) === 0 ? '' : rnd(8) === 0 ? mark.slice(1) : mark;
  return `${mark}${lang}\n${body}\n${close}`;
}

function list(rnd, room) {
  const lines = [];
  for (let i = 1 + rnd(4); i > 0; i--) {
    const marker = pick(rnd, ['-', '*', '+', '1.', `${rnd(20)}.`, '3)']);
    const task = pick(rnd, ['', '', '[ ] ', '[x] ', '[X] ', '[-] ']);
    lines.push(`${marker} ${task}${inline(rnd)}`);
    if (room > 0 && rnd(3) === 0) for (const l of list(rnd, room - 1).split('\n')) lines.push(`${' '.repeat(pick(rnd, [2, 3, 4, 1]))}${l}`);
    if (rnd(6) === 0) lines.push(`  ${fence(rnd).split('\n').join('\n  ')}`);
  }
  return lines.join('\n');
}

function table(rnd) {
  const cols = 1 + rnd(4);
  const row = (n) => `| ${Array.from({ length: n }, () => (rnd(4) === 0 ? `a \\| b ${inline(rnd)}` : words(rnd, 1 + rnd(2)))).join(' | ')} |`;
  const lines = [row(cols)];
  if (rnd(8)) lines.push(`|${Array.from({ length: cols }, () => pick(rnd, [' --- ', ':--', '--:', ':-:', '-'])).join('|')}|`);
  for (let i = rnd(4); i > 0; i--) lines.push(row(rnd(5) === 0 ? 1 + rnd(6) : cols));
  return lines.join('\n');
}

const FRONT = [
  () => '---\ntitle: A title\ntags: [a, b]\n---',
  () => '---\ntitle: "Quoted: yes"\nauthors:\n  - one\n  - two\ndate: 2020-01-01\n---',
  () => '+++\ntitle = "Toml"\n[extra]\nx = 1\n+++',
  () => '---\n{"title": "Json", "n": [1, 2]}\n---',
  () => ';;;\n{"title": "Semi"}\n;;;',
  () => '---\ntitle: never closed',
  () => '---\n: no key\n- a list\n---',
  () => '---\n---',
];

/** A random Markdown text from the constructs the import reads, and broken versions of each. */
export function randomMarkdown(seed, size = 1 + (seed % 9)) {
  const rnd = seeded(seed * 7919 + 1);
  const room = rnd(5) === 0 ? 4 : 2;
  const blocks = [];
  if (rnd(4) === 0) blocks.push(pick(rnd, FRONT)());
  const makers = [
    () => `${'#'.repeat(1 + rnd(7))} ${inline(rnd)}${rnd(4) === 0 ? ` {#h${rnd(3)} .c}` : ''}`,
    () => `${inline(rnd)}\n${pick(rnd, ['===', '---', '-'])}`,
    () => inline(rnd),
    () => `${inline(rnd)}\n${inline(rnd)}`,
    () => list(rnd, room),
    () => fence(rnd),
    () => `    ${words(rnd)}\n    ${words(rnd)}`,
    () => table(rnd),
    () => `> ${pick(rnd, ['[!NOTE]', '[!tip]', '[!WARNING] Title', '[!caution]-', '[!bogus]', '', '[!NOTE'])}\n> ${inline(rnd)}\n> > ${inline(rnd)}`,
    () => `${'> '.repeat(1 + rnd(room * 15))}${inline(rnd)}`,
    () => `<details${rnd(2) ? ' open' : ''}>\n<summary>${words(rnd)}</summary>\n\n${inline(rnd)}\n${rnd(4) ? '\n</details>' : ''}`,
    () => pick(rnd, [`<div class="x">\n${words(rnd)}\n</div>`, `<table><tr><td>${words(rnd)}</td><td colspan="${rnd(99)}">x</td></tr></table>`, `<figure><img src="a.png" alt="${words(rnd)}"><figcaption>${words(rnd)}</figcaption></figure>`, '<iframe src="https://www.youtube.com/embed/abc"></iframe>', '<iframe src="https://example.com/x"></iframe>', `<video src="v.mp4" controls></video>`, `<!-- ${words(rnd)} -->`, `<!-- never closed\n${words(rnd)}`, '<div>\n<div>\n<p>', `<script>${words(rnd)}</script>`]),
    () => `${inline(rnd)}[^${rnd(4)}]\n\n[^${rnd(4)}]: ${inline(rnd)}\n    ${words(rnd)}`,
    () => `[ref${rnd(3)}]: https://example.com/${rnd(9)}${rnd(2) ? ' "Title"' : ''}`,
    () => pick(rnd, [`$$\n${words(rnd)}\n$$`, `$$\n${words(rnd)}`, `\\[\n${words(rnd)}\n\\]`, `$$ ${words(rnd)} $$`]),
    () => `${pick(rnd, [':::note', ':::tip Title', '::::warning', ':::'])}\n${inline(rnd)}\n${rnd(3) ? ':::' : ''}`,
    () => pick(rnd, [`{{< notice info >}}\n${words(rnd)}\n{{< /notice >}}`, `{{% hint %}}\n${words(rnd)}`, `{{< youtube abc >}}`, '{{< figure src="a.png" >}}']),
    () => pick(rnd, ['***', '---', '___', '* * *']),
    () => randomBytes(rnd, 1 + rnd(40)),
  ];
  for (let i = 0; i < size; i++) {
    let b = pick(rnd, makers)();
    // Broken versions: cut short, or a random piece spliced in.
    if (rnd(6) === 0) b = b.slice(0, rnd(b.length + 1));
    if (rnd(8) === 0) {
      const at = rnd(b.length + 1);
      b = b.slice(0, at) + randomBytes(rnd, 1 + rnd(4)) + b.slice(at);
    }
    blocks.push(b);
  }
  const text = blocks.join(pick(rnd, ['\n\n', '\n\n', '\n', '\r\n\r\n', '\r\r']));
  return rnd(10) === 0 ? text.replace(/\n/g, '\n' + pick(rnd, ['  ', '> ', '\t', '- '])) : text;
}

const TAGS = [
  'p', 'div', 'span', 'b', 'i', 'em', 'strong', 'u', 's', 'del', 'sup', 'sub', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'thead', 'tbody', 'tr', 'td', 'th', 'caption', 'h1', 'h2', 'h3', 'h6', 'details', 'summary', 'figure', 'figcaption', 'a', 'section',
  'article', 'main', 'nav', 'header', 'footer', 'aside', 'mark', 'kbd', 'q', 'cite', 'abbr', 'font', 'center', 'o:p', 'math', 'svg', 'template', 'noscript',
];
const VOID = ['br', 'hr', 'img src="a.png" alt="x"', 'img', 'input type="checkbox" checked', 'input type="checkbox"', 'wbr', 'meta charset="utf-8"', 'source src="v.mp4"'];
const ATTRS = [
  '', '', '', ' class="x"', ' id="a b"', ' href="https://example.com/p?a=1&amp;b=2"', ' href="javascript:alert(1)"', ' href', ' colspan="2"', ` rowspan="${'9'.repeat(12)}"`,
  ' colspan="-1"', ' style="mso-list:l0 level1"', ' style="font-weight:bold"', " title='q\"q'", ' class="language-js"', ' start="3"', ' lang="nb"', ' open', ' data-x=<>', ' class=MsoNormal',
];

function htmlNode(rnd, room) {
  const k = rnd(room > 0 ? 10 : 4);
  if (k === 0) return words(rnd);
  if (k === 1) return pick(rnd, ['&amp;', '&lt;', '&gt;', '&nbsp;', '&#x1F600;', '&#0;', '&#xFFFFFFF;', '&bogus;', '&', '&#', '<', '>', '<!-- c -->', '<!-- open', '<![CDATA[x]]>', '<!DOCTYPE html>', '</p>', '</div>', '</li>']);
  if (k === 2) return `<${pick(rnd, VOID)}>`;
  if (k === 3) return pick(rnd, [`<script>if (a < b) { x = "</div>" }</script>`, '<style>p { color: red }</style>', `<script>${words(rnd)}`, '<textarea><b>x</b></textarea>']);
  const tag = pick(rnd, TAGS);
  const kids = Array.from({ length: rnd(4) }, () => htmlNode(rnd, room - 1)).join(rnd(3) === 0 ? '\n' : '');
  // Badly nested: a close left out, another tag's close, or the close in the wrong case.
  const close = pick(rnd, [`</${tag}>`, `</${tag}>`, `</${tag}>`, '', `</${pick(rnd, TAGS)}>`, `</${tag.toUpperCase()}>`]);
  return `<${rnd(8) === 0 ? tag.toUpperCase() : tag}${pick(rnd, ATTRS)}>${kids}${close}`;
}

/** A random HTML text: well and badly nested tags, tables, entities, scripts, page parts and office markup. */
export function randomHtml(seed) {
  const rnd = seeded(seed * 104729 + 3);
  const room = rnd(6) === 0 ? 8 : 4;
  const body = Array.from({ length: 1 + rnd(6) }, () => htmlNode(rnd, room)).join(pick(rnd, ['', '\n', '\r\n']));
  const k = rnd(6);
  let html = body;
  if (k === 0) html = `<!DOCTYPE html><html><head><title>${words(rnd)}</title></head><body>${body}</body></html>`;
  if (k === 1) html = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta name=Generator content="Microsoft Word 15"></head><body><p class=MsoListParagraph style='mso-list:l0 level1 lfo1'>${body}</p></body></html>`;
  if (k === 2) html = `${'<div>'.repeat(50 + rnd(200))}${body}`;
  if (k === 3) html = `<nav>${words(rnd)}</nav><main>${body}</main><footer>${words(rnd)}</footer>`;
  if (rnd(8) === 0) {
    const at = rnd(html.length + 1);
    html = html.slice(0, at) + randomBytes(rnd) + html.slice(at);
  }
  return rnd(8) === 0 ? html.slice(0, rnd(html.length + 1)) : html;
}

function source(rnd, text) {
  const k = rnd(8);
  if (k === 0) return pick(rnd, [null, 5, { a: 1 }, true]);
  if (k <= 3) return text;
  return text.split(/(?<=\n)/);
}

function output(rnd) {
  const k = rnd(6);
  const base64 = pick(rnd, ['iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', '', '====', 'not base64 at all', 'A'.repeat(rnd(400))]);
  if (k === 0) return { output_type: 'stream', name: pick(rnd, ['stdout', 'stderr', 7]), text: source(rnd, `\u001b[32m${words(rnd)}\u001b[0m\n${randomBytes(rnd)}`) };
  if (k === 1) return { output_type: 'error', ename: pick(rnd, ['ValueError', '', null, 3, '\u001b[31m']), evalue: pick(rnd, [words(rnd), undefined, {}]), traceback: pick(rnd, [[words(rnd), '\u001b[0;31mX\u001b[0m'], 'one', null]) };
  if (k <= 3) {
    const data = {};
    if (rnd(2)) data[pick(rnd, ['image/png', 'image/jpeg', 'image/gif'])] = source(rnd, base64);
    if (rnd(2)) data['text/plain'] = source(rnd, words(rnd));
    if (rnd(3) === 0) data['text/html'] = '<table><tr><td>x</td></tr></table>';
    return { output_type: pick(rnd, ['execute_result', 'display_data']), metadata: {}, data: rnd(10) === 0 ? pick(rnd, [null, 'x', 3]) : data };
  }
  return pick(rnd, [null, 4, {}, { output_type: 'nope' }, { output_type: 'stream' }]);
}

/** A random notebook: valid JSON, mostly nbformat 4, with odd cells, tags, attachments and outputs. */
export function randomNotebook(seed) {
  const rnd = seeded(seed * 15485863 + 5);
  const cells = [];
  for (let i = rnd(7); i > 0; i--) {
    const k = rnd(10);
    const metadata = rnd(3) === 0 ? { tags: pick(rnd, [['remove-cell'], ['remove-input'], ['remove-output'], ['hide-input'], ['hide-output'], ['hide-cell', 3], 'x']), jupyter: { source_hidden: rnd(2) === 0, outputs_hidden: rnd(2) === 0 } } : {};
    if (k <= 3) {
      const md = randomMarkdown(seed * 31 + i, 1 + rnd(4));
      const pic = rnd(4) === 0 ? `\n![x](attachment:${pick(rnd, ['plot.png', 'a%20b.png', '%E0%A4.png', 'missing.png'])})` : '';
      const cell = { cell_type: 'markdown', metadata, source: source(rnd, md + pic) };
      if (pic && rnd(2)) cell.attachments = pick(rnd, [{ 'plot.png': { 'image/png': 'iVBORw0KGgo=' } }, { 'a b.png': { 'image/gif': ['R0lG', 'ODlh'] } }, null, 'x']);
      cells.push(cell);
    } else if (k <= 7) {
      cells.push({ cell_type: 'code', metadata, execution_count: pick(rnd, [1, null]), source: source(rnd, words(rnd)), outputs: rnd(8) === 0 ? 'x' : Array.from({ length: rnd(4) }, () => output(rnd)) });
    } else if (k === 8) cells.push({ cell_type: 'raw', metadata, source: source(rnd, words(rnd)) });
    else cells.push(pick(rnd, [null, 3, 'cell', {}, { cell_type: 'heading', source: 'x' }]));
  }
  const nb = { nbformat: pick(rnd, [4, 4, 4, 4, '4', 4.5, 5, 3, null]), nbformat_minor: 5, metadata: {}, cells: rnd(20) === 0 ? {} : cells };
  if (rnd(2)) nb.metadata.kernelspec = { name: 'k', language: pick(rnd, ['python', 'r', '', 7, null]) };
  if (rnd(3) === 0) nb.metadata.language_info = { name: pick(rnd, ['julia', 4]) };
  if (rnd(4) === 0) nb.metadata.title = pick(rnd, [words(rnd), '  ', 9]);
  return nb;
}

// ── checks ──────────────────────────────────────────────────────────────

/** Why `doc` does not validate, or null. */
export function invalid(doc) {
  const r = validate(doc);
  return r.ok ? null : `the result does not validate: ${JSON.stringify(r.errors.slice(0, 3))}`;
}

/** The first key path under `v` holding undefined, or null. */
function hole(v, at) {
  if (v === undefined) return at;
  if (v && typeof v === 'object') {
    for (const [k, c] of Object.entries(v)) {
      const found = hole(c, `${at}.${k}`);
      if (found !== null) return found;
    }
  }
  return null;
}

/** What is wrong with a list of notices, or null: each an object with a string code and no field undefined. */
export function badNotices(notices, refused = []) {
  if (!Array.isArray(notices)) return 'the notices are not a list';
  for (const [i, n] of notices.entries()) {
    if (!n || typeof n !== 'object' || typeof n.code !== 'string') return `notice ${i} has no code: ${String(JSON.stringify(n))}`;
    const at = hole(n, 'notice');
    if (at !== null) return `notice ${i} (${n.code}) has ${at} undefined`;
    if (refused.includes(n.code)) return `notice ${i} is ${n.code}`;
  }
  return null;
}

// ── shrinking ───────────────────────────────────────────────────────────

/** `value` cut down while `fails` still holds: chunks of a string, items of a list, keys of an object; at most `tries` calls. */
export function shrink(value, fails, tries = 600) {
  let left = tries;
  const attempt = (v) => left-- > 0 && fails(v);
  const text = (s, ok) => {
    for (let n = Math.max(1, s.length >> 1); left > 0; n >>= 1) {
      for (let i = 0; i < s.length && left > 0; ) {
        const t = s.slice(0, i) + s.slice(i + n);
        if (ok(t)) s = t;
        else i += n;
      }
      if (n === 1) break;
    }
    return s;
  };
  const set = (v, k, c) => (Array.isArray(v) ? v.map((x, j) => (j === k ? c : x)) : { ...v, [k]: c });
  const drop = (v, k) => (Array.isArray(v) ? v.filter((_, j) => j !== k) : Object.fromEntries(Object.entries(v).filter(([j]) => j !== k)));
  const walk = (v, ok) => {
    if (typeof v === 'string') return text(v, ok);
    if (!v || typeof v !== 'object') return v;
    let out = v;
    for (const k of Array.isArray(v) ? [...v.keys()].reverse() : Object.keys(v)) {
      const less = drop(out, k);
      if (ok(less)) out = less;
    }
    for (const k of Array.isArray(out) ? [...out.keys()] : Object.keys(out)) {
      const whole = out;
      out = set(whole, k, walk(whole[k], (c) => ok(set(whole, k, c))));
    }
    return out;
  };
  return walk(value, attempt);
}

// ── the run ─────────────────────────────────────────────────────────────

/** Run `check` on `input`: its problem, a throw as one, or the CPU time over INPUT_CPU_MS twice in a row; null when it passes. */
function timed(check, input) {
  // This worker thread's CPU: the whole process's clock also counts the main thread, other workers and V8's helpers.
  let problem;
  const read = () => {
    const started = threadCpu();
    try {
      problem = check(input);
    } catch (error) {
      problem = `the import threw: ${error?.stack ?? String(error)}`;
    }
    return { used: threadMicrosSince(started) };
  };
  try {
    readTwice(INPUT_CPU_MS, read, 'the import');
  } catch (error) {
    return problem ?? `${error.message} (scripts/lib/cpu-budget.mjs)`;
  }
  return problem ?? null;
}

const shown = (v) => {
  const s = JSON.stringify(v) ?? String(v);
  return s.length > 3000 ? `${s.slice(0, 3000)}… (${s.length} characters)` : s;
};

/**
 * In the worker: each kind of KINDS ({ name: { make(seed), check(input) } }) on every seed in workerData,
 * telling the main thread each seed before its run, then each failure with its input shrunk.
 */
export function serve(kinds) {
  if (isMainThread) return;
  for (const [kind, { make, check }] of Object.entries(kinds)) {
    for (const seed of workerData.seeds) {
      parentPort.postMessage({ kind, seed });
      let input;
      let problem;
      try {
        input = make(seed);
        problem = timed(check, input);
      } catch (error) {
        problem = `the generator threw: ${error?.stack ?? String(error)}`;
      }
      if (!problem) continue;
      // A slow input is shrunk in few tries: each try may take the whole CPU limit again.
      const small = problem.startsWith('the generator') ? input : shrink(input, (x) => timed(check, x) !== null, problem.includes('ms of CPU') ? 10 : 600);
      parentPort.postMessage({ fail: { kind, seed, problem, input: shown(small) } });
    }
  }
  parentPort.postMessage({ done: true });
}

/**
 * On the main thread: run the worker module at `url` on `seeds` and resolve to its failures, each
 * { kind, seed, problem, input }. A seed with no next word from the worker in HANG_MS counts as hung:
 * the worker is stopped and the input made again here by makers[kind] (not shrunk: a hang cannot be cut short).
 */
export function drive(url, seeds, makers) {
  return new Promise((resolve) => {
    const failures = [];
    const worker = new Worker(url, { workerData: { seeds }, execArgv: [] });
    let at = { kind: 'loading', seed: null };
    let done = false;
    let timer;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const input = makers[at.kind] ? shown(makers[at.kind](at.seed)) : '(none)';
        failures.push({ ...at, problem: `no result in ${HANG_MS} ms: the import hangs`, input });
        worker.terminate();
      }, HANG_MS);
    };
    arm();
    worker.on('message', (m) => {
      if (m.fail) failures.push(m.fail);
      else if (m.done) done = true;
      else {
        at = m;
        arm();
      }
    });
    worker.on('error', (error) => failures.push({ ...at, problem: `the worker failed: ${error?.stack ?? String(error)}`, input: '(see the seed)' }));
    worker.on('exit', () => {
      clearTimeout(timer);
      if (!done && !failures.length) failures.push({ ...at, problem: 'the worker stopped before its last seed', input: '(see the seed)' });
      resolve(failures);
    });
  });
}

/** The failures as one message: each seed, how to run it alone, its problem and its shrunk input. */
export function report(failures, file) {
  const shownFailures = failures.slice(0, 5).map((f) => `${f.kind} seed ${f.seed} (FUZZ_SEED=${f.seed} FUZZ_COUNT=1 node --test ${file}): ${f.problem}\n  shrunk input: ${f.input}`);
  return `${failures.length} fuzz input(s) failed\n${shownFailures.join('\n')}`;
}
