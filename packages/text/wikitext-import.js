// SPDX-License-Identifier: Apache-2.0
// fromWikitext: a MediaWiki page's wikitext (MediaWiki, Fandom, a wiki's export; .wiki, .mediawiki) as a doc.
// Read line by line, the common subset:
//   = Title = to ====== Six ======            headings, the level the = count; a lone = heading first the doc's title
//   ''i'' '''b''' '''''both''''' <code>       em, strong, both, code
//   [[Page]] [[Page|words]]s                  wikilinks (links --check and graph follow them)
//   [[File:x.png|thumb|caption]]              an image, a figure when framed with a caption
//   [https://x words], a bare URL             links
//   * # *# and ; term : text                  lists nested by marker count; a definition a bold term then its text
//   {| … |} with ! |- || !!                   tables, a first row of ! cells the head
//   <ref>…</ref> <ref name=a /> <references/> [n] markers, one footnote block at <references/> (else at the end)
//   <syntaxhighlight lang> <source lang>      code with its lang; <pre> and lines opening with a space code
//   <nowiki>…</nowiki>                        its text as written
//   ---- and __TOC__                          a divider and a toc block
//   [[Category:Docs]]                         meta.tags
// A template {{name|a|b}} keeps its name and plain arguments as words, one notice per name; comments are left out.

import { budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const KEEP = '\uE001'; // <nowiki> text, by number
const REF = '\uE002'; // a <ref>'s marker, by its note's number
const CODE = '\uE003'; // a code tag's text, by number
const NOTES = '\uE004'; // <references/>
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026' };
const decode = (s) =>
  s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (m, d, x, n) => {
    const c = d ? Number(d) : x ? parseInt(x, 16) : undefined;
    return c !== undefined ? (c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m) : ENTITY[n.toLowerCase()] ?? m;
  });
const text = (value) => ({ type: 'text', value });
const blank = (l) => /^[ \t]*$/.test(l);
const lines = (s) => '\n'.repeat((s.match(/\n/g) ?? []).length);
const FILE_OPT = /^(?:thumb|thumbnail|frame|framed|frameless|border|left|right|center|centre|none|baseline|middle|sub|super|top|text-top|bottom|text-bottom|upright(?:\s*=?\s*[\d.]+)?|\d*(?:x\d+)?\s*px|(?:alt|link|page|class|lang|upright)\s*=.*)$/is;
const FRAMED = /^(?:thumb|thumbnail|frame|framed)$/i;
const MARKS = /^([*#;:]+)[ \t]*(.*)$/;
const FIRST = /^(?:={1,6}.*=[ \t]*$|-{4,}|[*#;:]|[ \t]*\{\||[ \t]*__TOC__[ \t]*$| |\uE003\d+\uE003[ \t]*$|[ \t]*\uE004)/;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.type === 'text' && last?.type === 'text') last.value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}

/** A run of inline nodes with spaces collapsed and trimmed at both ends. */
function tidy(nodes) {
  const out = merge(nodes.map((n) => (n.type === 'text' ? text(n.value.replace(/[ \t\n]+/g, ' ')) : n)));
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}

/** Inline nodes with each file node as its alt text: inside a mark or link, a list item, a cell or a heading. */
const unfile = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.image.alt ?? '') : n)));
const flat = (nodes) => tidy(unfile(nodes));
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');

/** `s` split at each | outside [[ ]], [ ] and { }. */
function pipes(s) {
  const out = [''];
  let depth = 0;
  for (const c of s) {
    if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && depth > 0) depth--;
    if (c === '|' && depth === 0) out.push('');
    else out[out.length - 1] += c;
  }
  return out;
}

/** Where `s`'s first : outside [[ ]] and [ ] is, not one of ://; else -1. */
function colon(s) {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '[') depth++;
    else if (s[i] === ']' && depth > 0) depth--;
    else if (s[i] === ':' && depth === 0 && !s.startsWith('//', i + 1)) return i;
  }
  return -1;
}

/**
 * A MediaWiki page's wikitext as { doc, notices }: the doc { title?, meta?: { tags }, blocks } and one notice { code: 'wikitext_template_kept', name, path, line, fix } per template name.
 * `limits` are readMarkdown's (merged over IMPORT_WORK): the import's work is counted on one meter
 * (import-work.js), and from the block where it passes the budget the rest of the text is one
 * paragraph of plain text with one { code: 'import_work_spent', rule: 'budget', path, line, lines } notice.
 */
export function fromWikitext(wikitext, limits) {
  const meter = meterFor(limits);
  const kept = [];
  const code = [];
  const notes = [];
  const named = new Map();
  const tags = [];
  const found = [];
  // Code tags and <nowiki> first, as written; then comments, templates and refs. Each keeps its line count.
  let src = (typeof wikitext === 'string' ? wikitext : '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/<(syntaxhighlight|source|pre)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi, (m, tag, attrs, body) => {
      const lang = /\blang\s*=\s*["']?([\w+#.-]+)/i.exec(attrs)?.[1];
      code.push({ value: (tag.toLowerCase() === 'pre' ? decode(body) : body).replace(/^\n|\n[ \t]*$/g, ''), ...(lang && tag.toLowerCase() !== 'pre' ? { lang: lang.toLowerCase() } : {}) });
      return `${CODE}${code.length - 1}${CODE}${lines(m)}`;
    })
    .replace(/<nowiki>([\s\S]*?)<\/nowiki>|<nowiki\s*\/>/gi, (m, body) => (body === undefined ? '' : (kept.push(decode(body)), `${KEEP}${kept.length - 1}${KEEP}`)))
    .replace(/<!--[\s\S]*?(?:-->|$)/g, lines);
  for (let before = ''; before !== src;) {
    before = src;
    src = src.replace(/\{\{([^{}]*)\}\}/g, (m, inner, at) => {
      const [first, ...args] = pipes(inner).map((p) => p.trim());
      const name = first.replace(/^(?:subst|safesubst|msgnw|Template):/i, '').trim();
      if (/^(?:reflist|references)$/i.test(name)) return `${NOTES}${lines(m)}`;
      if (name === '') return lines(m);
      if (!found.some((f) => f.name === name)) found.push({ name, line: src.slice(0, at).split('\n').length });
      const plainArgs = args.filter((a) => a !== '' && !/^[^=[\]]*=/.test(a));
      return `${plainArgs.length ? `${name}: ${plainArgs.join(', ')}` : name}${lines(m)}`;
    });
  }
  src = src
    .replace(/<ref\b([^>]*?)\/>|<ref\b([^>]*)>([\s\S]*?)<\/ref\s*>/gi, (m, lone, attrs, body) => {
      const name = /\bname\s*=\s*["']?([^"'/>]+?)["']?\s*(?:\/|$|\s\w+=)/i.exec(lone ?? attrs ?? '')?.[1]?.trim();
      let n = name && named.get(name);
      if (!n) {
        notes.push(body ?? '');
        n = notes.length;
        if (name) named.set(name, n);
      } else if (body && !notes[n - 1]) notes[n - 1] = body;
      return `${REF}${n}${REF}${lines(m)}`;
    })
    .replace(/<references\b[^>]*?\/>|<references\b[^>]*>[\s\S]*?<\/references\s*>/gi, (m) => `${NOTES}${lines(m)}`);

  // ''''' ''' '' (an edge ' left for the outer run), [[ ]] with one level of [[ ]] or [ ] inside, [url words], a bare URL, <code>, <br>, held text, magic words.
  const INLINE = /'''''(?!')(.+?)(?<!')'''''(?!')|'''(?!')(.+?)(?<!')'''(?!')|''(?!')(.+?)(?<!')''(?!')|\[\[((?:[^[\]]|\[\[[^[\]]*\]\]|\[[^[\]]*\])+)\]\]([a-z]*)|\[((?:https?|ftp|mailto):[^\s\]]+)(?:[ \t]+([^\]]*))?\]|((?:https?|ftp):\/\/[^\s<>[\]{}|"]*[^\s<>[\]{}|"'.,;:!?)])|<(code|tt)>([\s\S]*?)<\/\9>|<br\s*\/?>|\uE001(\d+)\uE001|\uE002(\d+)\uE002|\uE003(\d+)\uE003|\uE004|__[A-Z]+__/g;
  // Text as written, each held piece (nowiki, code, a ref's marker) put back as its words.
  const plainText = (s) => s.replace(/\uE001(\d+)\uE001|\uE002(\d+)\uE002|\uE003(\d+)\uE003|\uE004/g, (m, k, r, c) => (k !== undefined ? kept[Number(k)] ?? '' : r !== undefined ? `[${r}]` : c !== undefined ? code[Number(c)]?.value ?? '' : ''));

  function inline(s, linked = false) {
    if (!meter.spend(s.length + 1)) return s ? [text(decode(plainText(s)))] : [];
    const out = [];
    let at = 0;
    const re = new RegExp(INLINE);
    for (let m; (m = re.exec(s));) {
      out.push(text(decode(s.slice(at, m.index))));
      at = re.lastIndex;
      const isLink = m[4] !== undefined || m[6] !== undefined || m[8] !== undefined;
      if (linked && isLink) out.push(text(m[0]));
      else if (m[1] !== undefined) out.push({ type: 'strong', children: [{ type: 'em', children: unfile(inline(m[1], linked)) }] });
      else if (m[2] !== undefined) out.push({ type: 'strong', children: unfile(inline(m[2], linked)) });
      else if (m[3] !== undefined) out.push({ type: 'em', children: unfile(inline(m[3], linked)) });
      else if (m[4] !== undefined) {
        for (const node of wiki(pipes(m[4]), m[5])) out.push(node);
      } else if (m[6] !== undefined) {
        const href = safeUrl(m[6]);
        const words = m[7]?.trim() || m[6];
        out.push(href === null ? text(words) : { type: 'link', href, children: unfile(inline(words, true)) });
      } else if (m[8] !== undefined) out.push({ type: 'link', href: m[8], children: [text(m[8])] });
      else if (m[9] !== undefined) out.push({ type: 'code', value: plain(inline(m[10], true)) });
      else if (m[11] !== undefined) out.push(text(kept[Number(m[11])] ?? ''));
      else if (m[12] !== undefined) out.push(text(`[${m[12]}]`));
      else if (m[13] !== undefined) out.push({ type: 'code', value: code[Number(m[13])]?.value ?? '' });
      else out.push(text(m[0].startsWith('<br') ? ' ' : ''));
    }
    out.push(text(decode(s.slice(at))));
    return merge(out);
  }

  /** [[…]]'s parts as nodes: a category a tag (no node), a file one { type: 'file' } node, else a wikilink. */
  function wiki([first, ...rest], trail) {
    const target = first.trim();
    if (/^(?:Category):/i.test(target)) {
      const tag = target.replace(/^[^:]*:/, '').trim();
      if (tag && !tags.includes(tag)) tags.push(tag);
      return [];
    }
    if (/^(?:File|Image):/i.test(target)) {
      const src = safeImageUrl(target.replace(/^[^:]*:/, '').trim().replace(/ /g, '_'));
      const opts = rest.map((o) => o.trim());
      const caption = tidy(inline(opts.filter((o) => o !== '' && !FILE_OPT.test(o)).at(-1) ?? ''));
      const alt = opts.find((o) => /^alt\s*=/i.test(o))?.replace(/^alt\s*=\s*/i, '');
      const size = /^(\d*)(?:x(\d+))?\s*px$/i.exec(opts.find((o) => /^\d*(?:x\d+)?\s*px$/i.test(o)) ?? '');
      if (src === null) return caption;
      const image = { type: 'image', src, ...(alt || caption.length ? { alt: alt || plain(caption) } : {}), ...(size?.[1] ? { width: Number(size[1]) } : {}), ...(size?.[2] ? { height: Number(size[2]) } : {}) };
      return [{ type: 'file', image, caption: opts.some((o) => FRAMED.test(o)) ? plain(caption) : '' }];
    }
    const page = target.replace(/^:/, '');
    const words = rest.length && rest.join('|').trim() !== '' ? rest.join('|') : page;
    return page === '' ? [text(`[[${first}]]`)] : [{ type: 'wikilink', target: page, children: unfile(inline(`${words}${trail}`, true)) }];
  }

  const all = src.split('\n');
  const blocks = [];
  const starts = [];
  const own = (b, line) => {
    blocks.push(b);
    starts.push(line);
  };
  let notesAt = null;
  let cut = null;
  const counted = all.at(-1) === '' ? all.length - 1 : all.length;
  // Each block is charged the bytes of its lines; past the budget the rest is one paragraph of plain
  // text. The block that passed it kept the rest of its words as text, so the notice starts there.
  let last = null;
  const passed = (k, at) => {
    if (!cut && k < counted) cut = { ...budgetNotice(meter, '/blocks', k + 1, counted - k), at };
  };
  let k = 0;
  for (let charged = 0; k < all.length;) {
    for (; charged < k; charged++) meter.spend(all[charged].length + 1);
    if (meter.over) {
      const words = decode(plainText(all.slice(k).join(' '))).replace(/\s+/g, ' ').trim();
      if (last !== null) passed(last, last + 1);
      if (words) own({ type: 'paragraph', content: [text(words)] }, k + 1);
      passed(k, words ? k + 1 : null);
      break;
    }
    last = k;
    const l = all[k];
    const line = k + 1;
    let m;
    if (blank(l)) k++;
    else if ((m = /^(={1,6})(.+)\1[ \t]*$/.exec(l)) && m[2].trim()) {
      const content = flat(inline(m[2]));
      if (content.length) own({ type: 'heading', level: m[1].length, content }, line);
      k++;
    } else if (/^-{4,}/.test(l)) {
      own({ type: 'divider' }, line);
      all[k] = l.replace(/^-+/, '');
      if (blank(all[k])) k++;
    } else if (/^[ \t]*__TOC__[ \t]*$/.test(l)) {
      own({ type: 'toc' }, line);
      k++;
    } else if ((m = /^\uE003(\d+)\uE003[ \t]*$/.exec(l))) {
      own({ type: 'code', ...code[Number(m[1])] }, line);
      k++;
    } else if (/^[ \t]*\uE004/.test(l)) {
      if (!notesAt) own((notesAt = { type: 'footnote', notes: [] }), line);
      k++;
    } else if (/^[ \t]*\{\|/.test(l)) {
      let j = k + 1;
      for (let depth = 1; j < all.length && depth > 0; j++) depth += /^[ \t]*\{\|/.test(all[j]) ? 1 : /^[ \t]*\|\}/.test(all[j]) ? -1 : 0;
      own(table(all.slice(k + 1, j - 1)), line);
      k = j;
    } else if (MARKS.test(l)) {
      const entries = [];
      for (; k < all.length && (m = MARKS.exec(all[k])); k++) entries.push({ marks: m[1].slice(0, 8), words: m[2] });
      for (const b of list(entries, 0)) own(b, line);
    } else if (l.startsWith(' ')) {
      const body = [];
      for (; k < all.length && all[k].startsWith(' ') && !blank(all[k]); k++) body.push(all[k].slice(1));
      own({ type: 'code', value: decode(body.join('\n').replace(/\uE001(\d+)\uE001/g, (x, n) => kept[Number(n)] ?? '')) }, line);
    } else {
      const words = [];
      do words.push(all[k++]);
      while (k < all.length && !blank(all[k]) && !FIRST.test(all[k]));
      // A paragraph; each file link in it an image or figure block of its own, where it stands.
      let run = [];
      const flush = () => {
        const content = tidy(run);
        if (content.length) own({ type: 'paragraph', content }, line);
        run = [];
      };
      for (const n of inline(words.join('\n'))) {
        if (n.type !== 'file') run.push(n);
        else {
          flush();
          own(n.caption ? { type: 'figure', child: n.image, caption: n.caption } : n.image, line);
        }
      }
      flush();
    }
  }

  /** A {| … |} table's inner lines as a table: |- parts rows, ! and | open cells, a first row of ! cells the head. */
  function table(rows) {
    const out = [];
    let row = null;
    for (const raw of rows) {
      const l = raw.trim();
      if (/^\|\+/.test(l) || /^\{\||^\|\}/.test(l)) continue;
      if (/^\|-/.test(l)) row = null;
      else if (/^[!|]/.test(l)) {
        const head = l[0] === '!';
        if (!row) out.push((row = []));
        for (const cell of l.slice(1).split(head ? /!!|\|\|/ : /\|\|/)) {
          const parts = pipes(cell);
          row.push({ head, words: parts.length > 1 ? parts.slice(1).join('|') : cell });
        }
      } else if (row?.length) row.at(-1).words += `\n${raw}`;
    }
    const cells = (r) => r.map((c) => flat(inline(c.words)));
    const filled = out.filter((r) => r.length);
    const hasHead = filled.length > 1 && filled[0].every((c) => c.head);
    return { type: 'table', ...(hasHead ? { head: cells(filled[0]) } : {}), rows: filled.slice(hasHead ? 1 : 0).map(cells) };
  }

  /** List lines from depth `d` as list blocks: one list per run of the same kind (# ordered, * bulleted, ; : definitions). */
  function list(entries, d) {
    const kind = (c) => (c === '#' ? '#' : c === '*' ? '*' : ';');
    const out = [];
    let cur = null;
    let item = null;
    for (let i = 0; i < entries.length;) {
      const { marks, words } = entries[i];
      if (!cur || kind(marks[d]) !== cur.kind) {
        out.push((cur = { kind: kind(marks[d]), items: [] }));
        item = null;
      }
      if (marks.length > d + 1) {
        let j = i;
        while (j < entries.length && entries[j].marks.length > d + 1 && kind(entries[j].marks[d]) === cur.kind) j++;
        if (!item) cur.items.push((item = { content: [], children: [] }));
        for (const child of list(entries.slice(i, j), d + 1)) item.children.push(child);
        i = j;
        continue;
      }
      i++;
      if (marks[d] === ';') {
        const cut = colon(words);
        const [term, def] = cut < 0 ? [words, ''] : [words.slice(0, cut), words.slice(cut + 1)];
        cur.items.push((item = { content: [{ type: 'strong', children: flat(inline(term)) }], children: [], term: !def.trim() }));
        if (def.trim()) item.content = merge([...item.content, text(': '), ...flat(inline(def))]);
      } else if (marks[d] === ':' && item?.term) {
        item.content = merge([...item.content, text(': '), ...flat(inline(words))]);
        item.term = false;
      } else cur.items.push((item = { content: flat(inline(words)), children: [] }));
    }
    return out.map((l) => ({
      type: 'list',
      ordered: l.kind === '#',
      items: l.items.map((it) => (it.children.length ? { content: it.content, children: it.children } : it.content)),
    }));
  }

  if (meter.over && last !== null) passed(last, last + 1);

  if (notes.length) {
    if (!notesAt) own((notesAt = { type: 'footnote', notes: [] }), all.length);
    notesAt.notes = notes.map((n) => ({ text: plain(flat(inline(n))) }));
  } else if (notesAt) {
    starts.splice(blocks.indexOf(notesAt), 1);
    blocks.splice(blocks.indexOf(notesAt), 1);
  }
  // A lone = heading, first, is the page's title.
  let title;
  if (blocks[0]?.type === 'heading' && blocks[0].level === 1 && blocks.filter((b) => b.type === 'heading' && b.level === 1).length === 1) {
    title = plain(blocks.shift().content);
    starts.shift();
  }
  const pathOf = (line) => `/blocks/${Math.max(0, starts.findLastIndex((s) => s <= line))}`;
  const doc = { ...(title ? { title } : {}), ...(tags.length ? { meta: { tags } } : {}), blocks };
  const notices = found.map(({ name, line }) => ({ code: 'wikitext_template_kept', name, path: pathOf(line), line, fix: `the {{${name}}} template has no doc form; its name and plain arguments are kept as text` }));
  if (cut) {
    const { at, ...notice } = cut;
    notices.push(at === null ? notice : { ...notice, path: pathOf(at) });
  }
  return { doc, notices };
}
