// SPDX-License-Identifier: Apache-2.0
// publish --to gitbook: each doc's page in a GitBook space synced from git: GitHub-flavoured Markdown with
// GitBook's blocks, the forms liquid-import.js reads back, and SUMMARY.md, the space's table of contents.
//   a callout             {% hint style="info|warning|danger|success" %} … {% endhint %}, its title a bold line
//   tabs and code tabs    {% tabs %}{% tab title="…" %} … {% endtab %}…{% endtabs %}
//   an expandable         <details><summary>…</summary> … </details>
// GitBook reads {% and {{ anywhere in a page's text, so gitbookText escapes each one the doc's words hold.

import crypto from 'node:crypto';
import path from 'node:path';
import { toMarkdown } from '@portable-doc/text';
import { docsifyPage } from './publish-docsify.js';

/** A doc's page: <id>.md, and a folder's index doc as its README.md (the folder's own page; the top one is the space's). */
export const gitbookPage = docsifyPage;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const asList = (v) => (Array.isArray(v) ? v : []);
const isIndex = (n) => n.folder === undefined && /^index$/i.test(n.id.split('/').pop());
const STYLES = { success: 'success', warning: 'warning', danger: 'danger', loss: 'danger' };
const html = (s) => s.replace(/[&<>"{}]/g, (c) => `&#${c.charCodeAt(0)};`);
// A tag's title="…" on one line: GitBook's tags have no escape for " and end at the first %}.
const attr = (s) => `"${s.replace(/\s+/g, ' ').trim().replace(/"/g, "'").replace(/\{(?=[{%])|%(?=\})/g, '$& ')}"`;
const words = (s) => s.replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>|~!&{}]/g, '\\$&');
const text = (value, marks) => [{ type: 'text', value, ...(marks ? { marks } : {}) }];

/** A page path as an address from page `from` (#anchor kept): ./ or ../ first, each part encoded. */
export function gitbookHref(from, to, anchor = '') {
  const rel = path.posix.relative(path.posix.dirname(from), to);
  return `${(rel.startsWith('../') ? rel : `./${rel}`).split('/').map((s) => (s === '.' || s === '..' ? s : encodeURIComponent(s))).join('/')}${anchor}`;
}

/** Markdown the writer wrote with each {% and {{ outside code escaped, so GitBook shows it as words. */
export function gitbookText(md) {
  let fence = '';
  return md
    .split('\n')
    .map((line) => {
      const f = /^[ \t>]*(`{3,})/.exec(line)?.[1];
      if (fence !== '') {
        if (f !== undefined && f.length >= fence.length && /^[ \t>]*`+\s*$/.test(line)) fence = '';
        return line;
      }
      if (f !== undefined) return (fence = f), line;
      return escapeBraces(line);
    })
    .join('\n');
}

// A line with each { before { or % escaped outside its inline code spans. A span is a run of backticks with the
// first later run of the same length, the longest such opener first, read left to right. Runs and their lengths
// are indexed once, and a length with no run left is dropped, so a long run with no closer is not read again for
// each shorter opener and each start inside it.
function escapeBraces(line) {
  if (!line.includes('{')) return line;
  const ends = [];
  const byLength = new Map();
  for (let i = 0; i < line.length; ) {
    if (line[i] !== '`') {
      i++;
      continue;
    }
    const start = i;
    while (i < line.length && line[i] === '`') i++;
    if (!byLength.has(i - start)) byLength.set(i - start, { at: [], next: 0 });
    byLength.get(i - start).at.push(ends.length);
    ends.push(i);
  }
  // The lengths some run after the one being read still has, shortest first.
  const lengths = [...byLength.keys()].sort((a, b) => a - b);
  let out = '';
  let from = 0;
  let r = 0;
  for (let p = 0; p < line.length; ) {
    if (line[p] === '{') {
      if (line[p + 1] === '{' || line[p + 1] === '%') {
        out += `${line.slice(from, p)}\\`;
        from = p;
      }
      p++;
      continue;
    }
    if (line[p] !== '`') {
      p++;
      continue;
    }
    // p starts run r: a span ends at the first later run of the longest opener's length that has one.
    while (ends[r] <= p) r++;
    let k = -1;
    for (let lo = 0, hi = lengths.length - 1; lo <= hi; ) {
      const mid = (lo + hi) >> 1;
      if (lengths[mid] <= ends[r] - p) (k = mid), (lo = mid + 1);
      else hi = mid - 1;
    }
    let close = -1;
    for (; k >= 0 && close < 0; k--) {
      const of = byLength.get(lengths[k]);
      while (of.next < of.at.length && of.at[of.next] <= r) of.next++;
      if (of.next < of.at.length) close = of.at[of.next];
      else lengths.splice(k, 1);
    }
    // No opener from p closes, so none from a later tick of its run does: each has the same runs after it.
    p = close < 0 ? ends[r] : ends[close];
  }
  return out + line.slice(from);
}

// Text less its trailing line ends, read back from the end, so a long inner run of them is not read again from each.
function trimLineEnds(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
}

/** Blocks as a GitBook page's Markdown: callouts, tabs and expandables in GitBook's forms, at any depth. */
export function gitbookMarkdown(blocks) {
  const out = lineWriter();
  writeMarkdown(blocks, out, false);
  return out.done();
}

// Text written line by line, each line built once. A block in a list item or quote has its lines after its first
// put under the item's pad, and an empty one under the pad less its trailing white space. So each depth's pads, as
// one prefix for a line with words and one for an empty line, are joined once when the block opens, not put on its
// lines again at each depth.
function lineWriter() {
  const lines = [];
  let line = '';
  let at = 0;
  // Open blocks, outermost first: the line each opened on, its pad, and the prefixes of all pads to it.
  const open = [];
  // How many open blocks the line being written started inside (those it is under the pads of).
  let under = 0;
  const end = (s) => (under === 0 ? s : s === '' ? open[under - 1].empty : open[under - 1].full + s);
  return {
    text(s) {
      let from = 0;
      for (let nl = s.indexOf('\n'); nl !== -1; nl = s.indexOf('\n', from)) {
        lines.push(end(line + s.slice(from, nl)));
        line = '';
        at++;
        under = open.length;
        from = nl + 1;
      }
      line += s.slice(from);
    },
    open(pad) {
      const up = open.at(-1) ?? { full: '', empty: '' };
      const cut = pad.trimEnd();
      open.push({ at, pad, full: up.full + pad, empty: cut === '' ? up.empty : up.full + cut });
    },
    // A block closing on a line it did not open on puts its pad on what of that line it holds.
    close() {
      const block = open.pop();
      if (block.at < at) line = line === '' ? block.pad.trimEnd() : block.pad + line;
      under = Math.min(under, open.length);
    },
    done() {
      lines.push(end(line));
      return lines.join('\n');
    },
  };
}

// Blocks' Markdown to `out`: the writer's Markdown, each callout, tabs, code tabs or expandable (at any depth in it)
// written in its place in GitBook's form, under its list item's or quote's pad. `trim` leaves off its trailing line ends.
function writeMarkdown(blocks, out, trim) {
  const mark = `gitbook${crypto.randomBytes(8).toString('hex')}x`;
  const held = [];
  const swap = (v) => {
    if (Array.isArray(v)) return v.map(swap);
    if (!isMap(v)) return v;
    if (['callout', 'tabs', 'code-tabs', 'expandable'].includes(v.type)) return { type: 'paragraph', content: text(`${mark}${held.push(v) - 1}`) };
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]));
  };
  const md = gitbookText(toMarkdown({ blocks: swap(blocks) }));
  let from = 0;
  for (const m of md.matchAll(new RegExp(`^([ \\t>]*(?:(?:[-*+]|\\d{1,9}[.)])[ \\t]+)?)${mark}(\\d+)[ \\t]*$`, 'gm'))) {
    const [all, lead, i] = m;
    out.text(md.slice(from, m.index) + lead);
    out.open(lead.replace(/[-*+]|(?<!\d)\d+[.)]/g, (s) => ' '.repeat(s.length)));
    writeBlock(held[Number(i)], out);
    out.close();
    from = m.index + all.length;
  }
  out.text(trim ? trimLineEnds(md.slice(from)) : md.slice(from));
}

function writeBlock(b, out) {
  const body = (list) => writeMarkdown(list, out, true);
  if (b.type === 'callout') {
    const title = typeof b.title === 'string' && b.title.trim() !== '' ? [{ type: 'paragraph', content: text(b.title.trim(), [{ type: 'strong' }]) }] : [];
    const own = asList(b.content).length ? [{ type: 'paragraph', content: b.content }] : [];
    out.text(`{% hint style="${STYLES[b.tone] ?? 'info'}" %}\n`);
    body([...title, ...own, ...asList(isMap(b.slots) ? b.slots.body : [])]);
    out.text('\n{% endhint %}');
    return;
  }
  if (b.type === 'expandable') {
    const summary = html(typeof b.summary === 'string' ? b.summary.replace(/\s+/g, ' ').trim() : '');
    out.text(`<details${b.open === true ? ' open' : ''}>\n<summary>${summary}</summary>\n\n`);
    body(asList(b.blocks ?? b.children));
    out.text('\n\n</details>');
    return;
  }
  out.text('{% tabs %}\n');
  asList(b.tabs)
    .filter(isMap)
    .forEach((t, k) => {
      const code = typeof t.value === 'string' ? t.value : typeof t.code === 'string' ? t.code : '';
      const inner = b.type === 'code-tabs' ? [{ type: 'code', lang: t.language, value: code }] : asList(t.blocks);
      out.text(`${k === 0 ? '' : '\n\n'}{% tab title=${attr(typeof t.label === 'string' ? t.label : '')} %}\n`);
      body(inner);
      out.text('\n{% endtab %}');
    });
  out.text('\n{% endtabs %}');
}

/** A doc's page: its title as the # heading GitBook names the page by (unless it opens with one), then its blocks. */
export const gitbookDoc = (blocks, title) =>
  gitbookMarkdown(isMap(blocks[0]) && blocks[0].type === 'heading' && blocks[0].level === 1 ? blocks : [{ type: 'heading', level: 1, content: text(title) }, ...blocks]);

/**
 * SUMMARY.md from the outline (navTree): a bullet link per page by its title, the top index doc first; a folder
 * with an index doc is that page with the folder's other pages nested under it, one with none lists them in its place.
 */
export function gitbookSummary(nav) {
  const link = (n, pad) => `${pad}* [${words(n.title)}](${gitbookPage(n.id).split('/').map(encodeURIComponent).join('/')})\n`;
  const walk = (items, pad) =>
    [...items.filter(isIndex), ...items.filter((n) => !isIndex(n))]
      .map((n) => {
        if (n.folder === undefined) return link(n, pad);
        const index = n.items.find(isIndex);
        return index ? link(index, pad) + walk(n.items.filter((x) => x !== index), `${pad}  `) : walk(n.items, pad);
      })
      .join('');
  return `# Table of contents\n\n${walk(nav, '')}`;
}
