// SPDX-License-Identifier: Apache-2.0
// readOutliner: a Logseq or Roam Markdown page as readMarkdown reads a note. An outliner writes
// every block as a "- " bullet, so read as plain Markdown a page is one deep list. Here the page is
// first written as ordinary Markdown, then read by readMarkdown:
//   key:: value lines leading the page    title, meta.tags, meta.aliases and the other keys as meta
//   (or a first bullet of only those)
//   a top-level bullet                    a paragraph; # text or heading:: true (or a number) a heading
//   its nested bullets                    a list under it (a heading's are read as top-level bullets)
//   a bullet that opens a ``` fence       a code block
//   TODO, DOING, NOW, LATER / DONE        a checklist item, open / checked (Roam's {{[[TODO]]}} too)
//   id:: uuid                             the block's id, on a paragraph or heading
//   ((uuid))                              a #uuid link worded with that block's first words
//   #[[Long page]]                        a tag when its name is one (#Long-page), else [[Long page]]
//   collapsed:: and other bullet keys     dropped
// [[Page]] and #tag are left for readMarkdown, which reads them as Obsidian notes' wikilinks and tags.
import { readMarkdown } from './heading-attrs.js';
import { isTagName } from './util.js';

const PROP = /^([A-Za-z][\w-]*)::(?:[ \t]+(.*))?$/;
const BULLET = /^([ \t]*)-(?:[ \t]+(.*))?$/;
const FENCE = /^(`{3,}|~{3,})/;
const TASK = /^(?:(TODO|DOING|NOW|LATER|DONE)|\{\{\[\[(TODO|DONE)\]\]\}\})[ \t]+/;
const REF = /\(\(([0-9A-Za-z-]+)\)\)/g;

const lines = (text) => (typeof text === 'string' ? text : '').split(/\r\n?|\n/);
const widthOf = (s) => [...s].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0);
// The fence a trimmed line opens (```js, not ```inline``` code), else null.
const opens = (t) => {
  const f = FENCE.exec(t)?.[1];
  return f && !(f[0] === '`' && t.slice(f.length).includes('`')) ? f : null;
};
// The open fence after trimmed line `t`: closed by a run of its mark at least as long, else kept; or the one `t` opens.
const step = (fence, t) => (fence ? (t.startsWith(fence) && t.replaceAll(fence[0], '') === '' ? null : fence) : opens(t));

/** True when `text` reads as an outliner page: key:: lines lead it, or most lines are bullets with a Logseq or Roam mark (a key:: line, a tab-indented bullet, a ((ref)), #[[ or {{[[TODO]]}}). */
export function looksLikeOutliner(text) {
  const filled = lines(text).filter((l) => l.trim() !== '');
  if (!filled.length) return false;
  if (PROP.test(filled[0])) return true;
  const bullets = filled.filter((l) => BULLET.test(l)).length;
  const props = filled.filter((l) => /^[ \t]+[A-Za-z][\w-]*::(?:[ \t]|$)/.test(l)).length;
  const marked = props > 0 || filled.some((l) => /^\t+- |\(\([0-9A-Za-z-]{6,}\)\)|#\[\[|\{\{\[\[(?:TODO|DONE)\]\]\}\}/.test(l));
  return marked && bullets >= 2 && (bullets + props) * 4 >= filled.length * 3;
}

// `line` with up to `cols` columns of its leading space taken off (a tab is 4).
function strip(line, cols) {
  let i = 0;
  for (let n = 0; i < line.length && n < cols && (line[i] === ' ' || line[i] === '\t'); i++) n += line[i] === '\t' ? 4 : 1;
  return line.slice(i);
}

// The page as { props, loose, bullets }: its leading key:: lines, the lines before its first bullet, and its bullet tree.
function parse(all) {
  const props = [];
  let i = 0;
  for (; i < all.length && (all[i].trim() === '' || PROP.test(all[i])); i++) if (all[i].trim() !== '') props.push({ text: all[i], line: i + 1 });
  const root = { width: -1, rows: [], children: [] };
  const stack = [root];
  const loose = [];
  let fence = null;
  for (; i < all.length; i++) {
    const m = fence ? null : BULLET.exec(all[i]);
    if (m) {
      const width = widthOf(m[1]);
      while (stack.length > 1 && stack.at(-1).width >= width) stack.pop();
      const node = { width, rows: [{ text: m[2] ?? '', line: i + 1 }], children: [] };
      stack.at(-1).children.push(node);
      stack.push(node);
      fence = opens(node.rows[0].text.trim());
    } else if (stack.length === 1) loose.push({ text: all[i], line: i + 1 });
    else {
      const node = stack.at(-1);
      const text = strip(all[i], node.width + 2);
      fence = step(fence, text.trim());
      node.rows.push({ text, line: i + 1 });
    }
  }
  return { props, loose, bullets: root.children };
}

// A bullet's rows as { body, props }: its key:: lines outside code fences are props, and its blank rows outside them go.
function split(node) {
  const body = [];
  const props = {};
  let fence = null;
  for (const row of node.rows) {
    const t = row.text.trim();
    const m = fence ? null : PROP.exec(t);
    if (m) props[m[1].toLowerCase()] = (m[2] ?? '').trim();
    else if (fence || t !== '') body.push(row);
    if (!m) fence = step(fence, t);
  }
  return { body, props };
}

const listOf = (value) => value.split(',').map((v) => v.trim().replace(/^#?\[\[(.*)\]\]$/, '$1').replace(/^#/, '')).filter(Boolean);

// The page keys as the doc's title and meta keys: title, tags and aliases as lists, the rest as written.
function keysOf(rows) {
  const keys = {};
  for (const { text } of rows) {
    const [, name, value = ''] = PROP.exec(text.trim());
    const key = name.toLowerCase();
    if (value.trim() === '' || key === 'collapsed' || key === 'id') continue;
    if (key === 'tags' || key === 'alias' || key === 'aliases') keys[key === 'tags' ? 'tags' : 'aliases'] = listOf(value);
    else keys[key] = value.trim();
  }
  return keys;
}

/**
 * An outliner page (Logseq or Roam Markdown) as readMarkdown's { blocks, notices, work, front }: the page written as
 * Markdown by the rules at the top of this file, then read; each notice's line is the page's own. Its
 * key:: lines are `front.keys`, over any front matter's. Never throws: a page it cannot outline
 * (one nested past the call stack) reads as readMarkdown reads it.
 */
export function readOutliner(text) {
  try {
    return outline(text);
  } catch {
    return readMarkdown(typeof text === 'string' ? text : '');
  }
}

function outline(text) {
  const all = lines(text);
  const parsed = parse(all);
  let { props, bullets } = parsed;
  // Logseq's pre-block: a first bullet of only key:: lines is the page's keys.
  const first = bullets[0];
  if (!props.length && !parsed.loose.some((r) => r.text.trim() !== '') && first && !first.children.length && first.rows.every((r) => r.text.trim() === '' || PROP.test(r.text.trim()))) {
    props = first.rows.filter((r) => r.text.trim() !== '').map((r) => ({ text: r.text.trim(), line: r.line }));
    bullets = bullets.slice(1);
  }
  const keys = keysOf(props);
  const headingOf = (head, p) => /^(#{1,6})[ \t]/.exec(head)?.[1].length ?? (p.heading === undefined || p.heading === 'false' ? 0 : Math.min(6, Math.max(1, Number(p.heading) || 2)));
  // What each id names: its block's first words, and whether that block is a paragraph or heading that keeps the id.
  const targets = new Map();
  const scan = (node, top) => {
    const { body, props: p } = split(node);
    const head = body[0]?.text ?? '';
    const words = head.replace(TASK, '').replace(/^#{1,6}[ \t]+/, '').replace(REF, '').replace(/[[\]*_`<>]/g, '').trim().split(/\s+/).filter(Boolean);
    if (p.id) targets.set(p.id, { words: words.length > 8 ? `${words.slice(0, 8).join(' ')}…` : words.join(' '), kept: top && words.length > 0 && !TASK.test(head) && !opens(head.trim()) });
    for (const c of node.children) scan(c, top && headingOf(head, p) > 0);
  };
  for (const b of bullets) scan(b, true);
  const inline = (s) =>
    s
      .split(/(`+[^`]*`+)/)
      .map((part, i) =>
        i % 2
          ? part
          : part
              .replace(/#\[\[([^[\]\n]+)\]\]/g, (_, name) => (isTagName(name) ? `#${name}` : `[[${name}]]`))
              .replace(REF, (whole, id) => {
                const t = targets.get(id);
                if (!t || !t.words) return whole;
                const words = t.words.replace(/[\\[\]]/g, '\\$&');
                return t.kept ? `[${words}](#${id})` : words;
              }),
      )
      .join('');
  const out = [];
  const emit = (line, at) => out.push({ text: line, line: at });
  const gap = (at) => {
    if (out.length && out.at(-1).text !== '') emit('', at);
  };
  // Body rows as lines: `lead` before the first, `pad` before the rest; text outside code fences through inline, `tail` after the last.
  const rowsOut = (rows, lead, pad, tail = '') => {
    let fence = null;
    rows.forEach((row, i) => {
      const was = fence;
      fence = step(fence, row.text.trim());
      const code = was || fence;
      emit(`${i ? pad : lead}${code ? row.text : inline(row.text)}${i === rows.length - 1 && !code ? tail : ''}`, row.line);
    });
  };
  // A bullet as a list item `indent` spaces in, `mark` its list marker; its children nested under it.
  const item = (node, indent, mark) => {
    const { body } = split(node);
    const pad = ' '.repeat(indent);
    const head = body[0]?.text ?? '';
    const task = TASK.exec(head);
    const box = task ? `[${(task[1] ?? task[2]) === 'DONE' ? 'x' : ' '}] ` : '';
    const rows = body.length ? [{ ...body[0], text: task ? head.slice(task[0].length) : head.replace(/^#{1,6}[ \t]+/, '') }, ...body.slice(1)] : [{ text: '', line: node.rows[0].line }];
    rowsOut(rows, `${pad}${mark} ${box}`, `${pad}  `);
    for (const c of node.children) item(c, indent + 2, '-');
  };
  // A top-level bullet: a checklist item, a heading (its children read as top-level), code or a paragraph with its children as a list.
  // Checklist items run together as one * list; a - list under a paragraph is never joined to it.
  let tasks = false;
  const block = (node) => {
    const { body, props: p } = split(node);
    const head = body[0]?.text ?? '';
    const tail = p.id && targets.get(p.id)?.kept ? ` ^${p.id}` : '';
    const was = tasks;
    tasks = TASK.test(head);
    if (tasks) {
      if (!was) gap(node.rows[0].line);
      return item(node, 0, '*');
    }
    gap(node.rows[0].line);
    const level = body.length ? headingOf(head, p) : 0;
    if (level) {
      rowsOut([{ ...body[0], text: head.replace(/^#{1,6}[ \t]+/, '') }], `${'#'.repeat(level)} `, '', tail);
      rowsOut(body.slice(1), '', '');
      for (const c of node.children) block(c);
      return;
    }
    rowsOut(body, '', '', tail);
    if (!node.children.length) return;
    gap(node.rows[0].line);
    for (const c of node.children) item(c, 0, '-');
  };
  for (const row of parsed.loose) emit(row.text, row.line);
  for (const b of bullets) block(b);
  const from = out.map((o) => o.line);
  const read = readMarkdown(out.map((o) => o.text).join('\n'));
  const back = (n) => {
    if (typeof n.line !== 'number' || from[n.line - 1] === undefined) return n;
    const line = from[n.line - 1];
    const last = typeof n.lines === 'number' ? from[Math.min(n.line + n.lines - 2, from.length - 1)] : undefined;
    return last >= line ? { ...n, line, lines: last - line + 1 } : { ...n, line };
  };
  const front = props.length ? { lines: props.at(-1).line, keys: { ...(read.front?.keys ?? {}), ...keys } } : read.front;
  return { ...read, notices: read.notices.map(back), ...(front ? { front } : {}) };
}
