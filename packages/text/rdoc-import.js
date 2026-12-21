// SPDX-License-Identifier: Apache-2.0
// fromRdoc: Ruby RDoc markup (a .rdoc README or guide) as a doc. Read block by block:
//   = to ====== Words                          headings
//   *bold* _italic_ +code+ (one word each)       marks; <b> <i> <em> <tt> <code> tags for more words
//   * and - items, 1. and a. items               lists, nested by indent; a list's first number other than 1
//                                                its start, as toRdoc writes one
//   [label] words, label:: words                 a list of a bold label and its words
//   lines indented past the margin               a code block as written, less its indent; no language guessed
//   ---                                          a divider
//   {words}[url] word[url] http(s):// link:path  links through safeUrl; link:path a relative one (out of the folder: words)
//   an http(s) or link: address of an image      an image through safeImageUrl, never read
//   \ before a mark or a word                    the mark or word as text; after a word's colon (\Foo::Bar,
//                                                \link:path) the rest reads as written but for a \ toRdoc's esc
//                                                put there, so key\_name:\<value\> is key_name:<value> again
//   \ before a mark inside <tt> or <code>        the character as code: toRdoc's esc puts a \ before link: and
//                                                each character no word's and no space, and here it goes again
//   :include: :call-seq: :title: and the rest    directives, never followed and no file read: the line's words,
//                                                one markup_kept_as_text notice a directive name
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run as it is
// read; where the work passes the budget the rest is one plain paragraph with the budget's notice. Each closer is
// searched for once from where the last search for it stopped, and no run scans past the next of its own mark.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const INDENTED = /^[ \t]/;
const HEADING = /^(={1,6})(?!=)[ \t]*(.*)$/;
const RULE = /^-{3,}[ \t]*$/;
const DIRECTIVE = /^[ \t]*:([A-Za-z][\w-]*):(?=[ \t]|$)/;
const ITEM = /^([ \t]*)(?:([*-])|(\d+|[A-Za-z])\.|\[([^\]]*)\]|([^\s:[\]][^:]*?)::)(?:[ \t]+|$)/;
const TAG = /<(b|i|em|tt|code)>/y;
const RUN = { '*': /\*([^\s*]+)\*(?![\p{L}\p{N}])/uy, _: /_([^\s_]+)_(?![\p{L}\p{N}])/uy, '+': /\+([^\s+]+)\+(?![\p{L}\p{N}])/uy };
const BRACKET = /\[([^\]\s[]+)\]/y;
const WORD_LINK = /([\p{L}\p{N}_][\p{L}\p{N}_.-]*)\[([^\]\s[]+)\]/uy;
// WORD_LINK's words: a word that starts inside them ends where they end, so it has the same [address] after it.
const WORD_RUN = /[\p{L}\p{N}_.-]*/uy;
// An address ends before a \, as toRdoc's runs do: \] \> after one are its escapes, not the address's.
const WEB = /https?:\/\/[^\s<>"'[\]{}|\\]+/y;
const LINK_TO = /link:[^\s<>"'[\]{}|\\]+/y;
const ESCAPE = /\\(?:([\p{L}\p{N}_]+(?::\S*)?)|([^\s\p{L}\p{N}]))/uy;
// In <tt> and <code>: a \ before link: or a character that is no word's and no space, as toRdoc's esc puts it there.
// link's colon may be escaped too (link:: is written \link\:\:), so only the word is taken and the colons come next.
const CODE_ESCAPE = /\\(link(?=\\?:)|[^\s\p{L}\p{N}])/gu;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const IMAGE = /\.(?:png|jpe?g|gif|svg|webp)$/i;
const WORD = /[\p{L}\p{N}]/u;
const DIGITS = /^\d+$/;
// A path that leaves the file's folder: a .. step, or led by / or \.
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
// The most lists built one in another; a deeper item is an item of the last one.
const MOST_LISTS = 8;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
// A place where only words can stand: an image's address.
function flat(nodes) {
  const out = merge(nodes.map((n) => (n.type === 'file' ? text(n.block.src) : n)));
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
function urlEnd(url) {
  let end = url.length;
  while (end > 0 && '.,;:!?'.includes(url[end - 1])) end--;
  if (url[end - 1] === ')' && !url.slice(0, end).includes('(')) end--;
  return url.slice(0, end);
}
// A link's address: link:path a relative one in the folder, any other through safeUrl.
function address(target) {
  if (!/^link:/i.test(target)) return safeUrl(target);
  const path = target.slice(5);
  if (path === '' || OUTSIDE.test(path)) return null;
  return safeUrl(/^(?:[#?]|\.\/)/.test(path) ? path : `./${path}`);
}
function image(url) {
  const local = /^link:/i.test(url);
  const path = local ? url.slice(5) : url;
  const src = local && OUTSIDE.test(path) ? null : safeImageUrl(path);
  return src === null || src.startsWith('#') ? null : { type: 'image', src };
}
const width = (lead) => lead.replace(/\t/g, '        ').length;

/** RDoc markup as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromRdoc(rdoc, limits) {
  const meter = meterFor(limits);
  const all = (typeof rdoc === 'string' ? rdoc : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const own = (b) => blocks.push(b);
  const kept = new Map();

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) found.set(m, (at = s.indexOf(m, from)));
      return at;
    };
    const at = (re, i) => {
      re.lastIndex = i;
      return re.exec(s);
    };
    const out = [];
    let from = 0;
    // Before `plain`, a word starts inside a run of words with no word[address] after it: a_b_c tried once, not
    // once a word, which read the run to its end from each and took a square in its length.
    let plain = 0;
    // Before `addressed`, a word starts inside an address RDoc read and did not link: each later start in it would read
    // the same run to its end again, a square, so the whole run is text, as RDoc reads it as one address.
    let addressed = 0;
    const put = (i, end, nodes) => {
      out.push(text(s.slice(from, i)));
      for (const n of nodes) out.push(n);
      from = end;
      return end - 1;
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      const start = !WORD.test(s[i - 1] ?? '');
      let m;
      if (c === '\\' && (m = at(ESCAPE, i))) i = put(i, i + m[0].length, [text(m[2] ?? m[1].replace(CODE_ESCAPE, '$1'))]);
      else if (c === '<' && (m = at(TAG, i))) {
        const end = closer(`</${m[1]}>`, i + m[0].length);
        const inner = end === -1 ? '' : s.slice(i + m[0].length, end);
        if (inner.trim() === '') continue;
        const code = m[1] === 'tt' || m[1] === 'code';
        i = put(i, end + m[1].length + 3, [code ? { type: 'code', value: inner.replace(CODE_ESCAPE, '$1') } : { type: m[1] === 'b' ? 'strong' : 'em', children: flat(inline(inner, linked, depth + 1)) }]);
      } else if (RUN[c] && start && (m = at(RUN[c], i))) {
        i = put(i, i + m[0].length, [c === '+' ? { type: 'code', value: m[1] } : { type: c === '*' ? 'strong' : 'em', children: [text(m[1])] }]);
      } else if (c === '{') {
        const end = closer('}', i + 1);
        if (end === -1 || s[end + 1] !== '[' || !(m = at(BRACKET, end + 1)) || !SCHEME.test(m[1])) continue;
        const words = s.slice(i + 1, end);
        const kids = words.trim() ? flat(inline(words, true, depth + 1)) : [text(m[1])];
        const href = linked ? null : address(m[1]);
        i = put(i, end + 1 + m[0].length, href === null ? kids : [{ type: 'link', href, children: kids }]);
      } else if (!linked && start && i >= addressed && (c === 'h' || c === 'l') && (m = at(c === 'h' ? WEB : LINK_TO, i))) {
        const url = urlEnd(m[0]);
        addressed = i + url.length;
        if (url.length <= (c === 'h' ? url.indexOf('://') + 3 : 5)) continue;
        const img = IMAGE.test(url) ? image(url) : null;
        const href = img ? null : address(url);
        if (img) i = put(i, i + url.length, [{ type: 'file', block: img }]);
        else if (href !== null) i = put(i, i + url.length, [{ type: 'link', href, children: [text(c === 'l' ? url.slice(5) : url)] }]);
      } else if (start && i >= plain && WORD.test(c)) {
        if (!(m = at(WORD_LINK, i)) || !SCHEME.test(m[2])) {
          plain = i + at(WORD_RUN, i)[0].length;
          continue;
        }
        const href = linked ? null : address(m[2]);
        i = put(i, i + m[0].length, href === null ? [text(m[1])] : [{ type: 'link', href, children: [text(m[1])] }]);
      }
    }
    out.push(text(s.slice(from)));
    return merge(out);
  }

  // A paragraph of `words`; each image in it a block of its own, where it stands.
  function paragraph(words) {
    let run = [];
    const flush = () => {
      const content = flat(run);
      if (content.length) own({ type: 'paragraph', content });
      run = [];
    };
    for (const n of inline(words)) {
      if (n.type !== 'file') run.push(n);
      else {
        flush();
        own(n.block);
      }
    }
    flush();
  }

  // Lines 0 to j charged to the meter, each twice its length; false once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend(2 * (all[charged].length + 2));
    return !meter.over;
  };
  const opens = (l) => HEADING.test(l) || RULE.test(l) || DIRECTIVE.test(l) || ITEM.test(l);

  let cut = null;
  let cutAt = null;
  for (let k = 0; k < all.length;) {
    if (!pay(k)) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] });
      cutAt = blocks.at(-1);
      cut = budgetNotice(meter, '', k + 1, all.length - k);
      break;
    }
    const l = all[k];
    let m;
    if (BLANK.test(l)) k++;
    else if ((m = DIRECTIVE.exec(l))) {
      const seen = kept.get(m[1]);
      if (seen) seen.count++;
      else kept.set(m[1], { line: k + 1, path: `/blocks/${blocks.length}`, count: 1 });
      own({ type: 'paragraph', content: [text(l.trim())] });
      k++;
    } else if (RULE.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if ((m = HEADING.exec(l))) {
      const content = flat(inline(m[2]));
      if (content.length) own({ type: 'heading', level: m[1].length, content });
      k++;
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        const m = ITEM.exec(all[k]);
        if (!m) {
          if (BLANK.test(all[k])) {
            // A blank line goes on the list only when an item follows it.
            let j = k + 1;
            while (j < all.length && BLANK.test(all[j])) j++;
            if (j < all.length && ITEM.test(all[j])) k = j - 1;
            else break;
          } else if (!INDENTED.test(all[k]) || opens(all[k])) break;
          else items.at(-1).words += ` ${all[k].trim()}`;
          continue;
        }
        let indent = width(m[1]);
        const kind = m[2] ? 'bullet' : m[3] ? 'number' : 'label';
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
        if (stack.length >= MOST_LISTS && stack.at(-1).indent < indent) indent = stack.at(-1).indent;
        let last = stack.at(-1);
        if (!last || last.indent < indent || last.kind !== kind) {
          // A first number other than 1 is the list's start; a letter, or a number past a safe integer, is none.
          const start = m[3] !== undefined && DIGITS.test(m[3]) ? Number(m[3]) : 1;
          const list = { type: 'list', ordered: kind === 'number', ...(Number.isSafeInteger(start) && start !== 1 ? { start } : {}), items: [] };
          if (last && last.indent === indent) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else (parent.at(-1).children ??= []).push(list);
          stack.push((last = { indent, kind, list }));
        }
        const item = { content: [] };
        last.list.items.push(item);
        items.push({ item, label: m[4] ?? m[5], words: all[k].slice(m[0].length) });
      }
      for (const { item, label, words } of items) {
        const def = flat(inline(words));
        const name = label === undefined ? [] : flat(inline(label));
        item.content = name.length ? merge([{ type: 'strong', children: name }, ...(def.length ? [text(': ')] : []), ...def]) : def;
      }
      // Items as the spec has them: bare content, or { content, children }.
      const shape = (list) => {
        list.items = list.items.map(({ content, children }) => (children ? { content, children: children.map(shape) } : content));
        return list;
      };
      for (const list of lists) own(shape(list));
    } else if (INDENTED.test(l)) {
      const lines = [];
      for (; k < all.length && pay(k) && (BLANK.test(all[k]) || INDENTED.test(all[k])); k++) lines.push(all[k].replace(/^[ \t]+/, (lead) => ' '.repeat(width(lead))));
      while (BLANK.test(lines.at(-1) ?? 'x')) lines.pop();
      let margin = Infinity;
      for (const line of lines) if (!BLANK.test(line)) margin = Math.min(margin, /^ */.exec(line)[0].length);
      own({ type: 'code', value: lines.map((line) => line.slice(margin)).join('\n') });
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !BLANK.test(all[k]) && !INDENTED.test(all[k]) && !opens(all[k]); k++) words.push(all[k]);
      paragraph(words.join(' '));
    }
  }

  const notices = [...kept].map(([kind, { line, path, count }]) => ({ code: 'markup_kept_as_text', importer: 'rdoc', path, line, kind, count, fix: `:${kind}: is an RDoc directive with no doc form; it is not followed, no file is read and its words are kept` }));
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  return { doc: { blocks }, notices };
}
