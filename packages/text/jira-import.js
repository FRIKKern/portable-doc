// SPDX-License-Identifier: Apache-2.0
// fromJira: Jira wiki markup, the text of a Jira issue or a Confluence-wiki comment, as a doc; what
// toJira (jira.js) writes reads back with its words. Read line by line:
//   h1. to h6.                            headings
//   *b* _i_ -s- +u+ {{mono}} ^sup^ ~sub~  strong, em, strike, underline, code, and text marked sup or sub
//   [words|url] [url] and bare addresses  links when safeUrl keeps them, else their words; [words|url|tip] a
//                                         link with the tip its title
//   * # and - items, nested by repeat     lists, ** and #* one level down (8 at most); a list each of whose
//                                         items opens with (/) or (x), as toJira writes a checklist, is that
//                                         checklist, (/) done
//   ||head|| and |cell| rows              a table, a first row of head cells its head
//   {code:lang} {noformat}                code; {quote} and bq. blockquotes; ---- a divider
//   {info} {tip} {note} {warning} {panel} callouts with their tone and title=
//   !url! and !url|alt=…!                 images, kept as their address and never fetched; a path out of
//                                         the folder (..) is its words
//   \x and &#n;                           the character
// Any other {macro} is dropped and its words kept, one markup_kept_as_text notice per name. Every line is
// charged to the import's work meter (import-work.js) before it is read, every inline run, table cell,
// macro body and closer search too; where the work passes the budget the rest is one plain paragraph
// with the budget's notice. A closer search starts where the last one for that macro stopped.

import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { linkTitle, safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const ITEM = /^[ \t]*(?:([*#]+)|-)[ \t]+(.*)$/;
const OPEN = /^[ \t]*\{(code|noformat|quote|panel|info|tip|note|warning)(?::([^{}\n]*))?\}(.*)$/i;
const TONES = { info: 'info', panel: 'info', tip: 'success', note: 'warning', warning: 'danger' };
const TOKEN = /\\[^]|\{\{|\}\}|\{[*_\-+^~]\}|[*_\-+^~|[\]!]|\{[A-Za-z][\w-]*(?::[^{}\n]*)?\}|&(?:#\d{1,7}|#x[0-9a-f]{1,6}|amp|lt|gt|quot|apos);|(?:https?|ftp):\/\/[^\s<>()[\]{}|!"'\\*]+/gi;
const SPECIAL = /[\\{}*_\-+^~|[\]!&:]/;
const MARK = { '*': 'strong', _: 'em', '-': 'strike', '+': 'underline', '^': 'sup', '~': 'sub' };
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const WORD = /[\p{L}\p{N}]/u;
const MOST_MARKERS = 8;
// How Jira shows a pasted address, where a link's tip would stand: never words.
const SHOWN_AS = /^smart-(?:link|card|embed)$/i;
// What sits between the ! of an image: an address with no space or |, then its options after a |.
const IMAGE_BODY = /^[^\s|]+(?:\|.*)?$/;
// The box toJira opens a checklist item with: (/) done, (x) not, then a space or the line's end.
const BOX = /^(\(\/\)|\(x\))(?:[ \t]+|$)/;

const entity = (e) => {
  const code = e[1] !== '#' ? null : e[2] === 'x' || e[2] === 'X' ? parseInt(e.slice(3), 16) : parseInt(e.slice(2), 10);
  return code === null ? ENTITY[e.slice(1, -1).toLowerCase()] : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\uFFFD';
};
const decode = (s) => s.replace(/\\([^])|&(?:#\d{1,7}|#x[0-9a-f]{1,6}|amp|lt|gt|quot|apos);/gi, (m, ch) => (ch === undefined ? entity(m) : ch));
function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
const alt = (image) => image.alt || image.src;
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : n.type === 'file' ? alt(n.image) : plain(n.children ?? []))).join('');
// Inline nodes on one line: images as their alt or address, whitespace runs one space, the ends trimmed.
function flat(nodes) {
  const out = merge(nodes.map((n) => (n.type === 'file' ? text(alt(n.image)) : n.type === 'text' && !n.marks ? text(n.value.replace(/\s+/g, ' ')) : n)));
  if (out[0]?.type === 'text' && !out[0].marks) out[0].value = out[0].value.trimStart();
  if (out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value = out.at(-1).value.trimEnd();
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const params = (s) => Object.fromEntries((s ?? '').split('|').map((p) => p.split('=')).map(([k, ...v]) => (v.length ? [k.trim().toLowerCase(), decode(v.join('=').trim())] : ['', k.trim()])));

/** Jira wiki markup as { doc, notices }. `limits`: the import's limits or meter. Never throws. */
export function fromJira(jira, limits) {
  const meter = meterFor(limits);
  let src = typeof jira === 'string' ? jira.replace(/^\uFEFF/, '') : '';
  if (src.includes('\r')) src = src.replace(/\r\n?/g, '\n');
  const lines = src.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const all = lines.slice();
  const notices = [];
  const named = new Set();
  let cut = null;
  let here = 0;

  function inline(s, linked = false) {
    if (!meter.spend(s.length + 1)) return [text(s)];
    if (!SPECIAL.test(s)) return [text(s)];
    const space = (i) => i < 0 || i >= s.length || /\s/.test(s[i]);
    // A braced marker ({*}) opens or closes beside a word too, as Jira reads it.
    const opensAt = (k) => !space(k.end) && (k.braced || k.v === '^' || k.v === '~' || k.at === 0 || !WORD.test(s[k.at - 1]));
    const closesAt = (k) => !space(k.at - 1) && (k.braced || k.v === '^' || k.v === '~' || !WORD.test(s[k.end] ?? ''));
    // A bare address takes _ - + ^ ~, so one ending a marked run (_see https://a.example/b_) would swallow
    // its closers: past any . , : ; ? at its end, the address gives back the last characters that close marks
    // still open, innermost first (_-see https://a.example/b-_.). Open marks are a stack: one closing closes
    // every mark opened inside it too. Marks inside {{code}}, a [link] or an !image! open nothing outside it;
    // an address in a [link]'s words gives back closers of marks opened in those words, one in {{code}} or an
    // !image! keeps every character. A mark there closes only a mark opened in the same span (`within`, read
    // by `after`), so a closer inside never ends a mark opened outside. One pass; each stack holds each mark
    // once, so at most six characters of an address are tried.
    const found = [...s.matchAll(TOKEN)].map((m) => (m[0].length === 3 && m[0][0] === '{' && MARK[m[0][1]] ? { at: m.index, end: m.index + 3, v: m[0][1], braced: true } : { at: m.index, end: m.index + m[0].length, v: m[0] }));
    // Each span opener's closer: the next }} ] or ! token after it, by one pass from the end.
    const PAIR = { '{{': '}}', '[': ']', '!': '!' };
    const ahead = { '}}': -1, ']': -1, '!': -1 };
    const shutBy = new Array(found.length).fill(-1);
    for (let i = found.length - 1; i >= 0; i--) {
      const v = found[i].v;
      if (PAIR[v]) shutBy[i] = ahead[PAIR[v]];
      if (v in ahead) ahead[v] = i;
    }
    const toks = [];
    const stack = [];
    const held = {};
    const closeTo = (v, list, has) => {
      for (let c; (c = list.pop()) !== undefined;) {
        has[c] = false;
        if (c === v) break;
      }
    };
    // Each token's span: the index in `found` of the {{ [ or ! it sits in, else -1.
    const within = [];
    let shut = -1;
    let span = -1;
    // Each token's last | at or before it, by one pass: a [link]'s words end at the last | before its ].
    const lastBar = new Array(found.length);
    found.forEach((k, i) => (lastBar[i] = k.v === '|' ? i : i ? lastBar[i - 1] : -1));
    // Marks open in a [link]'s words, as `stack` and `held` are outside, and where the words end (`bar`)
    // and a {{code}} or !image! in them ends (`inner`).
    const words = [];
    const wordsHeld = {};
    let bar = -1;
    let inner = -1;
    let innerAt = -1;
    // An address with marks open: past any . , : ; ? at its end, the longest run of its last characters
    // that closes them one by one is given back as those closers, in span `inSpan`.
    const giveBack = (k, list0, has0, inSpan) => {
      const least = k.v.indexOf('//') + 3;
      let e = k.v.length;
      while (e > least && '.,:;?'.includes(k.v[e - 1])) e--;
      let r = e;
      while (r > least && e - r < list0.length && MARK[k.v[r - 1]]) r--;
      for (let from = r; from < e; from++) {
        const list = list0.slice();
        const has = { ...has0 };
        let x = from;
        for (; x < e && has[k.v[x]] && closesAt({ at: k.at + x, end: k.at + x + 1, v: k.v[x] }); x++) closeTo(k.v[x], list, has);
        if (x < e) continue;
        toks[toks.length - 1] = { ...k, end: k.at + from, v: k.v.slice(0, from) };
        for (let y = from; y < e; y++) (toks.push({ at: k.at + y, end: k.at + y + 1, v: k.v[y] }), within.push(inSpan));
        list0.length = 0;
        for (const c of list) list0.push(c);
        Object.assign(has0, has);
        return;
      }
    };
    const mark = (k, list, has) => {
      if (has[k.v] && closesAt(k)) closeTo(k.v, list, has);
      else if (!has[k.v] && opensAt(k)) (list.push(k.v), (has[k.v] = true));
    };
    found.forEach((k, i) => {
      toks.push(k);
      within.push(i <= shut ? span : -1);
      if (i <= shut) {
        // In a [link]'s words (up to its last |) an address is no link, so a closer at its end closes a mark
        // opened there, as it does outside: [_see https://a.example/b_|url] reads em. A link with no | has no
        // words to read, and its address after the | keeps every character.
        // A {{code}} or !image! in the words keeps its characters and opens or closes none of theirs.
        // Its marks are paired in a span of their own (`within`), so a closer there never ends a mark of the words.
        if (found[span].v !== '[' || i >= bar) return;
        if (i <= inner) {
          if (i < inner) within[within.length - 1] = innerAt;
          return;
        }
        const j = shutBy[i];
        if ((k.v === '{{' || k.v === '!') && j > i && j < bar && (k.v !== '!' || IMAGE_BODY.test(s.slice(k.end, found[j].at)))) [inner, innerAt] = [j, i];
        else if (MARK[k.v]) mark(k, words, wordsHeld);
        else if (/^[a-z]+:/i.test(k.v) && words.length) giveBack(k, words, wordsHeld, span);
        return;
      }
      const j = shutBy[i];
      if (j > i && (k.v !== '!' || IMAGE_BODY.test(s.slice(k.end, found[j].at)))) {
        [shut, span] = [j, i];
        closeTo(undefined, words, wordsHeld);
        bar = k.v === '[' && lastBar[j] > i ? lastBar[j] : -1;
      } else if (MARK[k.v]) mark(k, stack, held);
      else if (/^[a-z]+:/i.test(k.v) && stack.length) giveBack(k, stack, held, -1);
    });
    const opens = (t) => opensAt(toks[t]);
    const closes = (t) => closesAt(toks[t]);
    // Each closer's token indexes, ascending: the first after `t` and the last before `b` by binary search.
    // A mark's closers are listed per span, so `after` finds one only in the span of its opener.
    const at = {};
    const key = (v, t) => (MARK[v] ? `${v}${within[t]}` : v);
    toks.forEach((k, t) => {
      if (MARK[k.v] ? closes(t) : k.v === '}}' || k.v === ']' || k.v === '!' || k.v === '|') (at[key(k.v, t)] ??= []).push(t);
    });
    const rank = (list, t) => {
      let lo = 0;
      let hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid] > t) hi = mid;
        else lo = mid + 1;
      }
      return lo;
    };
    const after = (v, t, b) => {
      const list = at[key(v, t)] ?? [];
      const i = rank(list, t);
      return i < list.length && list[i] < b ? list[i] : -1;
    };
    const before = (v, t, b) => {
      const list = at[v] ?? [];
      const i = rank(list, b - 1) - 1;
      return i >= 0 && list[i] > t ? list[i] : -1;
    };
    const build = (a, b, from, to, inLink) => {
      const out = [];
      let pos = from;
      for (let t = a; t < b; t++) {
        const k = toks[t];
        if (k.at > pos) out.push(text(s.slice(pos, k.at)));
        pos = k.end;
        const v = k.v;
        let c;
        if (v[0] === '\\') out.push(text(v === '\\\\' || v === '\\\n' ? ' ' : v[1]));
        else if (v[0] === '&') out.push(text(entity(v)));
        else if (/^[a-z]+:/i.test(v)) out.push(!inLink && safeUrl(v) ? { type: 'link', href: safeUrl(v), children: [text(v)] } : text(v));
        else if (MARK[v] && opens(t) && (c = after(v, t, b)) > t && toks[c].at > k.end) {
          // Raised and lowered text is plain words, as {{code}} is: a [words|url|tip] in it keeps its address and
          // its tip as words, and a [words|url] only its words.
          const kids = build(t + 1, c, k.end, toks[c].at, inLink || v === '^' || v === '~');
          out.push(v === '^' || v === '~' ? { type: 'text', value: plain(kids), marks: [MARK[v]] } : { type: MARK[v], children: kids });
          [t, pos] = [c, toks[c].end];
        } else if (v === '{{' && (c = after('}}', t, b)) > t) {
          out.push({ type: 'code', value: plain(build(t + 1, c, k.end, toks[c].at, true)) });
          [t, pos] = [c, toks[c].end];
        } else if (v === '[' && (c = after(']', t, b)) > t) {
          const url = (h) => (/^[#~^]/.test(h) ? null : safeUrl(h));
          let bar = before('|', t, c);
          let href = (bar < 0 ? s.slice(k.end, toks[c].at) : s.slice(toks[bar].end, toks[c].at)).trim();
          // [words|url|tip]: the part after the address is the link's tip, its title.
          let tip = '';
          const second = bar < 0 || url(href) ? -1 : before('|', t, bar);
          const target = second < 0 ? '' : s.slice(toks[second].end, toks[bar].at).trim();
          // An address holds no { or }: that bar is inside a {{code}} of the words.
          if (url(target) && !/[{}]/.test(target)) {
            if (!SHOWN_AS.test(href)) tip = plain(build(bar + 1, c, toks[bar].end, toks[c].at, true)).replace(/\s+/g, ' ').trim();
            // Where no link can stand the address stays among the words, and the tip after it.
            if (!inLink) [bar, href] = [second, target];
          }
          const words = bar < 0 ? [text(href)] : build(t + 1, bar, k.end, toks[bar].at, true);
          const safe = inLink ? null : url(href);
          // A tip a title can't hold whole is words after the link.
          const title = safe && linkTitle(tip) === tip ? tip : '';
          const shown = safe ? flat(words) : words;
          if (safe) out.push({ type: 'link', href: safe, ...(title ? { title } : {}), children: shown.length ? shown : [text(href)] });
          else for (const n of shown) out.push(n);
          if (tip !== title) out.push(text(safe ? ` (${tip})` : `|${tip}`));
          [t, pos] = [c, toks[c].end];
        } else if (v === '!' && (c = after('!', t, b)) > t && IMAGE_BODY.test(s.slice(k.end, toks[c].at))) {
          const [addr, ...rest] = s.slice(k.end, toks[c].at).split('|');
          const opts = Object.fromEntries(rest.join('|').split(',').map((p) => p.split('=')).map(([x, ...y]) => [x.trim().toLowerCase(), decode(y.join('=').trim())]));
          const url = decode(addr);
          const safe = /(?:^|[/\\])\.\.(?:[/\\]|$)/.test(url) ? null : safeImageUrl(url);
          const size = (n) => (/^\d+$/.test(opts[n] ?? '') && Number(opts[n]) > 0 ? { [n]: Number(opts[n]) } : {});
          const image = { type: 'image', src: safe, ...(opts.alt ? { alt: opts.alt } : {}), ...size('width'), ...size('height') };
          out.push(safe && !inLink ? { type: 'file', image } : text(opts.alt || url));
          [t, pos] = [c, toks[c].end];
        } else if (/^\{[A-Za-z]/.test(v)) {
          const name = /^\{([\w-]+)/.exec(v)[1].toLowerCase();
          if (!OPEN.test(`{${name}}`) && !named.has(name)) {
            named.add(name);
            notices.push({ code: 'markup_kept_as_text', importer: 'jira', path: '/blocks', line: here + 1, macro: name, fix: `the {${name}} macro has no doc form; its words are kept` });
          }
        } else out.push(text(k.braced ? `{${v}}` : v));
      }
      if (to > pos) out.push(text(s.slice(pos, to)));
      return merge(out);
    };
    return build(0, toks.length, 0, s.length, linked);
  }

  // Lines up to j charged once each, a list line once per level it sits in. False once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) {
      const item = ITEM.exec(all[charged]);
      meter.spend((Math.min(MOST_MARKERS, item?.[1]?.length ?? 1) + 1) * (all[charged].length + 2));
    }
    return !meter.over;
  };
  // Where {name} closes its macro on a line, or -1. A body read as markup reads \{ as a brace and
  // {{name}} as inline code, so neither closes it there, but \{{name} does: its first { is the brace.
  // A {code} or {noformat} body is raw, so any {name}.
  const keys = {};
  const keyAt = (line, name) => {
    const re = (keys[name] ??= new RegExp(`\\{${name}\\}`, 'gi'));
    const raw = name === 'code' || name === 'noformat';
    // Whether the character at `at` is escaped: an odd run of \ just before it.
    const escaped = (at) => {
      let slashes = 0;
      while (line[at - 1 - slashes] === '\\') slashes++;
      return slashes % 2 === 1;
    };
    for (re.lastIndex = 0; re.exec(line) !== null;) {
      const i = re.lastIndex - name.length - 2;
      if (raw || (line[i - 1] === '{' ? escaped(i - 1) : !escaped(i))) return i;
    }
    return -1;
  };
  // The first line from `from` holding {name}, each line read once per name: queries only move forward.
  const seen = {};
  const closer = (name, from) => {
    const memo = (seen[name] ??= { hit: -1 });
    if (memo.hit >= from && memo.hit < all.length && keyAt(all[memo.hit], name) >= 0) return memo.hit;
    for (let j = Math.max(from, memo.hit + 1); j < all.length; j++) {
      if (!meter.spend(all[j].length + 2)) return -1;
      if (keyAt(all[j], name) >= 0) return (memo.hit = j);
    }
    memo.hit = Infinity;
    return -1;
  };
  const closeAt = (m, k) => (keyAt(m[3], m[1].toLowerCase()) >= 0 ? k : closer(m[1].toLowerCase(), k + 1));
  const starter = (l) => BLANK.test(l) || /^[ \t]*(?:h[1-6]\.[ \t]|bq\.[ \t]|-{4,}[ \t]*$|\|)/.test(l) || OPEN.test(l) || ITEM.test(l);

  function paragraph(words, out) {
    let run = [];
    const flush = () => {
      const content = flat(run);
      if (content.length) out.push({ type: 'paragraph', content });
      run = [];
    };
    for (const n of inline(words)) {
      if (n.type !== 'file') run.push(n);
      else (flush(), out.push(n.image));
    }
    flush();
  }

  // The blocks of lines [from, to).
  function parse(from, to) {
    const out = [];
    for (let k = from, c; k < to && cut === null;) {
      here = k;
      if (!pay(k)) {
        cut = k;
        break;
      }
      const l = all[k];
      let m;
      if (BLANK.test(l)) k++;
      else if ((m = /^[ \t]*h([1-6])\.[ \t]+(.*)$/.exec(l))) {
        const content = flat(inline(m[2]));
        if (content.length) out.push({ type: 'heading', level: Number(m[1]), content });
        k++;
      } else if (/^[ \t]*-{4,}[ \t]*$/.test(l)) (out.push({ type: 'divider' }), k++);
      else if ((m = /^[ \t]*bq\.[ \t]+(.*)$/.exec(l))) {
        const content = flat(inline(m[1]));
        if (content.length) out.push({ type: 'blockquote', content });
        k++;
      } else if ((m = OPEN.exec(l)) && (c = closeAt(m, k)) >= 0 && c < to) {
        // The body: the opener's line after it to the closer's line before it; what follows the closer a paragraph.
        const name = m[1].toLowerCase();
        const last = c === k ? m[3] : all[c];
        const end = keyAt(last, name);
        const tail = last.slice(end + name.length + 2);
        meter.spend(m[3].length);
        all[k] = m[3];
        all[c] = last.slice(0, end);
        if (!pay(c)) {
          cut = k;
          break;
        }
        const p = params(m[2]);
        if (name === 'code' || name === 'noformat') {
          const value = all.slice(k, c + 1).join('\n').replace(/^[ \t]*\n|\n[ \t]*$/g, '');
          const lang = (p.language ?? p.lang ?? p[''] ?? '').toLowerCase();
          if (value.trim()) out.push({ type: 'code', value, ...(name === 'code' && lang && lang !== 'none' ? { lang } : {}) });
        } else {
          const inner = parse(k, c + 1);
          if (name === 'quote') {
            const paras = inner.filter((b) => b.type === 'paragraph').map((b) => b.content);
            const said = paras.at(-1);
            const cite = paras.length > 1 && said.length === 1 && said[0].type === 'text' && said[0].value.startsWith('\u2014 ') ? paras.pop()[0].value.slice(2).trim() : '';
            const content = merge(paras.flatMap((q, i) => (i ? [text('\n'), ...q] : q)));
            if (content.length || cite) out.push({ type: 'blockquote', content, ...(cite ? { cite } : {}) });
            for (const b of inner) if (b.type !== 'paragraph') out.push(b);
          } else {
            const lead = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
            out.push({ type: 'callout', tone: TONES[name], ...(p.title ? { title: p.title } : {}), content: lead, ...(inner.length ? { slots: { body: inner } } : {}) });
          }
        }
        if (cut !== null) break;
        if (!BLANK.test(tail)) paragraph(tail, out);
        k = c + 1;
      } else if (/^[ \t]*\|/.test(l)) {
        const rows = [];
        for (; k < to && /^[ \t]*\|/.test(all[k]); k++) {
          here = k;
          const row = pay(k) && cells(all[k].trim());
          if (!row) {
            cut = k;
            break;
          }
          if (row.length) rows.push(row);
        }
        const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
        const head = rows.length > 1 && rows[0].every((x) => x.head);
        const fill = (r) => r.map((x) => x.content).concat(Array.from({ length: width - r.length }, () => []));
        if (rows.length) out.push({ type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) });
      } else if (ITEM.test(l)) {
        const stack = [];
        // Each list of this run with each item's (/) or (x) box, '' for an item with none.
        const made = [];
        const boxes = new Map();
        for (; k < to && pay(k) && (m = ITEM.exec(all[k])); k++) {
          const marks = (m[1] ?? '*').slice(0, MOST_MARKERS);
          while (stack.length > marks.length || (stack.length && stack.some((s, i) => s.ordered !== (marks[i] === '#')))) stack.pop();
          while (stack.length < marks.length) {
            const list = { type: 'list', ordered: marks[stack.length] === '#', items: [] };
            const parent = stack.at(-1);
            if (!parent) out.push(list);
            else {
              if (!parent.items.length) (parent.items.push([]), boxes.get(parent).push(''));
              if (Array.isArray(parent.items.at(-1))) parent.items[parent.items.length - 1] = { content: parent.items.at(-1), children: [] };
              parent.items.at(-1).children.push(list);
            }
            stack.push(list);
            made.push(list);
            boxes.set(list, []);
          }
          here = k;
          // The box is read apart from the words, which are read once: it holds no markup, so they read the same.
          const box = BOX.exec(m[2]);
          stack.at(-1).items.push(flat(inline(box ? m[2].slice(box[0].length) : m[2])));
          boxes.get(stack.at(-1)).push(box ? box[1] : '');
        }
        // A list each of whose items has a box is a checklist, (/) done; in any other list a box is its words.
        for (const list of made) {
          const box = boxes.get(list);
          const task = box.every((b) => b !== '');
          list.items = list.items.map((it, i) => {
            if (task) return Array.isArray(it) ? { content: it, checked: box[i] === '(/)' } : { content: it.content, checked: box[i] === '(/)', children: it.children };
            if (box[i] === '') return it;
            const content = Array.isArray(it) ? it : it.content;
            const back = merge([text(content.length ? `${box[i]} ` : box[i]), ...content]);
            return Array.isArray(it) ? back : { ...it, content: back };
          });
          if (task) list.task = true;
        }
      } else {
        const words = [l];
        for (k++; k < to && pay(k) && !starter(all[k]); k++) words.push(all[k]);
        paragraph(words.map((w) => w.replace(/^[ \t]*\u200b/, '')).join('\n'), out);
      }
    }
    return out;
  }

  /** A row's cells, split at each | and || outside [ ] and {{ }} and past a \ escape; a cell after || a head cell. Null past the budget. */
  function cells(row) {
    let bars = 0;
    for (let i = row.indexOf('|'); i >= 0; i = row.indexOf('|', i + 1)) bars++;
    if (!meter.spend(bars * CELL_WORK)) return null;
    const out = [];
    let depth = 0;
    let from = -1;
    let head = false;
    for (let i = 0; i <= row.length; i++) {
      const ch = row[i];
      if (ch === '\\') i++;
      else if (ch === '[' || (ch === '{' && row[i + 1] === '{')) (depth++, (i += ch === '{' ? 1 : 0));
      else if ((ch === ']' || (ch === '}' && row[i + 1] === '}')) && depth > 0) (depth--, (i += ch === '}' ? 1 : 0));
      else if (i === row.length || (depth === 0 && row[i] === '|')) {
        if (from >= 0 && (i < row.length || row.slice(from).trim())) out.push({ head, words: row.slice(from, i) });
        head = row[i + 1] === '|';
        from = i + (head ? 2 : 1);
        if (head) i++;
      }
    }
    return out.map((x) => ({ head: x.head, content: flat(inline(x.words.trim())) }));
  }

  const blocks = parse(0, all.length);
  if (cut !== null) {
    let at = 0;
    for (let i = 0; i < cut; i++) at += lines[i].length + 1;
    const rest = src.slice(at).trim();
    if (rest) blocks.push({ type: 'paragraph', content: [text(rest)] });
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, cut + 1, lines.length - cut));
  }
  return { doc: { blocks }, notices };
}
