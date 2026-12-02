// SPDX-License-Identifier: Apache-2.0
// Logseq and Roam pages, read by the Markdown import. Such a page is an outline, every paragraph a
// "- " bullet; one pass writes Markdown the import already reads. Leading key:: lines are its keys
// (title, tags and alias:: as aliases, lists). A top-level bullet is a paragraph, its nested bullets a
// list under it; "- # words" or heading:: true a heading, its nested bullets read as top-level ones;
// TODO, DOING, NOW, LATER and DONE (Roam's {{[[TODO]]}} too) checklist items; a fence in a bullet the
// fence. id:: uuid on a paragraph or heading is its block id (` ^uuid`) and ((uuid)) a #uuid link
// showing its first words: words alone when the block is a list item, as written when it is on
// another page. #[[Long page]] is [[Long page]]; [[Page]] and #Page stay, for the Obsidian rules.
// collapsed:: lines go, other block properties stay as text. Each line keeps its source line.

const BULLET = /^([ \t]*)-(?:[ \t]+(.*))?$/;
const PROP = /^([A-Za-z][\w-]*)::(?:[ \t]+(.*))?$/;
const FENCE = /^(`{3,}|~{3,})/;
const TASK = /^(?:(TODO|DOING|NOW|LATER|DONE)[ \t]+|\{\{\[\[(TODO|DONE)\]\]\}\}[ \t]*)/;
const HEADING = /^(#{1,6})[ \t]+(.*)$/;
const ANCHOR = /^[A-Za-z0-9-]+$/;
const INLINE = /(`[^`\n]*`)|#\[\[([^[\]\n]+)\]\]|\(\(([A-Za-z0-9_-]{6,64})\)\)/g;
const MARKER = /^[ \t]*-[ \t]+#{1,6}[ \t]|^[ \t]*(?:-[ \t]+)?[A-Za-z][\w-]*::(?:[ \t]|$)|\(\([A-Za-z0-9_-]{6,64}\)\)|#\[\[/m;
// How many words of a block a ((ref)) to it shows.
const REF_WORDS = 6;

// A line's leading columns, a tab as four.
const columns = (s) => {
  let n = 0;
  for (const c of s) n += c === '\t' ? 4 - (n % 4) : 1;
  return n;
};

// `line` with up to `cols` leading columns of space taken off.
function dedent(line, cols) {
  let n = 0;
  let i = 0;
  while (i < line.length && n < cols && (line[i] === ' ' || line[i] === '\t')) n += line[i++] === '\t' ? 4 - (n % 4) : 1;
  return line.slice(i);
}

/**
 * Whether `text` reads as a Logseq or Roam page: key:: lines lead it, or every unindented line is a
 * "- " bullet and some line has an outliner's mark (a "- # heading" bullet, a key:: property, a
 * ((ref)) or a #[[tag]]). A plain Markdown list has none of these, so it stays a list.
 */
export function isOutliner(text) {
  const lines = (typeof text === 'string' ? text : '').split(/\r\n|\r|\n/).filter((l) => l.trim() !== '');
  if (!lines.length) return false;
  if (PROP.test(lines[0])) return true;
  return lines.every((l) => /^[ \t]/.test(l) || BULLET.test(l)) && MARKER.test(text);
}

// A list value (tags:: a, [[b c]], #d) as its names.
const names = (v) => [...v.matchAll(/\s*(?:#?\[\[([^\]]*)\]\]|([^,]+))/g)].map((m) => (m[1] ?? m[2] ?? '').trim().replace(/^#/, '')).filter(Boolean);

// The page properties: title, tags as a list, alias as aliases, any other key its text.
function addKey(keys, key, value) {
  const k = key.toLowerCase();
  if (k === 'collapsed') return;
  if (k === 'tags' || k === 'alias') keys[k === 'alias' ? 'aliases' : 'tags'] = names(value);
  else keys[k === 'title' ? 'title' : key] = value.trim();
}

// The outline as a tree: each bullet { lines: [{ text, from }], children, cols }; text before any
// bullet as raw nodes. A fence in a bullet keeps its lines, blank ones too, until it closes.
function outline(lines, start) {
  const root = { children: [], cols: -1 };
  const stack = [root];
  let node = null;
  let fence = null;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (fence && node) {
      const body = dedent(line, node.cols + 2);
      node.lines.push({ text: body, from: i + 1, code: true });
      if (body.trimStart().startsWith(fence) && body.trim().replace(/^[`~]+/, '') === '') fence = null;
      continue;
    }
    const b = BULLET.exec(line);
    if (b) {
      const cols = columns(b[1]);
      while (stack.length > 1 && stack.at(-1).cols >= cols) stack.pop();
      node = { lines: [{ text: b[2] ?? '', from: i + 1 }], children: [], cols };
      stack.at(-1).children.push(node);
      stack.push(node);
    } else if (line.trim() === '') {
      if (node?.raw) node = null;
      continue;
    } else if (node?.raw) {
      node.lines.push({ text: line, from: i + 1 });
      continue;
    } else if (!node || !/^[ \t]/.test(line)) {
      // Text before any bullet, or unindented between them: kept as written, one block per run of lines.
      node = { raw: true, lines: [{ text: line, from: i + 1 }], children: [], cols: 0 };
      root.children.push(node);
      stack.length = 1;
      continue;
    } else node.lines.push({ text: dedent(line, node.cols + 2), from: i + 1 });
    const open = FENCE.exec(node.lines.at(-1).text.trimStart());
    if (open) {
      node.lines.at(-1).code = true;
      fence = open[1];
    }
  }
  return root.children;
}

// A bullet's own reading: its id, heading level (0 for none), task mark, and its lines with the
// id::, heading:: and collapsed:: lines taken off.
function read(node, sections) {
  const out = { lines: [], id: undefined, heading: 0, task: null, code: false };
  node.lines.forEach((l, i) => {
    const p = i > 0 && !l.code ? PROP.exec(l.text) : null;
    const key = p?.[1].toLowerCase();
    if (key === 'id') out.id = (p[2] ?? '').trim();
    else if (key === 'heading') out.heading = /^[1-6]$/.test((p[2] ?? '').trim()) ? Number(p[2].trim()) : p[2]?.trim() === 'true' ? Math.min(6, sections + 1) : 0;
    else if (key !== 'collapsed') out.lines.push({ ...l });
    if (l.code) out.code = true;
  });
  const first = out.lines[0];
  if (!first || node.raw) return out;
  const t = TASK.exec(first.text);
  if (t) {
    out.task = (t[1] ?? t[2]) === 'DONE' ? '[x]' : '[ ]';
    first.text = first.text.slice(t[0].length);
  }
  const h = HEADING.exec(first.text);
  if (h && !out.task) {
    out.heading ||= h[1].length;
    first.text = h[2];
  }
  return out;
}

// A block's first words, as a ((ref)) to it shows them: its text with no markup.
function words(node) {
  const first = node.lines.find((l) => !l.code)?.text ?? '';
  const plain = first.replace(TASK, '').replace(/^#{1,6}[ \t]+/, '').replace(/\(\([^)]*\)\)|[[\]*_`~#^=]/g, ' ').trim().split(/\s+/).filter(Boolean);
  return plain.slice(0, REF_WORDS).join(' ') + (plain.length > REF_WORDS ? '…' : '');
}

/**
 * A Logseq or Roam page as { markdown, from, keys, lines }: Markdown the import reads, the source
 * line (from 1) of each of its lines, the leading page properties (null when none) and how many
 * lines they took.
 */
export function outlinerToMarkdown(text) {
  const lines = (typeof text === 'string' ? text : '').split(/\r\n|\r|\n/);
  const keys = {};
  let start = 0;
  for (let p; start < lines.length && (p = PROP.exec(lines[start])); start++) addKey(keys, p[1], p[2] ?? '');
  const nodes = outline(lines, start);
  // Logseq's older pages hold their properties in a first bullet of property lines alone.
  const head = nodes[0];
  if (!start && head && !head.raw && !head.children.length && head.lines.every((l) => PROP.test(l.text))) {
    for (const l of head.lines) {
      const p = PROP.exec(l.text);
      addKey(keys, p[1], p[2] ?? '');
    }
    nodes.shift();
  }
  const out = [];
  const byId = new Map();
  const placed = new Set();
  const push = (s, from, code = false) => out.push({ s, from, code });
  const gap = () => out.length && out.at(-1).s !== '' && push('', out.at(-1).from);
  const index = (list) => list.forEach((n) => (n.lines.some((l) => /^id::/i.test(l.text)) && byId.set(read(n, 0).id, n), index(n.children)));
  index(nodes);

  // Nodes as list items, `pad` columns in.
  const list = (items, pad) => {
    for (const n of items) {
      const r = read(n, 0);
      const mark = `${' '.repeat(pad)}- ${r.task ? `${r.task} ` : ''}`;
      r.lines.forEach((l, i) => push(i ? (l.text === '' ? '' : `${' '.repeat(pad + 2)}${l.text}`) : `${mark}${l.code ? `\n${' '.repeat(pad + 2)}` : ''}${l.text}`, l.from, l.code));
      if (!r.lines.length) push(mark.trimEnd(), n.lines[0].from);
      list(n.children, pad + 2);
    }
  };
  const top = (items, sections) => {
    for (let i = 0; i < items.length; i++) {
      const n = items[i];
      const r = read(n, sections);
      if (n.raw) {
        for (const l of r.lines) push(l.text, l.from);
        gap();
        continue;
      }
      if (r.task) {
        gap();
        let j = i;
        for (; j < items.length && !items[j].raw && read(items[j], sections).task; j++);
        list(items.slice(i, j), 0);
        i = j - 1;
        gap();
        continue;
      }
      if (!r.lines.length || (r.lines.length === 1 && r.lines[0].text.trim() === '')) {
        if (n.children.length) top(n.children, sections);
        continue;
      }
      const anchor = r.id && ANCHOR.test(r.id) && !r.code && !placed.has(r.id) ? r.id : undefined;
      if (anchor) placed.add(anchor);
      gap();
      if (r.heading) {
        const [first, ...rest] = r.lines;
        push(`${'#'.repeat(r.heading)} ${first.text}${anchor ? ` ^${anchor}` : ''}`, first.from);
        gap();
        for (const l of rest) push(l.text, l.from, l.code);
        gap();
        top(n.children, sections + 1);
        continue;
      }
      r.lines.forEach((l, k) => push(`${l.text}${anchor && k === r.lines.length - 1 ? ` ^${anchor}` : ''}`, l.from, l.code));
      gap();
      if (n.children.length) {
        list(n.children, 0);
        gap();
      }
    }
  };
  top(nodes, 0);

  // ((ref)) and #[[tag]] in the text, never in code.
  const link = (m, ticks, tag, ref) => {
    if (ticks) return m;
    if (tag !== undefined) return `[[${tag}]]`;
    const target = byId.get(ref);
    if (!target) return m;
    const shown = (words(target) || ref).replace(/[[\]\\]/g, '\\$&');
    return placed.has(ref) ? `[${shown}](#${ref})` : shown;
  };
  const markdown = [];
  const from = [];
  for (const o of out) {
    const s = o.code ? o.s : o.s.replace(INLINE, link);
    for (const part of s.split('\n')) {
      markdown.push(part);
      from.push(o.from);
    }
  }
  return { markdown: `${markdown.join('\n')}\n`, from, keys: Object.keys(keys).length ? keys : null, lines: start };
}
