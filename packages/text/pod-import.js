// SPDX-License-Identifier: Apache-2.0
// fromPod: Perl's POD (a .pod file, or the POD sections of a .pm module) as a doc. Read paragraph by paragraph:
//   =head1 to =head4                         headings
//   =over / =item * / =item 1. / =item term  bullet, numbered and definition lists (a bold term, then its text),
//   =back                                    nested by depth; =back closes the last =over
//   lines led by a space or a tab            a code block, common indent removed; verbatim paragraphs in a row join
//   B<> I<> C<> F<> S<> E<> X<> Z<> L<>      strong, em, code, code, words, a character, nothing, nothing, a link;
//   C<< x >> C<<< x >>>                      the multi-bracket forms the same
//   L<https://...> L<text|...>               an address through safeUrl; L</section> a heading in this doc;
//   L<Module::Name> L<name/section>          a module or page name keeps its words, one notice
//   =begin fmt ... =end fmt, =for fmt ...    kept as code with fmt as its language, one notice
//   =pod =encoding =cut, code outside POD    POD opens at a =command line and closes at =cut; the code is left out
// Every line is charged to the import's work meter (import-work.js) before it is read and every paragraph as its
// codes are read; where the work passes the budget the rest is one plain paragraph with the budget's notice.
// Codes are read in one pass with a stack of open codes, never by recursion; nothing is fetched or read.

import { slug } from './heading-anchors.js';
import { budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const COMMAND = /^=([a-zA-Z]\w*)/;
// The most lists built one in another, and codes one in another; past either the rest reads one level up, or as words.
const MOST_LISTS = 8;
const MOST_CODES = 32;
const NAMED = { lt: '<', gt: '>', verbar: '|', sol: '/', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0', copy: '\u00a9', reg: '\u00ae', laquo: '\u00ab', raquo: '\u00bb', mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', eacute: '\u00e9', uuml: '\u00fc', ouml: '\u00f6', auml: '\u00e4', szlig: '\u00df' };

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && out.at(-1)?.type === 'text') out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
function trimmed(nodes) {
  const out = merge(nodes);
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
// E<...>: a name, a decimal, 0x hex or 0 octal number; anything else stays as written.
function escape(name) {
  if (Object.hasOwn(NAMED, name)) return NAMED[name];
  const n = /^0x[0-9a-f]+$/i.test(name) ? parseInt(name, 16) : /^0[0-7]+$/.test(name) ? parseInt(name, 8) : /^\d+$/.test(name) ? Number(name) : NaN;
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : null;
}

/** POD as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromPod(pod, limits) {
  const meter = meterFor(limits);
  const all = (typeof pod === 'string' ? pod : '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n');
  const kept = new Map();
  // One notice per code, with how many; markup_kept_as_text one per command name.
  const note = (code, kind, line, fix) => {
    const key = code === 'markup_kept_as_text' ? `${code} ${kind}` : code;
    if (kept.has(key)) kept.get(key).count++;
    else kept.set(key, { code, importer: 'pod', line, ...(kind ? { kind } : {}), count: 1, fix });
  };

  // The POD paragraphs, each { line, lines }: POD opens at a =command line after a blank one and closes at =cut.
  const paras = [];
  let cut = null;
  let inPod = false;
  let run = null;
  for (let k = 0; k < all.length; k++) {
    if (!meter.spend(2 * (all[k].length + 2))) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      cut = { line: k + 1, lines: all.length - k, words };
      break;
    }
    const l = all[k];
    if (BLANK.test(l)) {
      run = null;
      continue;
    }
    if (!inPod) {
      if (COMMAND.test(l) && (k === 0 || BLANK.test(all[k - 1]))) inPod = true;
      else continue;
    }
    if (run) run.lines.push(l);
    else paras.push((run = { line: k + 1, lines: [l] }));
    if (run.lines.length === 1 && /^=cut\b/.test(l)) {
      paras.pop();
      inPod = false;
      run = null;
    }
  }

  // An L<> target: an address with a scheme through safeUrl, a section of this doc its heading's anchor, a module its words.
  function address(target, line) {
    if (/^[a-z][a-z0-9+.-]*:(?!:)\S+$/i.test(target)) return { href: safeUrl(target) };
    const slash = target.indexOf('/');
    const name = (slash < 0 ? (/^"/.test(target) ? '' : target) : target.slice(0, slash)).trim();
    const section = (slash < 0 ? (name ? '' : target) : target.slice(slash + 1)).trim().replace(/^"(.*)"$/, '$1');
    const words = name && section ? `"${section}" in ${name}` : section ? `"${section}"` : name;
    if (name) {
      note('pod_module_link_kept_as_text', null, line, 'a link to a Perl module or man page names no address; its words are kept');
      return { words };
    }
    const id = slug(section);
    return { href: id ? safeUrl(`#${id}`) : null, words: section };
  }

  // The inline nodes of a paragraph's text: one pass, a stack of open codes; an unclosed code ends with the text.
  function inline(s, line) {
    if (!meter.spend(s.length + 1)) return [text(s.replace(/\s+/g, ' '))];
    // gt[i]: how many > in a row start at i, so a multi-bracket closer is found in one look.
    const gt = new Uint32Array(s.length + 1);
    for (let i = s.length - 1; i >= 0; i--) gt[i] = s[i] === '>' ? gt[i + 1] + 1 : 0;
    const stack = [{ nodes: [], n: 0 }];
    // Codes open past MOST_CODES: only their bracket counts; their words go on as words of the code below.
    const past = [];
    let buf = '';
    const flush = () => {
      if (buf) stack.at(-1).nodes.push(text(buf));
      buf = '';
    };
    const close = () => {
      flush();
      const { code, n, nodes } = stack.pop();
      const kids = trimmed(nodes);
      let out;
      if (code === 'B') out = kids.length ? [{ type: 'strong', children: kids }] : [];
      else if (code === 'I') out = kids.length ? [{ type: 'em', children: kids }] : [];
      else if (code === 'C' || code === 'F') out = plain(kids) ? [{ type: 'code', value: plain(kids) }] : [];
      else if (code === 'S') out = kids;
      else if (code === 'E') {
        const ch = escape(plain(kids).trim());
        out = [text(ch ?? `E${'<'.repeat(n)}${plain(kids)}${'>'.repeat(n)}`)];
      } else if (code === 'L') {
        const said = plain(kids);
        const bar = said.indexOf('|');
        const target = said.slice(bar + 1).trim();
        const { href, words } = address(target, line);
        const label = bar < 0 ? (words ?? target) : said.slice(0, bar).trim();
        const shown = label ? [text(label)] : [text(target)];
        out = href ? [{ type: 'link', href, children: bar < 0 && kids.length && words === undefined ? kids : shown }] : shown;
      } else if (code === 'X' || code === 'Z') out = [];
      else out = [text(`${code}${'<'.repeat(n)}`), ...kids, text('>'.repeat(n))];
      for (const node of out) stack.at(-1).nodes.push(node);
    };
    const shut = () => (past.length ? past.pop() : close());
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      const n = past.length ? past.at(-1) : stack.at(-1).n;
      if (/[A-Z]/.test(c) && s[i + 1] === '<') {
        let open = 1;
        while (s[i + 1 + open] === '<') open++;
        if (open > 1 && !/\s/.test(s[i + 1 + open] ?? '')) open = 1;
        if (stack.length > MOST_CODES) past.push(open);
        else {
          flush();
          stack.push({ code: c, n: open, nodes: [] });
        }
        i += open;
      } else if (n === 1 && c === '>') {
        shut();
      } else if (n > 1 && /\s/.test(c) && gt[i + 1] >= n) {
        shut();
        i += n;
      } else buf += c;
    }
    while (stack.length > 1) close();
    flush();
    return trimmed(stack[0].nodes);
  }

  const blocks = [];
  // The open =over levels, innermost last: { list, item } (list null until its first =item); extra counts those past MOST_LISTS.
  const levels = [];
  let extra = 0;
  const holder = () => {
    for (let d = levels.length - 1; d >= 0; d--) if (levels[d].item) return levels[d].item.children;
    return blocks;
  };
  const put = (block) => holder().push(block);
  const words = (p) => p.lines.join('\n');

  for (let p = 0; p < paras.length; p++) {
    const para = paras[p];
    const first = para.lines[0];
    const cmd = COMMAND.exec(first);
    if (/^[ \t]/.test(first)) {
      // Verbatim paragraphs in a row are one code block, a blank line between them.
      const lines = [...para.lines];
      while (paras[p + 1] && /^[ \t]/.test(paras[p + 1].lines[0])) lines.push('', ...paras[++p].lines);
      let indent = Infinity;
      for (const l of lines) if (l !== '') indent = Math.min(indent, /^[ \t]*/.exec(l)[0].length);
      put({ type: 'code', value: lines.map((l) => l.slice(indent)).join('\n') });
    } else if (!cmd) {
      const content = inline(words(para).replace(/\s*\n\s*/g, ' '), para.line);
      const item = levels.at(-1)?.item;
      if (!content.length) continue;
      if (item && item.term) {
        item.content = merge([...item.content, text(': '), ...content]);
        item.term = false;
      } else if (item && !item.content.length && !item.children.length) item.content = content;
      else put({ type: 'paragraph', content });
    } else {
      const name = cmd[1];
      const rest = words(para).slice(cmd[0].length).replace(/\s*\n\s*/g, ' ').trim();
      const head = /^head([1-4])$/.exec(name);
      if (head) {
        levels.length = 0;
        extra = 0;
        const content = inline(rest, para.line);
        if (content.length) blocks.push({ type: 'heading', level: Number(head[1]), content });
      } else if (name === 'over') {
        if (levels.length >= MOST_LISTS) extra++;
        else levels.push({ list: null, item: null });
      } else if (name === 'back') {
        if (extra) extra--;
        else levels.pop();
      } else if (name === 'item') {
        if (!levels.length) levels.push({ list: null, item: null });
        const level = levels.at(-1);
        const mark = /^(\*|-|o(?=\s|$)|\d+\.?)(?:\s+|$)/.exec(rest);
        const kind = !mark ? 'term' : /^\d/.test(mark[1]) ? 'number' : 'bullet';
        if (!level.list || level.kind !== kind) {
          const list = { type: 'list', ordered: kind === 'number', items: [] };
          if (kind === 'number' && Number.parseInt(mark[1], 10) > 1) list.start = Number.parseInt(mark[1], 10);
          level.item = null;
          put(list);
          Object.assign(level, { list, kind });
        }
        const said = inline(mark ? rest.slice(mark[0].length) : rest, para.line);
        level.item = { content: kind === 'term' && said.length ? [{ type: 'strong', children: said }] : said, children: [], term: kind === 'term' && said.length > 0 };
        level.list.items.push(level.item);
      } else if (name === 'begin' || name === 'for') {
        const lang = /^:?([\w-]+)/.exec(rest)?.[1] ?? '';
        let body = words(para).slice(cmd[0].length).replace(/^\s*:?[\w-]*[ \t]*\n?/, '').trim();
        if (name === 'begin') {
          const parts = [para.lines.slice(1).join('\n')].filter(Boolean);
          while (p + 1 < paras.length && !/^=end\b/.test(paras[p + 1].lines[0])) parts.push(words(paras[++p]));
          if (p + 1 < paras.length) p++;
          body = parts.join('\n\n');
        }
        note('pod_format_block_kept_as_code', null, para.line, '=begin and =for hold text for one output format; it is kept as code in that language');
        if (body) put({ type: 'code', value: body, ...(lang ? { lang: lang.toLowerCase() } : {}) });
      } else if (name === 'pod' || name === 'encoding' || name === 'end') {
        // Opens POD, names the encoding (the text is already read), or closes a =begin with nothing open.
      } else {
        note('markup_kept_as_text', name, para.line, `=${name} is not a POD command; its words are kept`);
        const content = inline(rest, para.line);
        if (content.length) put({ type: 'paragraph', content });
      }
    }
  }

  // Lists hold their items as content, or { content, children } where an item holds more.
  const tidy = (list) => {
    list.items = list.items.map((it) => {
      for (const b of it.children) if (b.type === 'list') tidy(b);
      return it.children.length ? { content: it.content, children: it.children } : it.content;
    });
  };
  for (const b of blocks) if (b.type === 'list') tidy(b);
  const notices = [...kept.values()];
  if (cut) {
    if (cut.words) blocks.push({ type: 'paragraph', content: [text(cut.words)] });
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, cut.line, cut.lines));
  }
  return { doc: { blocks }, notices };
}
