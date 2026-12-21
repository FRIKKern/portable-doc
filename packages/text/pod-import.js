// SPDX-License-Identifier: Apache-2.0
// fromPod: Perl's POD (perlpod, perlpodspec), a .pod file or the POD sections of a .pm module, as a doc.
// Read paragraph by paragraph, a paragraph being lines up to a blank one:
//   =head1 to =head4                   headings, levels 1 to 4; they close any open list
//   =over =item =back                  lists: =item * a bullet, =item 1. numbered, any other =item a term in
//                                      bold; the paragraphs under an item are its own, nested =over by depth.
//                                      An =over of paragraphs alone, no =item, is a quote, as toPod writes
//                                      one; its last paragraph "— name" the quote's cite. One opening with
//                                      a paragraph all in B<> is toPod's callout: its paragraphs stay
//   a line led by a space or a tab     verbatim: a code block, its least indent removed (a tab to the next stop of
//                                      8) and the tabs past it kept, verbatim runs joined
//   B<> I<> C<> F<> S<> E<> X<> Z<> L<>  strong, em, code, code, words, a character, dropped, nothing, a link;
//                                      C<< >> C<<< >>> and longer, closed by blank and as many >
//   L<https://…> L<text|https://…>     a link through safeUrl; L<name>, L<name/section> name a module or a
//                                      section: their words, one notice. Only a | or / written as itself
//                                      parts an L<>: E<verbar> and E<sol> in it are words
//   =begin fmt … =end fmt, =for fmt   code with fmt as its language, one notice
//   =for highlighter language=perl     MetaCPAN's, as toPod writes it over a code block: the language of the
//                                      verbatim right after it, no block of its own
//   =pod =cut =encoding                where POD starts and ends; the text is already characters
// Anything outside POD (a module's code) is left out. Every line is charged its length to the import's
// work meter (import-work.js) before it is read; past the budget the rest is one plain paragraph with the
// budget's notice. Nothing is fetched or read. Codes deeper than MOST_CODES keep their brackets as words.
import { budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const COMMAND = /^=([A-Za-z]\w*)[ \t]*(.*)$/;
const ENTITIES = { lt: '<', gt: '>', verbar: '|', sol: '/', amp: '&', quot: '"', apos: "'", nbsp: '\u00A0', copy: '\u00A9', reg: '\u00AE', eacute: '\u00E9', egrave: '\u00E8', auml: '\u00E4', ouml: '\u00F6', uuml: '\u00FC', aring: '\u00E5', oslash: '\u00F8', aelig: '\u00E6', szlig: '\u00DF', mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', laquo: '\u00AB', raquo: '\u00BB' };
const LANG = /^[\w+-]{1,32}$/;
// A language =for highlighter names, as toPod writes it: language=perl, or the language alone.
const HIGHLIGHT = /^(?:language=)?([\w+#.-]{1,40})(?:\s|$)/;
// The most lists built inside each other, and codes inside each other; deeper ones flatten.
const MOST_LISTS = 8;
const MOST_CODES = 30;

// Nodes onto a run, a text node joining the words before it, so B<aE<lt>b> is one text node as written.
// An E<> inside an L<> is held as `char` until the link is read, so its | or / never parts the link.
const append = (to, nodes) => {
  for (const n of nodes) {
    if (n.type === 'text' && to.at(-1)?.type === 'text') to[to.length - 1] = text(to.at(-1).value + n.value);
    else to.push(n);
  }
};
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' || n.type === 'char' ? n.value : plain(n.children ?? []))).join('');
// An unclosed L<>'s nodes as words: each E<> it held is text again, at every depth.
const release = (nodes) => {
  const out = [];
  append(out, nodes.map((n) => (n.type === 'char' ? text(n.value) : n.children ? { ...n, children: release(n.children) } : n)));
  return out;
};
// POD's whitespace is ASCII (perlpodspec): a no-break space, U+00A0 as UTF-8 POD writes it, is a word
// character, never collapsed, trimmed or read as the space after C<<. JavaScript's \s and trim() take it.
const POD_SPACE = /[ \t\n\r\f]+/g;
const isSpace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
// The value without the ASCII spaces at its start or end, each character looked at once.
function trimSpace(v, start, end) {
  let a = 0;
  let b = v.length;
  if (start) while (a < b && isSpace(v[a])) a++;
  if (end) while (b > a && isSpace(v[b - 1])) b--;
  return v.slice(a, b);
}
function flat(nodes) {
  const out = [];
  for (const node of nodes) {
    const n = node.type === 'char' ? text(node.value) : node;
    if (n.type === 'text' && out.at(-1)?.type === 'text') out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  if (out[0]?.type === 'text') out[0] = text(trimSpace(out[0].value, true, false));
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(trimSpace(out.at(-1).value, false, true));
  return out.filter((n) => (n.type === 'text' || n.type === 'code' ? n.value !== '' : n.children.length));
}

// A line's leading spaces and tabs up to `upTo` columns: the column they reach, a tab to the next stop of 8,
// and where they end. Each character is looked at once.
function indent(l, upTo) {
  let col = 0;
  let at = 0;
  while (col < upTo && at < l.length && (l[at] === ' ' || l[at] === '\t')) {
    col = l[at] === '\t' ? col + 8 - (col % 8) : col + 1;
    at++;
  }
  return { col, at };
}

function entity(name) {
  const n = /^0x[0-9a-f]{1,6}$/i.test(name) ? parseInt(name, 16) : /^0[0-7]{1,7}$/.test(name) ? parseInt(name, 8) : /^\d{1,7}$/.test(name) ? Number(name) : -1;
  if (n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff)) return String.fromCodePoint(n);
  return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : null;
}

/** A Perl POD text as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromPod(src, limits) {
  const meter = meterFor(limits);
  const lines = (typeof src === 'string' ? src : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  const notices = [];
  const kinds = new Map();
  const frames = []; // open =over lists: { list, item, host, from }: host and from where its blocks start
  let flatOvers = 0; // =over past MOST_LISTS, read as the deepest list
  let line = 0;
  let pod = false;
  let para = []; // the open paragraph's lines
  let verbatim = null; // the open code block's lines
  let verbatimLang; // its language, from the =for highlighter over it
  let highlight; // the language =for highlighter gave the next verbatim paragraph
  let gap = 0; // blank lines since the last paragraph
  let begin = null; // { lang, lines } inside =begin fmt
  const note = (kind, fix) => {
    const had = kinds.get(kind);
    if (had) had.count++;
    else {
      const n = { code: 'markup_kept_as_text', importer: 'pod', path: `/blocks/${blocks.length}`, line, kind, count: 1, fix };
      kinds.set(kind, n);
      notices.push(n);
    }
  };
  const target = () => frames.findLast((f) => f.item)?.item.children ?? blocks;
  const code = (value, lang) => value.trim() && target().push({ type: 'code', value, ...(lang ? { lang } : {}) });

  function link(nodes) {
    // The link's words, and where each run an E<> wrote starts and ends: a | or / there is no separator.
    const held = [];
    let all = '';
    const walk = (ns) => {
      for (const n of ns) {
        if (n.type === 'char') held.push([all.length, all.length + n.value.length]);
        if (n.type === 'text' || n.type === 'code' || n.type === 'char') all += n.value;
        else walk(n.children ?? []);
      }
    };
    walk(nodes);
    const find = (ch, from) => {
      let h = 0;
      for (let i = all.indexOf(ch, from); i !== -1; i = all.indexOf(ch, i + 1)) {
        while (h < held.length && held[h][1] <= i) h++;
        if (h === held.length || held[h][0] > i) return i;
      }
      return -1;
    };
    const bar = find('|', 0);
    const words = bar === -1 ? null : all.slice(0, bar).trim();
    const rest = all.slice(bar + 1);
    const to = rest.trim();
    if (/^[a-z][a-z0-9+.-]*:[^:\s]/i.test(to)) {
      const href = safeUrl(to);
      if (href) return [{ type: 'link', href, children: [text(words || to)] }];
      note('L<unsafe>', 'an address that is not safe is kept as words');
      return [text(words || to)];
    }
    note('L<name>', 'a link to a Perl module or a section has no address; its words are kept');
    if (words) return [text(words)];
    const slash = find('/', bar + 1);
    const at = slash === -1 ? -1 : slash - (bar + 1) - (rest.length - rest.trimStart().length);
    const name = at === -1 ? to : to.slice(0, at);
    const section = (at === -1 ? (/^".*"$/.test(to) ? to : '') : to.slice(at + 1)).replace(/^"|"$/g, '');
    return [text(section && name && at !== -1 ? `"${section}" in ${name}` : section ? `"${section}"` : name)];
  }
  function close(f, out, inLink) {
    const kids = f.nodes;
    if (f.code === 'B' || f.code === 'I') out.push({ type: f.code === 'B' ? 'strong' : 'em', children: kids });
    else if (f.code === 'C' || f.code === 'F') out.push({ type: 'code', value: plain(kids) });
    else if (f.code === 'E') {
      const ch = entity(plain(kids).trim());
      if (ch !== null && inLink) out.push({ type: 'char', value: ch });
      else append(out, [text(ch ?? `E<${plain(kids)}>`)]);
    }
    else if (f.code === 'L') append(out, link(kids));
    else if (f.code !== 'X' && f.code !== 'Z') {
      if (f.code !== 'S') note(`${f.code}<>`, 'a formatting code POD does not define keeps its words');
      append(out, kids);
    }
  }
  // A paragraph's formatting codes as inline nodes, in one pass: each character is looked at once.
  function inline(s) {
    s = s.replace(POD_SPACE, ' ');
    const stack = [{ nodes: [] }];
    let links = 0; // open L<> codes
    let ghosts = 0; // codes past MOST_CODES, kept as words: their closers are words too
    const ghostN = [];
    const add = (v) => {
      const nodes = stack.at(-1).nodes;
      if (nodes.at(-1)?.type === 'text') nodes.at(-1).value += v;
      else nodes.push(text(v));
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c >= 'A' && c <= 'Z' && s[i + 1] === '<') {
        let n = 1;
        while (s[i + 1 + n] === '<') n++;
        n = n > 1 && s[i + 1 + n] === ' ' ? n : 1;
        if (stack.length > MOST_CODES) {
          ghosts++;
          ghostN.push(n);
          add(s.slice(i, i + 1 + n));
        } else {
          stack.push({ code: c, n, nodes: [] });
          if (c === 'L') links++;
        }
        i += n;
        if (n > 1) while (s[i + 1] === ' ') i++;
      } else if (c === '>' && stack.length > 1) {
        const n = ghosts ? ghostN.at(-1) : stack.at(-1).n;
        let run = 0;
        if (n > 1 && s[i - 1] === ' ') while (run < n && s[i + run] === '>') run++;
        if (n > 1 && run < n) add(c);
        else if (ghosts) {
          ghosts--;
          ghostN.pop();
          add(s.slice(i, i + n));
          i += n - 1;
        } else {
          const f = stack.pop();
          if (f.code === 'L') links--;
          const last = f.nodes.at(-1);
          if (n > 1 && last?.type === 'text') last.value = trimSpace(last.value, false, true);
          close(f, stack.at(-1).nodes, links > 0);
          i += n - 1;
        }
      } else add(c);
    }
    // An unclosed code keeps its opener as words.
    while (stack.length > 1) {
      const f = stack.pop();
      append(stack.at(-1).nodes, [text(`${f.code}${'<'.repeat(f.n)}`), ...(f.code === 'L' ? release(f.nodes) : f.nodes)]);
    }
    return flat(stack[0].nodes);
  }

  function endLists() {
    frames.length = 0;
    flatOvers = 0;
  }
  function item(rest) {
    const f = frames.at(-1);
    if (!f) {
      note('=item', 'an =item outside =over is a paragraph');
      return say(rest);
    }
    const m = /^(?:(\*)|(\d+)\.?)(?:\s+|$)/.exec(rest);
    const kind = rest === '' || m?.[1] ? 'ul' : m?.[2] ? 'ol' : 'dl';
    if (!f.list) {
      f.list = { type: 'list', ordered: kind === 'ol', ...(kind === 'ol' && m[2] !== '1' ? { start: Number(m[2]) } : {}), items: [] };
      target().push(f.list);
    }
    const words = inline(m ? rest.slice(m[0].length) : rest);
    f.item = { content: kind !== 'dl' || !words.length || (words.length === 1 && words[0].type === 'strong') ? words : [{ type: 'strong', children: words }], children: [], term: kind === 'dl' };
    f.list.items.push(f.item);
  }
  function say(s) {
    const nodes = inline(s);
    if (!nodes.length) return;
    // Only the innermost =over's own item takes the words: inside an itemless =over under it, they are that =over's.
    const it = frames.at(-1)?.item;
    if (it && !it.children.length && (!it.content.length || it.term)) {
      it.content = flat(it.content.concat(it.content.length ? [text(': ')] : [], nodes));
      it.term = false;
    } else target().push({ type: 'paragraph', content: nodes });
  }
  // An =over closed with no =item in it: when all it holds is paragraphs, they are one quote, each after a
  // blank line as toPod parts them, and a last one "— name" after another is its cite. Only the =over's own
  // blocks are looked at, once: a nested one already closed is a single block here.
  function quote(f) {
    if (!f || f.list) return;
    const paras = f.host.slice(f.from);
    if (!paras.length || !paras.every((p) => p.type === 'paragraph')) return;
    const first = paras[0].content;
    if (first.length === 1 && first[0].type === 'strong') return;
    const last = paras.at(-1).content;
    const by = paras.length > 1 && last.length === 1 && last[0].type === 'text' ? /^—[ \t]+(\S.*)$/.exec(last[0].value) : null;
    if (by) paras.pop();
    const content = flat(paras.flatMap((p, i) => (i ? [text('\n\n'), ...p.content] : p.content)));
    f.host.splice(f.from, Infinity, { type: 'blockquote', content, ...(by ? { cite: by[1] } : {}) });
  }
  // The least indent of the verbatim's lines comes off each, counted in columns with a tab stop every 8, as
  // perlpodspec reads it; a tab past that indent stays a tab, so a Makefile or Go block keeps its own.
  function endVerbatim() {
    if (!verbatim) return;
    let least = Infinity;
    for (const l of verbatim) if (l.trim()) least = Math.min(least, indent(l, Infinity).col);
    code(verbatim.map((l) => {
      const { col, at } = indent(l, least);
      // A tab that reaches past the indent leaves the columns past it as spaces.
      return ' '.repeat(Math.max(0, col - least)) + l.slice(at);
    }).join('\n'), verbatimLang);
    verbatim = null;
  }
  function command(name, rest) {
    if (/^head[1-4]$/.test(name)) {
      endLists();
      const content = inline(rest);
      if (content.length) blocks.push({ type: 'heading', level: Number(name[4]), content });
    } else if (name === 'over') {
      if (frames.length >= MOST_LISTS) flatOvers++;
      else {
        const host = target();
        frames.push({ list: null, item: null, host, from: host.length });
      }
    } else if (name === 'back') {
      if (flatOvers) flatOvers--;
      else quote(frames.pop());
    } else if (name === 'item') item(rest);
    else if (name === 'begin' || name === 'for') {
      const fmt = /^\S*/.exec(rest)[0];
      if (fmt.startsWith(':')) return name === 'for' ? say(rest.slice(fmt.length)) : undefined;
      if (name === 'for' && fmt === 'highlighter') {
        highlight = HIGHLIGHT.exec(rest.slice(fmt.length).trim())?.[1];
        return;
      }
      note(`=${name}`, 'a block for one output format is kept as code in that language');
      const lang = LANG.test(fmt) ? fmt.toLowerCase() : undefined;
      if (name === 'for') code(rest.slice(fmt.length).replace(/^\s+/, ''), lang);
      else begin = { lang, lines: rest.split('\n').slice(1) };
    } else if (!['pod', 'end', 'encoding'].includes(name)) {
      note(`=${name}`, 'a command POD does not define keeps its words');
      say(rest);
    }
  }
  function endPara() {
    if (!para.length) return;
    const m = COMMAND.exec(para[0]);
    if (/^[ \t]/.test(para[0])) {
      // Verbatim paragraphs one after another are one code block, the blank lines between them kept.
      if (verbatim) for (let k = 0; k < gap; k++) verbatim.push('');
      else {
        verbatim = [];
        verbatimLang = highlight;
      }
      highlight = undefined;
      append(verbatim, para);
    } else {
      endVerbatim();
      highlight = undefined;
      if (m) command(m[1], [m[2], ...para.slice(1)].join('\n'));
      else say(para.join('\n'));
    }
    para = [];
    gap = 0;
  }

  let cut = null;
  for (let i = 0; i < lines.length; i++) {
    line = i + 1;
    const raw = lines[i];
    if (!meter.spend(raw.length + 2)) {
      cut = i;
      break;
    }
    const cmd = /^=([A-Za-z]\w*)/.exec(raw)?.[1];
    if (begin) {
      if (cmd === 'end' || cmd === 'cut') {
        code(begin.lines.join('\n').replace(/^\n+|\n+$/g, ''), begin.lang);
        begin = null;
        if (cmd === 'cut') pod = false;
      } else begin.lines.push(raw);
    } else if (!pod) {
      if (cmd && cmd !== 'cut') {
        pod = true;
        para = [raw];
      }
    } else if (cmd === 'cut') {
      endPara();
      pod = false;
    } else if (!raw.trim()) {
      endPara();
      gap++;
    } else {
      // A command line starts a paragraph of its own, even with no blank line before it.
      if (cmd && para.length) endPara();
      para.push(raw);
    }
  }
  if (begin) code(begin.lines.join('\n').replace(/^\n+|\n+$/g, ''), begin.lang);
  else endPara();
  endVerbatim();
  endLists();
  if (cut !== null) {
    const rest = lines.slice(cut).join(' ').replace(/\s+/g, ' ').trim();
    if (rest) blocks.push({ type: 'paragraph', content: [text(rest)] });
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, cut + 1, lines.length - cut));
  }
  return { doc: { blocks: blocks.map(tidyLists) }, notices };
}

// List items as the doc keeps them: words alone when nothing sits under them, else { content, children }.
function tidyLists(b) {
  if (b.type !== 'list') return b;
  return { ...b, items: b.items.map((it) => (it.children.length ? { content: it.content, children: it.children.map(tidyLists) } : it.content)) };
}
