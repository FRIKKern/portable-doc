// SPDX-License-Identifier: Apache-2.0
// Quarto (.qmd: Pandoc Markdown with YAML front matter and executable cells) read by the Markdown
// import. One pass over the lines, before the parse, each line charged its bytes on the import's
// meter, writes the Markdown the import already reads. Every line stays on its own line number, so
// notices name the .qmd's lines:
//   front matter        each top-level key that reads alone kept (title, author, date and lang go
//                       through importMeta); a nested one (format:, execute:) commented out
//   ```{python} … ```   a ```python fence; never run, and no output is made up. After the parse its
//                       leading #| lines are taken off the code: label: is the block's id, fig-cap:
//                       or tbl-cap: a figure's caption around it, echo: false one notice
//   @sec-x, @fig-x …    a link [@sec-x](#sec-x) to the block with that id; none in code
// ::: {.callout-note} divs and {#sec-x} heading ids are Pandoc's (pandoc-import.js, heading-attrs.js).

import { validate } from '@portable-doc/validate';
import { frontMatter } from './front-matter.js';
import { readMarkdown } from './heading-attrs.js';
import { normalize, workMeter } from './import-work.js';
import { codeSpans } from './liquid-import.js';

/** The code of the notice that a cell's echo: false was not kept: the doc shows its code. */
export const QUARTO_CELL_HIDDEN = 'quarto_cell_hidden';

const FENCE = /^([ \t]*)(`{3,}|~{3,})(.*)$/;
const CELL = /^\{([A-Za-z][\w+-]*)(?:[ \t,][^}]*)?\}$/;
const OPTION = /^[ \t]*#\|[ \t]*([\w-]+)[ \t]*:[ \t]*(.*?)[ \t]*$/;
const REF = /(?<![\w@[\\.-])@((?:fig|sec|tbl|eq|lst|thm|lem|cor|prp|def|exm|exr)-[\w-]*\w)/g;
const DASHES = /^---[ \t]*$/;

const unquote = (v) => (/^(["']).*\1$/.test(v) ? v.slice(1, -1) : v);

// The front matter's top-level keys that read alone kept, every other line `#`; the index after it, or 0.
function front(lines, out, meter) {
  if (!DASHES.test(lines[0] ?? '')) return 0;
  let end = 1;
  while (end < lines.length && !DASHES.test(lines[end]) && meter.spend(lines[end].length + 1)) end++;
  if (end >= lines.length || meter.over) return 0;
  const seen = new Set();
  for (let k = 1; k < end; ) {
    let j = k + 1;
    while (j < end && /^(?:[ \t]|$)/.test(lines[j])) j++;
    const key = /^([A-Za-z_][\w-]*):/.exec(lines[k])?.[1];
    const keys = key && !seen.has(key) && frontMatter(`---\n${lines.slice(k, j).join('\n')}\n---`).keys;
    if (keys && key in keys) seen.add(key);
    else for (let x = k; x < j; x++) if (lines[x].trim()) out[x] = '#';
    k = j;
  }
  return end + 1;
}

// A line's @prefix-name references as #links, none in inline code.
function refs(line) {
  const spans = codeSpans(line);
  let s = 0;
  return line.replace(REF, (m, id, at) => {
    while (s < spans.length && spans[s][1] <= at) s++;
    return s < spans.length && spans[s][0] <= at ? m : `[${m}](#${id})`;
  });
}

/**
 * The .qmd as Markdown, each line where it was, with `cells`: each cell with #| lines as { lang, line
 * (from 1), key (its #| lines, trimmed), options }, and notices. Where the meter runs out the rest
 * stays as written and `meter.stop` is its first line.
 */
export function quartoToMarkdown(qmd, meter) {
  const lines = normalize(qmd).split('\n');
  const out = lines.slice();
  const cells = [];
  const notices = [];
  let fence = null;
  let i = front(lines, out, meter);
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (!meter.spend(line.length + 1)) {
      meter.stop = Math.min(meter.stop, i);
      break;
    }
    const f = FENCE.exec(line);
    if (fence?.cell) {
      const o = OPTION.exec(line);
      if (o) {
        fence.cell.key.push(line.trim());
        fence.cell.options[o[1]] ??= unquote(o[2]);
        continue;
      }
      if (fence.cell.key.length) cells.push(fence.cell);
      fence.cell = null;
    }
    if (fence) {
      if (f && f[2][0] === fence.mark[0] && f[2].length >= fence.mark.length && !f[3].trim()) fence = null;
      continue;
    }
    if (f) {
      const lang = CELL.exec(f[3].trim())?.[1];
      fence = { mark: f[2], cell: lang ? { lang, line: i + 1, key: [], options: {} } : null };
      if (lang) out[i] = `${f[1]}${f[2]}${lang}`;
    } else if (line.includes('@')) out[i] = refs(line);
  }
  for (const cell of cells) {
    const { label, echo } = cell.options;
    if (echo === 'false') notices.push({ code: QUARTO_CELL_HIDDEN, path: '/blocks', line: cell.line, lines: cell.key.length + 1, ...(label ? { label } : {}) });
  }
  return { markdown: out.join('\n'), cells, notices };
}

// The blocks with each cell's code block placed: its #| lines off, its label as id, a caption as a figure around it.
function placeCells(blocks, cells, meter) {
  const queue = new Map();
  for (const cell of cells) {
    const key = cell.key.join('\n');
    if (!queue.has(key)) queue.set(key, []);
    queue.get(key).push(cell);
  }
  const ids = new Set();
  const visit = (v, fn) => {
    if (!v || typeof v !== 'object' || !meter.spend(1)) return v;
    if (Array.isArray(v)) return v.map((x) => visit(x, fn));
    const own = fn(v);
    return own !== v ? own : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, visit(x, fn)]));
  };
  visit(blocks, (o) => {
    if (typeof o.id === 'string') ids.add(o.id);
    return o;
  });
  return visit(blocks, (o) => {
    if (o.type !== 'code' || typeof o.value !== 'string' || !o.value.startsWith('#|')) return o;
    const lines = o.value.split('\n');
    let n = 0;
    while (n < lines.length && OPTION.test(lines[n])) n++;
    const cell = queue.get(lines.slice(0, n).map((l) => l.trim()).join('\n'))?.shift();
    if (!cell) return o;
    const { label } = cell.options;
    const id = label && !ids.has(label) && typeof o.id !== 'string' ? label : undefined;
    if (id) ids.add(id);
    const code = { ...o, value: lines.slice(n).join('\n'), ...(id ? { id } : {}) };
    const caption = cell.options['fig-cap'] ?? cell.options['tbl-cap'];
    if (!caption) return code;
    const { id: own, ...child } = code;
    return { type: 'figure', ...(own ? { id: own } : {}), caption, child };
  });
}

/**
 * A Quarto .qmd as readMarkdown reads Markdown: front matter keys that read alone, ```{lang} cells as
 * code blocks (never run) with their #| label as id and fig-cap or tbl-cap as a figure's caption,
 * @fig-x and @sec-x as #links. Its notices come first; each line is a line of the .qmd. Never throws.
 */
export function readQuarto(qmd, limits) {
  const text = typeof qmd === 'string' ? qmd : '';
  let meter;
  try {
    meter = workMeter(limits);
  } catch {
    return readMarkdown(text, limits);
  }
  let pass;
  try {
    pass = quartoToMarkdown(text, meter);
  } catch {
    return readMarkdown(text, workMeter(meter.limits));
  }
  const read = readMarkdown(pass.markdown, meter);
  let blocks = read.blocks;
  try {
    const placed = placeCells(blocks, pass.cells, meter);
    if (validate({ blocks: placed }).ok) blocks = placed;
  } catch {
    // the cells as the parse read them
  }
  return { ...read, blocks, notices: [...pass.notices, ...read.notices] };
}
