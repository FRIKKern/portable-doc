// SPDX-License-Identifier: Apache-2.0
// publish --to starlight: each doc as an Astro Starlight page, src/content/docs/<path>.mdx, with its front matter,
// callouts as asides, tabs, code tabs, cards and steps as Starlight's components, and the sidebar as a snippet.

import crypto from 'node:crypto';
import { toMarkdown } from '@portable-doc/text';
import { mdxAttr, mdxCode, mdxText } from './mdx-text.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const asList = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : '');
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
// A front matter string: JSON is YAML, but YAML refuses the C1 controls, DEL and U+FFFE/U+FFFF JSON leaves as they
// are, which would stop the whole site's build; those are written as \u escapes.
const yamlString = (s) => JSON.stringify(s).replace(/[\x7f-\x9f\ufffe\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const isIndex = (id) => /^index$/i.test(id.split('/').pop());

/** A doc's page in the site folder. */
export const starlightPage = (id) => `src/content/docs/${id}.mdx`;

// A doc's slug as Starlight makes it: its path lowercased, spaces as -, an index doc as its folder's.
const slugOf = (id) => {
  const parts = id.split('/');
  if (isIndex(id)) parts.pop();
  return parts.map((p) => p.toLowerCase().replace(/\s+/g, '-')).join('/');
};

/** A doc's route on the site: /guide/setup/, an index doc as its folder, /guide/ (the top's as /). */
export function starlightRoute(id) {
  const slug = slugOf(id);
  return slug === '' ? '/' : `/${slug.split('/').map(encodeURIComponent).join('/')}/`;
}

/** The sidebar for astro.config.mjs's starlight({ sidebar }), from the nav tree: a page as { label, slug }, a folder as a group. */
export function starlightSidebar(nav) {
  const items = (list) => list.map((n) => (n.folder === undefined ? (slugOf(n.id) === '' ? { label: n.title, link: '/' } : { label: n.title, slug: slugOf(n.id) }) : { label: n.folder, items: items(n.items) }));
  return `${JSON.stringify(items(nav), null, 2)}\n`;
}

// Each tone (and the aliases the text package reads) as Starlight's aside type; any other is a note.
const ASIDES = { success: 'tip', tip: 'tip', warning: 'caution', warn: 'caution', danger: 'danger', loss: 'danger', caution: 'danger', error: 'danger' };
const attr = mdxAttr;
const COMPONENTS = new Set(['callout', 'tabs', 'code-tabs', 'cards', 'steps']);
const isCode = (m) => m === 'code' || (isMap(m) && m.type === 'code');
// Text with a code mark is written as an inline <code> element (mdxCode), not a code span. Every other string of the doc,
// and every key, is escaped; in a fence the writer made it is put back as it was. (An allow list of which strings are
// words missed table cells, alt text and stats.)
const isCodeText = (node) => node.type === 'text' && typeof node.value === 'string' && asList(node.marks).some(isCode);
// A line break as \n: MDX ends a line at a lone \r too, so one would end a fence the page reads as still open.
const lf = (s) => s.replace(/\r\n?/g, '\n');

/**
 * Whether publish --to starlight (or vitepress) copies the file at `rel` beside the pages: only an image file by its
 * ending. An allow list, as a block list missed endings Astro also builds as pages (.mkd, .mdown, .mdwn and more).
 */
export const starlightAsset = (rel) => /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?|apng)$/i.test(rel);

const FENCE_CLOSE = /^[ >]*(`+)\s*$/;

/**
 * The page's Markdown with each escaped character's token (`key` and a to d for { } < >) written back: as it was in the
 * body of a fence, where MDX reads none of it as code, else as mdxText writes it. A fence is a line of 3 or more
 * backticks and no other (a fence the writer made: a doc's own backticks are escaped, and a code span holds more than
 * its backticks) up to a line of as many backticks or more; a token anywhere else is escaped, a fence missed included.
 */
function unkeyed(markdown, key) {
  const token = new RegExp(`${key}([abcd])`, 'g');
  let fence = 0;
  return markdown
    .split('\n')
    .map((line) => {
      // A close is a line of [ >], then fence or more backticks, then spaces: one regex for all, not one made per line.
      const close = fence > 0 ? FENCE_CLOSE.exec(line) : null;
      const inBody = fence > 0 && !(close !== null && close[1].length >= fence);
      if (fence > 0 && !inBody) fence = 0;
      else if (fence === 0) fence = /^[ >]*(`{3,})[^`]*$/.exec(line)?.[1].length ?? 0;
      return line.replace(token, (m, c) => {
        const ch = '{}<>'['abcd'.indexOf(c)];
        return inBody ? ch : mdxText(ch);
      });
    })
    .join('\n');
}

// A component's text is kept as a tree, and written out once, for the page (flatten): copied into each component
// around it, a component n deep was copied and split n times. Its pieces are strings and refs, a ref being another
// tree put in at the start of a line, after a `lead` as the placeholder's line had it: its first line is lead + line,
// each other line rest + line (rest: the lead with all but spaces and > made spaces), an empty one rest's start.
//
// A callout needs the most colons any line of its text opens with ([ >]*:{3,} at a line start; a line starts after
// \n, \r, U+2028 or U+2029, as ^ reads it in a /m regex), so each tree keeps that without its text being read again:
// a head is the text from a line start to the next line end; for each, the colons it opens with (count, 0 under 3)
// and the colons it starts with (lc). A lead or rest put before a head changes both; a tree keeps them for its first
// line's head, its last line's, the other lines' (the most of each, as each is changed the same way) and the most
// count of the heads past a line's first, which nothing put before a line changes.
const newHead = () => ({ phase: 0, run: 0, count: 0, open: true, lc: 0 });
// Read one character (a code unit) of a head: phase 0 in the [ >] it opens with, 1 in its colons, 2 past them.
function feed(h, c) {
  if (h.open) {
    if (c === 58) h.lc++;
    else h.open = false;
  }
  if (h.phase === 0) {
    if (c === 58) {
      h.phase = 1;
      h.run = 1;
    } else if (c !== 32 && c !== 62) h.phase = 2;
  } else if (h.phase === 1) {
    if (c === 58) h.run++;
    else {
      h.phase = 2;
      h.count = h.run >= 3 ? h.run : 0;
    }
  }
}
const countOf = (h) => (h.phase === 1 ? (h.run >= 3 ? h.run : 0) : h.count);
function headOf(s) {
  const h = newHead();
  for (let i = 0; i < s.length; i++) feed(h, s.charCodeAt(i));
  return h;
}
// A head read as far as p, then a head of its own count and lc: the whole's count and lc.
const countAfter = (p, count, lc) => (p.phase === 0 ? count : p.phase === 1 ? (p.run + lc >= 3 ? p.run + lc : 0) : p.count);
const lcAfter = (p, lc) => (p.open ? p.lc + lc : p.lc);

function textTree() {
  const pieces = [];
  let some = false;
  let inner = 0;
  let lineNo = 0;
  let first = null;
  const mid = { lines: false, count: 0, lc: 0 };
  // The line being read: its first head's count and lc once read (done), and the head being read. (Whether a line is
  // empty does not matter here: an empty one's head has no colons, nor does a rest put before it.)
  let count = 0;
  let lc = 0;
  let done = false;
  let head = newHead();
  let reading = true;
  const midLine = (c, l) => {
    if (!mid.lines) Object.assign(mid, { lines: true, count: c, lc: l });
    else Object.assign(mid, { count: Math.max(mid.count, c), lc: Math.max(mid.lc, l) });
  };
  const endHead = () => {
    if (!reading) return;
    reading = false;
    if (done) inner = Math.max(inner, countOf(head));
    else {
      done = true;
      count = countOf(head);
      lc = head.lc;
    }
  };
  const endLine = () => {
    endHead();
    if (lineNo === 0) first = { count, lc };
    else midLine(count, lc);
    lineNo++;
    done = false;
    head = newHead();
    reading = true;
  };
  return {
    text(s) {
      if (s === '') return;
      some = true;
      pieces.push(s);
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c === 10) endLine();
        else if (c === 13 || c === 0x2028 || c === 0x2029) {
          endHead();
          head = newHead();
          reading = true;
        } else if (reading) feed(head, c);
      }
    },
    // A tree at a line start (nothing read of the head yet), its last line ended by what follows: a line end or the end.
    ref(tree, lead) {
      const rest = lead.replace(/[^\s>]/g, ' ');
      if (lead !== '' || !tree.empty) some = true;
      pieces.push({ tree, lead, rest, restEnd: rest.trimEnd() });
      reading = false;
      const lh = headOf(lead);
      const c0 = countAfter(lh, tree.first.count, tree.first.lc);
      if (done) inner = Math.max(inner, c0);
      else {
        done = true;
        count = c0;
        lc = lcAfter(lh, tree.first.lc);
      }
      inner = Math.max(inner, tree.inner);
      if (tree.last === null) return;
      endLine();
      reading = false;
      const rh = headOf(rest);
      if (tree.mid.lines) midLine(countAfter(rh, tree.mid.count, tree.mid.lc), lcAfter(rh, tree.mid.lc));
      done = true;
      count = countAfter(rh, tree.last.count, tree.last.lc);
      lc = lcAfter(rh, tree.last.lc);
    },
    done() {
      endHead();
      const line = { count, lc };
      return { pieces, empty: !some, first: lineNo === 0 ? line : first, last: lineNo === 0 ? null : line, mid, inner };
    },
  };
}

// The most colons a line of the tree's text opens with, 0 for none.
const colonRun = (tree) => Math.max(tree.inner, tree.first.count, tree.mid.lines ? tree.mid.count : 0, tree.last === null ? 0 : tree.last.count);

// The tree's text, each line written once. A line's prefix is the rests of the refs it is a later line of (R), or, for
// a line empty in them, R's start (Rt); what a line holds is only known as it is read, so its prefix waits (pending).
function flatten(root) {
  const out = [];
  const stack = [{ pieces: root.pieces, i: 0, R: '', Rt: '', restEnd: '' }];
  let depth = 0;
  let pending = true;
  const put = (s) => {
    if (pending) {
      out.push(stack[depth].R);
      pending = false;
    }
    out.push(s);
  };
  while (stack.length > 0) {
    const at = stack.length - 1;
    const frame = stack[at];
    if (frame.i === frame.pieces.length) {
      stack.pop();
      if (depth === at) {
        depth = at - 1;
        if (pending && frame.restEnd !== '') put(frame.restEnd);
      }
      continue;
    }
    const piece = frame.pieces[frame.i++];
    if (typeof piece === 'string') {
      let from = 0;
      for (let nl = piece.indexOf('\n'); nl !== -1; nl = piece.indexOf('\n', from)) {
        if (nl > from) put(piece.slice(from, nl));
        if (pending) out.push(stack[depth].Rt);
        out.push('\n');
        depth = at;
        pending = true;
        from = nl + 1;
      }
      if (from < piece.length) put(piece.slice(from));
    } else {
      if (piece.lead !== '') put(piece.lead);
      stack.push({ pieces: piece.tree.pieces, i: 0, R: frame.R + piece.rest, Rt: piece.restEnd !== '' ? frame.R + piece.restEnd : frame.Rt, restEnd: piece.restEnd });
    }
  }
  return out.join('');
}

/**
 * A doc's page: YAML front matter (title, meta.description, sidebar.order, meta.draft), the components' import
 * once, then its blocks as the Markdown writer writes them, each callout, tabs, code tabs, cards and steps block
 * (at any depth) as Starlight's. Every { } < > of the doc is written \{ \} \< \> (mdxText), so none of it runs as JSX or an
 * expression; only inside a fence (code, a diagram, an equation) are they as written, and code-marked text is a <code> element.
 */
export function starlightMdx(doc, title, order) {
  const meta = isMap(doc.meta) ? doc.meta : {};
  // Words and components go through the Markdown writer as tokens no doc holds, and come out as written here.
  const key = `M${crypto.randomBytes(8).toString('hex')}`;
  const esc = (s) => s.replace(/[{}<>]/g, (c) => `${key}${'abcd'['{}<>'.indexOf(c)]}`);
  const parts = [];
  const codes = [];
  const used = new Set();
  const placed = (tree) => ({ type: 'paragraph', content: [{ type: 'text', value: `${key}x${parts.push(tree) - 1}y` }] });

  // Every string and key of the doc escaped but code (isSource), and each component swapped for a placeholder paragraph.
  const walk = (node) => {
    if (typeof node === 'string') return esc(lf(node));
    if (Array.isArray(node)) return node.map(walk);
    if (!isMap(node)) return node;
    if (COMPONENTS.has(node.type)) return placed(component(node));
    // Code-marked text as a token the writer keeps as it is, its other marks (a link, bold) still on it.
    if (isCodeText(node)) return walk({ ...node, value: `${key}k${codes.push(node.value) - 1}y`, marks: asList(node.marks).filter((m) => !isCode(m)) });
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [esc(lf(k)), walk(v)]));
  };
  // Blocks as Markdown, each placeholder line replaced by its component, indented as the line was. A table cell's line
  // break is the writer's <br> (every < of the doc is a token here), written <br /> since MDX wants each tag closed.
  // The component goes in as a tree (tree.ref), not copied: copied, a component n deep was copied and split n times.
  const write = (blocks) => {
    const markdown = toMarkdown({ blocks }).trimEnd().replace(/<br>/g, '<br />');
    const tree = textTree();
    let at = 0;
    for (const m of markdown.matchAll(new RegExp(`^(.*?)${key}x(\\d+)y$`, 'gm'))) {
      tree.text(markdown.slice(at, m.index));
      tree.ref(parts[Number(m[2])], m[1]);
      at = m.index + m[0].length;
    }
    tree.text(markdown.slice(at));
    return tree.done();
  };
  const md = (blocks) => write(walk(asList(blocks)));
  const words = (s) => md([{ type: 'paragraph', content: [{ type: 'text', value: s }] }]);
  // A component's text: its strings, and each tree in it as a line of its own (`\n` before and after it).
  const joined = (pieces) => {
    const tree = textTree();
    for (const piece of pieces) {
      if (typeof piece === 'string') tree.text(piece);
      else tree.ref(piece, '');
    }
    return tree.done();
  };

  function component(b) {
    if (b.type === 'callout') {
      const content = Array.isArray(b.content) && b.content.length ? b.content : str(b.text) === '' ? [] : [{ type: 'text', value: str(b.text) }];
      const inner = md([...(content.length ? [{ type: 'paragraph', content }] : []), ...(isMap(b.slots) ? asList(b.slots.body) : [])]);
      // More colons than any aside inside, so this one's close is not taken for theirs.
      const colons = ':'.repeat(Math.max(3, colonRun(inner) + 1));
      const head = `${colons}${ASIDES[str(b.tone).trim().toLowerCase()] ?? 'note'}${oneLine(b.title) ? `[${flatten(words(oneLine(b.title)))}]` : ''}`;
      return inner.empty ? joined([`${head}\n${colons}`]) : joined([`${head}\n\n`, inner, `\n\n${colons}`]);
    }
    if (b.type === 'tabs' || b.type === 'code-tabs') {
      used.add('Tabs').add('TabItem');
      const pieces = ['<Tabs>\n'];
      asList(b.tabs)
        .filter(isMap)
        .forEach((t, i) => {
          // A code tab's fence holds its code as written (a <br> in an HTML sample stays <br>), so not through write.
          const body = b.type === 'tabs' ? md(t.blocks) : str(t.value ?? t.code).trim() === '' ? '' : toMarkdown({ blocks: [{ type: 'code', value: lf(str(t.value ?? t.code)), lang: str(t.language ?? t.lang) }] }).trimEnd();
          pieces.push(`${i === 0 ? '' : '\n'}<TabItem label=${attr(oneLine(t.label))}>\n`);
          if (typeof body === 'string' ? body !== '' : !body.empty) pieces.push('\n', body, '\n\n');
          pieces.push('</TabItem>');
        });
      pieces.push('\n</Tabs>');
      return joined(pieces);
    }
    if (b.type === 'cards') {
      used.add('Card').add('CardGrid');
      const pieces = ['<CardGrid>\n'];
      asList(b.items)
        .filter(isMap)
        .forEach((c, i) => {
          const body = str(c.text).trim() === '' ? '' : words(c.text);
          pieces.push(`${i === 0 ? '' : '\n'}<Card title=${attr(oneLine(c.title))}>\n`);
          if (body !== '' && !body.empty) pieces.push('\n', body, '\n\n');
          pieces.push('</Card>');
        });
      pieces.push('\n</CardGrid>');
      return joined(pieces);
    }
    // steps: Starlight's <Steps> around the numbered list the Markdown writer makes of them.
    const list = write([Object.fromEntries(Object.entries(b).map(([k, v]) => [esc(k), walk(v)]))]);
    if (list.empty) return list;
    used.add('Steps');
    return joined(['<Steps>\n\n', list, '\n\n</Steps>']);
  }

  const body = unkeyed(flatten(md(Array.isArray(doc) ? doc : doc.blocks)), key).replace(new RegExp(`${key}k(\\d+)y`, 'g'), (m, n) => mdxCode(codes[Number(n)]));
  const front = [`title: ${yamlString(title)}`];
  if (str(meta.description).trim() !== '') front.push(`description: ${yamlString(oneLine(meta.description))}`);
  front.push(`sidebar:\n  order: ${order}`);
  if (meta.draft === true) front.push('draft: true');
  const imports = used.size ? `import { ${[...used].sort().join(', ')} } from '@astrojs/starlight/components';\n\n` : '';
  return `---\n${front.join('\n')}\n---\n${imports}${body}${body === '' ? '' : '\n'}`;
}
