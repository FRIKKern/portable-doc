// SPDX-License-Identifier: Apache-2.0
// fromRst: a reStructuredText file (a Sphinx page, .rst) as a doc. Read line by line, the common subset:
//   Title / =====, overlined too            headings, levels in the order their adornments are first seen;
//                                           the first title, when no other uses its adornment, the doc's title
//   .. _label:                              the next block's id, its case kept; :ref:`label` a #label link to it
//   :field: value at the top                meta
//   - * + bullets, 1. #. (1) 1) numbers     lists, nested by indent (a first number other than 1 its start)
//   para:: and .. code-block:: lang         code (.. code:: and .. sourcecode:: too)
//   +---+ grid and ===  === simple tables   tables, the rows above +===+ or between the first two borders the head
//   .. list-table::                         a table, its first row the head under :header-rows:
//   .. note:: tip warning danger ... and
//   .. admonition:: Title                   callouts in the tones > [!type] uses; a bold first paragraph with
//                                           more after it the title, as toRst writes one
//   .. image:: and .. figure::              an image (:alt:, :width:), a figure with its caption
//   **b** *i* ``c`` `words <url>`_ name_    marks and links (named targets .. _name: url resolved)
// Anything else (other directives, roles, substitutions, footnotes, block quotes) keeps its words, one notice per kind.

import { toneOf } from './admonition-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { barePath, safeImageUrl, safeUrl } from './util.js';

const ADORN = /^([!-/:-@[-`{-~])\1{2,}$/;
const TARGET = /^\.\.[ \t]+_([^:`]+|`[^`]+`):(?:[ \t]+(\S.*))?$/;
const DIRECTIVE = /^\.\.[ \t]+([\w:.+-]+?)::(?:[ \t]+(.*))?$/;
const FIELD = /^:([^:\s][^:]*):(?:[ \t]+(.*))?$/;
const BULLET = /^([-*+\u2022])([ \t]+|$)/;
const ENUM = /^(?:(\d+|#)[.)]|\((\d+|#)\))([ \t]+|$)/;
const GRID = /^\+(?:[-=]+\+)+$/;
const SIMPLE = /^=+(?:[ \t]+=+)+$/;
const ADMONITIONS = new Set(['note', 'tip', 'warning', 'danger', 'important', 'caution', 'attention', 'hint', 'error']);
const CODE = new Set(['code-block', 'code', 'sourcecode']);
const ROLE_CODE = new Set(['code', 'literal', 'file', 'command', 'samp']);

const text = (value) => ({ type: 'text', value });
// A line without its trailing spaces and tabs, as l.replace(/[ \t]+$/, '') but in one pass: the
// regex tried each place in a long run of spaces and read on to the run's end from there.
const trimTail = (l) => {
  let end = l.length;
  while (end > 0 && (l[end - 1] === ' ' || l[end - 1] === '\t')) end--;
  return end === l.length ? l : l.slice(0, end);
};
const blank = (l) => l === undefined || /^[ \t]*$/.test(l);
const indent = (l) => /^[ \t]*/.exec(l)[0].length;
const labelId = (label) => label.replace(/^`|`$/g, '').trim().replace(/\s+/g, '-');
const norm = (label) => labelId(label).toLowerCase();
// A backslash keeps the character after it; an escaped space or line end is dropped (docutils: escaped
// whitespace is removed), so toRst's x\ *a*\ y between a word and a mark reads back as x, em a, y.
const unescape = (s) => s.replace(/\\(?:\s|(.))/g, (_, c) => c ?? '');

/** `words <target>` as [words, target], or null when `s` ends in no <target>. One look from the end, no regex:
 * a lazy one read a long run of spaces again from each of them. */
function targeted(s) {
  const at = s.lastIndexOf('<');
  const to = s.endsWith('>') && at !== -1 ? s.slice(at + 1, -1) : '';
  return to === '' || to.includes('>') ? null : [s.slice(0, at).trimEnd(), to];
}

/** A callout's title: a first paragraph all in bold, with more after it, shifted off `inner`; else ''. */
function boldTitle(inner) {
  const [first] = inner[0]?.type === 'paragraph' && inner.length > 1 ? inner[0].content : [];
  if (first?.type !== 'strong' || inner[0].content.length !== 1 || !first.children.every((n) => n.type === 'text')) return '';
  inner.shift();
  return first.children.map((n) => n.value).join('');
}

// INLINE's alternatives, as they are tried at each place: ``literal``, **strong**, *em*, :role:`x`,
// `words`_, a URL, name_ and |sub|. The ones with no lazy scan are sticky regexes; the others find
// their closer from what one pass over the run lists.
const ROLE = /:([\w.+-]+(?::[\w.+-]+)?):`([^`]+)`/y;
const TICKS = /`([^`]+)`(__?)?/y;
const URL = /(https?:\/\/[^\s<>`]*[^\s<>`.,;:!?)'"])/y;
const SUB = /\|([^|\s][^|]*)\|/y;
const START = /[`*:|h]|\b[A-Za-z0-9]/g;
const LINE_END = /[\n\r\u2028\u2029]/g;
const NAME_CHAR = /[\w.-]/;

/**
 * The matches of INLINE in `s`, as INLINE.exec would give them from `from` on, each one's closer
 * found without a scan to the end of the run: exec(from) is { m, end } (m as the regex's match,
 * end its lastIndex) or null. `from` only grows from call to call.
 */
function inlineMatches(s) {
  const lists = new Map();
  const at = new Map();
  // The first index at `from` or after in a list of indexes found once, a pointer that only moves on.
  const firstIn = (key, make, from) => {
    if (!lists.has(key)) {
      lists.set(key, make());
      at.set(key, 0);
    }
    const list = lists.get(key);
    let k = at.get(key);
    while (k < list.length && list[k] < from) k++;
    at.set(key, k);
    return k < list.length ? list[k] : -1;
  };
  const every = (needle) => () => {
    const out = [];
    for (let j = s.indexOf(needle); j !== -1; j = s.indexOf(needle, j + 1)) out.push(j);
    return out;
  };
  // `.` reads up to a line end: the first at `from` or after.
  const lineEnd = (from) => {
    const j = firstIn('break', () => [...s.matchAll(LINE_END)].map((m) => m.index), from);
    return j === -1 ? s.length : j;
  };
  // Whether a backslash escapes the character at j, found in one pass: each \ escapes the character after
  // it, and an escaped \ escapes nothing, so *a\\* ends on its last * and *a\* does not end.
  let escaped = null;
  const isEscaped = (j) => {
    if (!escaped) {
      escaped = new Uint8Array(s.length + 1);
      for (let k = s.indexOf('\\'); k !== -1; k = s.indexOf('\\', k + 2)) escaped[k + 1] = 1;
    }
    return escaped[j] === 1;
  };
  // A **'s closer: a ** whose first * no backslash escapes.
  const strongClosers = () => every('**')().filter((j) => !isEscaped(j));
  // An em's closer: a * no backslash escapes, after a character that is no space and no * of markup, and
  // before no letter or digit, so the * in *a*b* is a word's and *a* and *b* is two ems.
  const emClosers = () => every('*')().filter((j) => j > 0 && !isEscaped(j) && !/\s/.test(s[j - 1]) && (s[j - 1] !== '*' || isEscaped(j - 1)) && !/[\p{L}\p{N}]/u.test(s[j + 1] ?? ''));
  // name_: from each place in a run of word characters, dots and dashes, the last _ in it that no word character follows.
  let lastUnderscore = null;
  const nameEnd = (k) => {
    if (!lastUnderscore) {
      lastUnderscore = new Int32Array(s.length + 1).fill(-1);
      for (let j = s.length - 1, last = -1; j >= 0; j--) {
        if (!NAME_CHAR.test(s[j])) {
          last = -1;
          continue;
        }
        if (last === -1 && s[j] === '_' && !/\w/.test(s[j + 1] ?? '')) last = j;
        lastUnderscore[j] = last;
      }
    }
    return lastUnderscore[k];
  };
  const match = (index, text, group, values) => {
    const m = [text, ...Array(10).fill(undefined)];
    values.forEach((v, k) => {
      m[group + k] = v;
    });
    m.index = index;
    return { m, end: index + text.length };
  };
  const sticky = (re, i, group) => {
    re.lastIndex = i;
    const r = re.exec(s);
    return r && match(i, r[0], group, r.slice(1));
  };
  // A pair like ``literal`` or **strong**: the first closer at least one character on, within the line.
  const paired = (mark, i, group) => {
    const j = firstIn(mark, mark === '**' ? strongClosers : every(mark), i + 3);
    return j !== -1 && lineEnd(i + 2) >= j ? match(i, s.slice(i, j + 2), group, [s.slice(i + 2, j)]) : null;
  };
  // A \` in a link's words is a ` of them, as toRst writes one: the ` that ends the words, from `from` on, is the
  // first that no backslash escapes. -1 when none is, or when no \` stands before it.
  const linkEnd = (from) => {
    const j = firstIn('tick', () => every('`')().filter((k) => !isEscaped(k)), from);
    return j !== -1 && s.slice(from, j).includes('\\`') ? j : -1;
  };
  const at1 = (i) => {
    const c = s[i];
    if (c === '`' && s[i + 1] === '`') {
      const r = paired('``', i, 1);
      if (r) return r;
    }
    if (c === '*' && s[i + 1] === '*') {
      const r = paired('**', i, 2);
      if (r) return r;
    }
    if (c === '*' && s[i + 1] !== undefined && !/[*\s]/.test(s[i + 1])) {
      // *x…y*: the first closer from i + 2 within the line, *x* the shortest.
      const j = firstIn('em', emClosers, i + 2);
      if (j !== -1 && lineEnd(i + 2) >= j - 1) return match(i, s.slice(i, j + 1), 3, [s.slice(i + 1, j)]);
    }
    if (c === ':') {
      const j = s.startsWith(':ref:`', i) ? linkEnd(i + 6) : -1;
      if (j !== -1) return match(i, s.slice(i, j + 1), 4, ['ref', s.slice(i + 6, j)]);
      const r = sticky(ROLE, i, 4);
      if (r) return r;
    }
    if (c === '`') {
      const j = isEscaped(i) ? -1 : linkEnd(i + 1);
      if (j !== -1 && s[j + 1] === '_') {
        const mark = s[j + 2] === '_' ? '__' : '_';
        return match(i, s.slice(i, j + 1) + mark, 6, [s.slice(i + 1, j), mark]);
      }
      const r = sticky(TICKS, i, 6);
      if (r) return r;
    }
    if (c === 'h') {
      const r = sticky(URL, i, 8);
      if (r) return r;
    }
    if (/[A-Za-z0-9]/.test(c) && !/\w/.test(s[i - 1] ?? '')) {
      const e = nameEnd(i);
      if (e > i) return match(i, s.slice(i, e + 1), 9, [s.slice(i, e)]);
    }
    if (c === '|') return sticky(SUB, i, 10);
    return null;
  };
  const start = new RegExp(START);
  return {
    exec(from) {
      start.lastIndex = from;
      for (let c = start.exec(s); c; c = start.exec(s)) {
        const r = at1(c.index);
        if (r) return r;
        start.lastIndex = c.index + 1;
      }
      return null;
    },
  };
}

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.type === 'text' && last?.type === 'text') last.value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}

/** Lines from `j` that are blank or indented, dedented, blank lines at the ends dropped: [lines, the index after them]. */
function indented(lines, j, first) {
  const body = first === undefined ? [] : [first];
  let k = j;
  while (k < lines.length && (blank(lines[k]) || indent(lines[k]) > 0)) body.push(lines[k++]);
  while (body.length && blank(body.at(-1))) body.pop();
  const rest = first === undefined ? body : body.slice(1);
  const cut = rest.filter((l) => !blank(l)).reduce((n, l) => Math.min(n, indent(l)), Infinity);
  const out = body.map((l, n) => (first !== undefined && n === 0 ? l : blank(l) ? '' : l.slice(cut)));
  while (out.length && out[0] === '') out.shift();
  return [out, k];
}

/**
 * A reStructuredText file's text as { doc, notices }: the doc { title?, meta?, blocks } and one notice { code: 'rst_kept_as_text', kind, path, line, fix } per kind kept as words.
 * `limits` are readMarkdown's (merged over IMPORT_WORK): the import's work is counted on one meter
 * (import-work.js), and from the block where it passes the budget the rest of the text is one
 * paragraph of plain text with one { code: 'import_work_spent', rule: 'budget', path, line, lines } notice.
 */
export function fromRst(rst, limits) {
  const meter = meterFor(limits);
  const all = (typeof rst === 'string' ? rst : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\t/g, '        ').split('\n').map(trimTail);
  const targets = new Map();
  const labels = new Map();
  const notices = [];
  const kinds = new Set();
  const ids = new Set();
  const top = [];
  const meta = {};
  // Named targets and labels first: a link may come before its target, a :ref: before its section.
  // A label's section is at the first line after it that is no blank or target line: each line's,
  // found from the end in one pass.
  const isTarget = all.map((l) => TARGET.exec(l.trim()));
  const after = new Int32Array(all.length + 1).fill(all.length);
  for (let k = all.length - 1; k >= 0; k--) after[k] = blank(all[k]) || isTarget[k] ? after[k + 1] : k;
  all.forEach((l, k) => {
    const m = isTarget[k];
    if (!m) return;
    if (m[2]) targets.set(norm(m[1]), m[2].trim());
    else {
      const j = after[k + 1];
      const words = ADORN.test(all[j] ?? '') ? all[j + 1] : ADORN.test(all[j + 1] ?? '') ? all[j] : undefined;
      labels.set(norm(m[1]), { words: words?.trim() ?? m[1], id: labelId(m[1]) });
    }
  });
  const kept = (kind, line, fix) => {
    if (kinds.has(kind)) return;
    kinds.add(kind);
    notices.push({ code: 'rst_kept_as_text', kind, at: top.length, line, fix });
  };
  const useId = (id) => (id && !ids.has(id) ? (ids.add(id), { id }) : {});
  const address = (t) => safeUrl(t) ?? (barePath(t) ? safeUrl(`./${t}`) : null);
  const named = (name) => (targets.has(norm(name)) ? address(targets.get(norm(name))) : labels.has(norm(name)) ? `#${labels.get(norm(name)).id}` : null);

  // `` ``c`` ``, **b**, *i*, :role:`x`, `x <url>`_, `x`_, a bare URL, name_, |sub|: the matches of
  // /``(.+?)``|\*\*(.+?)\*\*|\*([^*\s](?:.*?[^*\s\\])?)\*|:([\w.+-]+(?::[\w.+-]+)?):`([^`]+)`|`([^`]+)`(__?)?|(https?:\/\/[^\s<>`]*[^\s<>`.,;:!?)'"])|\b([A-Za-z0-9][\w.-]*)_(?!\w)|\|([^|\s][^|]*)\|/g,
  // found by inlineMatches without that regex's scans to the end of the run for a closer that never comes,
  // with no ** or * closer that a backslash escapes (*a\\* is a\ in em and *x\** is x* in em) and no * closer
  // before a letter or digit (*a*b* is a*b in em). In a link's words (`inLink`) a link holds no link: a bare
  // URL or name_ stays its text, a phrase link or :ref: its words, so `https://a.example/ <https://a.example/>`__
  // reads back as one link; a :ref: there takes no heading's words, so a heading that :ref:s itself reads once.
  function inline(s, line, inLink = false) {
    if (!meter.spend(s.length + 1)) return s ? [text(s)] : [];
    const out = [];
    let at = 0;
    const matches = inlineMatches(s);
    for (let from = 0, r; (r = matches.exec(from));) {
      const { m } = r;
      const prev = s[m.index - 1];
      if (m.index > 0 && !/[\s'"([{<\-/:]/.test(prev) && m[9] === undefined) {
        from = m.index + 1;
        continue;
      }
      out.push(text(unescape(s.slice(at, m.index))));
      at = r.end;
      from = r.end;
      const link = (href, words) => {
        if (!inLink) return out.push(href === null ? text(words) : { type: 'link', href, children: inline(words, line, true) });
        for (const n of inline(words, line, true)) out.push(n);
      };
      if (m[1] !== undefined) out.push({ type: 'code', value: m[1] });
      else if (m[2] !== undefined) out.push({ type: 'strong', children: inline(m[2], line, inLink) });
      else if (m[3] !== undefined) out.push({ type: 'em', children: inline(m[3], line, inLink) });
      else if (m[4] !== undefined) {
        const [words, label] = targeted(m[5]) ?? ['', m[5]];
        if (m[4] === 'ref') link(`#${labels.get(norm(label))?.id ?? norm(label)}`, words || (!inLink && labels.get(norm(label))?.words) || label);
        else if (ROLE_CODE.has(m[4])) out.push({ type: 'code', value: m[5] });
        else if (m[4] === 'strong' || m[4] === 'emphasis') out.push({ type: m[4] === 'strong' ? 'strong' : 'em', children: [text(m[5])] });
        else {
          kept(`:${m[4]}:`, line, `the :${m[4]}: role has no doc form; its words are kept`);
          out.push(text(words || m[5]));
        }
      } else if (m[6] !== undefined && m[7]) {
        const [words, to] = targeted(m[6]) ?? [m[6], ''];
        const href = to ? (to.endsWith('_') ? named(to.slice(0, -1)) : address(to.replace(/\s+/g, ''))) : named(words);
        // No link after all: words that hold a \` are read as text, their address with them.
        if (href === null && m[6].includes('\\`')) out.push(text(unescape(m[6])));
        else link(href, words || to);
      } else if (m[6] !== undefined) out.push({ type: 'em', children: [text(m[6])] });
      else if (m[8] !== undefined) out.push(inLink ? text(m[8]) : { type: 'link', href: m[8], children: [text(m[8])] });
      else if (m[9] !== undefined) out.push(inLink || named(m[9]) === null ? text(m[0]) : { type: 'link', href: named(m[9]), children: [text(m[9])] });
      else {
        kept('substitution', line, `|${m[10]}| substitutions are not replaced; the reference is kept`);
        out.push(text(m[0]));
      }
    }
    out.push(text(unescape(s.slice(at))));
    return merge(out);
  }

  /** Lines as blocks pushed to `out`; `base` the file line before the first, `d` how deep. */
  function read(lines, base, out, d) {
    let pend = '';
    const own = (b) => {
      out.push({ ...b, ...useId(pend) });
      pend = '';
    };
    const para = (words, k) => own({ type: 'paragraph', content: inline(words.map((w) => w.trim()).join(' '), base + k + 1) });
    if (d > 40) {
      kept('nesting', base + 1, 'blocks nested this deep keep their words');
      const words = lines.filter((l) => !blank(l));
      if (words.length) para(words, 0);
      return;
    }
    // Each line read is charged its bytes; past the budget the rest is plain text. The block that
    // passed it kept the rest of its words as text, so the notice starts there.
    let charged = 0;
    let last = null;
    const passed = () => {
      for (; charged < lines.length; charged++) meter.spend(lines[charged].length + 1);
      if (meter.over && last) noticeAt(base + last.k, d > 0 ? top.length : last.before < out.length ? last.before : null);
    };
    for (let k = 0; k < lines.length;) {
      for (; charged < k; charged++) meter.spend(lines[charged].length + 1);
      if (meter.over) {
        if (last) noticeAt(base + last.k, d > 0 ? top.length : last.before);
        return spent(lines.slice(k), base + k, out);
      }
      last = { k, before: out.length };
      const l = lines[k];
      const line = base + k + 1;
      if (blank(l)) {
        k++;
        continue;
      }
      // Sections, overlined or underlined, read at the top only.
      const over = d === 0 && ADORN.test(l) && !blank(lines[k + 1]) && ADORN.test(lines[k + 2] ?? '') && lines[k + 2][0] === l[0];
      const under = d === 0 && !over && !ADORN.test(l) && ADORN.test(lines[k + 1] ?? '') && (k === 0 || blank(lines[k - 1]));
      if (over || under) {
        const words = (over ? lines[k + 1] : l).trim();
        own({ type: 'heading', style: (over ? 'o' : 'u') + lines[k + 1 + (over ? 1 : 0)][0], words, content: inline(words, line) });
        k += over ? 3 : 2;
        continue;
      }
      if (ADORN.test(l) && l.length >= 4 && blank(lines[k + 1])) {
        own({ type: 'divider' });
        k++;
        continue;
      }
      if (indent(l) > 0) {
        const [body, next] = indented(lines, k);
        kept('block quote', line, 'an indented block is read as the blocks inside it');
        read(body, base + k, out, d + 1);
        k = next;
        continue;
      }
      const target = TARGET.exec(l);
      if (target) {
        if (!target[2]) pend = labelId(target[1]);
        k++;
        continue;
      }
      const dir = DIRECTIVE.exec(l);
      if (dir) {
        k = directive(dir[1].toLowerCase(), (dir[2] ?? '').trim(), lines, k, base, own, para, d);
        continue;
      }
      // An empty comment before a blank line holds nothing: the indented block after it is a block quote.
      if (l === '..' && blank(lines[k + 1])) {
        k++;
        continue;
      }
      if (/^\.\.(?:[ \t]|$)/.test(l)) {
        const [body, next] = indented(lines, k + 1);
        if (/^\.\.[ \t]+[|[]/.test(l)) {
          const kind = /^\.\.[ \t]+\|/.test(l) ? 'substitution' : 'footnote';
          kept(kind, line, `a ${kind} definition has no doc form; its words are kept`);
          para([l.replace(/^\.\.[ \t]+/, ''), ...body], k);
        }
        k = next;
        continue;
      }
      if (GRID.test(l)) {
        let j = k;
        while (j < lines.length && /^[+|]/.test(lines[j])) j++;
        const table = grid(lines.slice(k, j), line);
        if (!table) continue;
        own(table);
        k = j;
        continue;
      }
      if (SIMPLE.test(l)) {
        k = simple(lines, k, line, own);
        continue;
      }
      if (BULLET.test(l) || ENUM.test(l)) {
        k = list(lines, k, base, own, d);
        continue;
      }
      const field = FIELD.exec(l);
      if (field && d === 0 && top.every((b) => b.type === 'heading') && top.length <= 1) {
        const [more, next] = indented(lines, k + 1);
        meta[field[1].trim().toLowerCase()] = [field[2] ?? '', ...more].join(' ').trim();
        k = next;
        continue;
      }
      // A paragraph; one ending in :: has the indented block after it as code.
      const words = [];
      let j = k;
      while (j < lines.length && !blank(lines[j]) && indent(lines[j]) === 0) words.push(lines[j++]);
      if (field) kept('field list', line, 'a field list below the top has no doc form; its words are kept');
      const literal = /::$/.test(words.at(-1));
      if (literal) words[words.length - 1] = words.at(-1).replace(/[ \t]*::$/, (m, at) => (m === '::' && at > 0 ? ':' : ''));
      if (words.join('').trim()) para(words, k);
      if (literal) {
        let n = j;
        while (blank(lines[n]) && n < lines.length) n++;
        if (n < lines.length && indent(lines[n]) > 0) {
          const [body, next] = indented(lines, n);
          own({ type: 'code', value: body.join('\n') });
          j = next;
        }
      }
      k = j;
    }
    passed();
  }

  // Past the budget: `lines` (the first is file line base + 1) as one paragraph of plain text, and
  // the one notice, at the first cut. A final newline adds no line to it; a cut that keeps no words is the doc's.
  let cut = null;
  const counted = all.at(-1) === '' ? all.length - 1 : all.length;
  function noticeAt(line, at) {
    if (!cut && line < counted) notices.push((cut = { ...budgetNotice(meter, '/blocks', line + 1, counted - line), ...(at === null ? {} : { at }) }));
  }
  function spent(lines, base, out) {
    const words = lines.join(' ').replace(/\s+/g, ' ').trim();
    noticeAt(base, words ? top.length : null);
    if (words) out.push({ type: 'paragraph', content: [text(words)] });
  }

  /** The directive at lines[k] pushed through `own`; the index after it. */
  function directive(name, arg, lines, k, base, own, para, d) {
    const [body, next] = indented(lines, k + 1);
    const opts = {};
    let o = 0;
    // A callout's options (its class, name and collapsible) are on the lines right after its first; any other field is its words.
    const callout = ADMONITIONS.has(name) || name === 'admonition';
    const isOption = (f) => !callout || (!blank(lines[k + 1]) && /^(?:class|name|collapsible)$/i.test(f[1]));
    for (let f; o < body.length && (f = FIELD.exec(body[o])) && isOption(f); o++) opts[f[1].toLowerCase()] = (f[2] ?? '').trim();
    const content = body.slice(o);
    while (content.length && content[0] === '') content.shift();
    const line = base + k + 1;
    const table = name === 'list-table' ? listTable(content, base + k + 1, d, opts) : null;
    // toRst writes code with no language Pygments knows as `text`: read back as none.
    if (CODE.has(name)) own({ type: 'code', value: content.join('\n'), ...(arg && arg.toLowerCase() !== 'text' ? { lang: arg } : {}) });
    else if (table) own(table);
    else if (callout) {
      const inner = [];
      read(name === 'admonition' || !arg ? content : [arg, ...content], base + k + 1, inner, d + 1);
      const title = name === 'admonition' && arg ? arg : boldTitle(inner);
      const lead = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
      own({ type: 'callout', tone: toneOf(name === 'admonition' ? 'note' : name), ...(title ? { title } : {}), content: lead, ...(inner.length ? { slots: { body: inner } } : {}) });
    } else if ((name === 'image' || name === 'figure') && safeImageUrl(arg) !== null) {
      const size = {};
      for (const key of ['width', 'height']) if (opts[key]) size[key] = /^\d{1,6}$/.test(opts[key]) ? Number(opts[key]) : opts[key];
      const image = { type: 'image', src: safeImageUrl(arg), ...(opts.alt ? { alt: opts.alt } : {}), ...size };
      const end = content.indexOf('');
      const caption = (end === -1 ? content : content.slice(0, end)).map((w) => w.trim()).join(' ');
      own(name === 'figure' ? { type: 'figure', child: image, ...(caption ? { caption } : {}) } : image);
    } else {
      kept(`${name}::`, line, `the ${name} directive has no doc form; its words are kept`);
      const words = content.filter((w) => w.trim());
      if (words.length || arg) para(words.length ? words : [arg], k);
    }
    return next;
  }

  /** A list-table's rows, a list of lists of cells, as a table, :header-rows: 1 or more its first row the head; null when it holds anything else. */
  // A cell of more than one paragraph (a second paragraph, code, a list) has no table form: null, so the directive keeps its words.
  function listTable(content, at, d, opts) {
    const inner = [];
    read(content, at, inner, d + 1);
    if (inner.length !== 1 || inner[0].type !== 'list' || inner[0].ordered) return null;
    const row = (it) => (Array.isArray(it) || it.content.length || it.children.length !== 1 || it.children[0].type !== 'list' || !it.children[0].items.every(Array.isArray) ? null : it.children[0].items);
    const rows = inner[0].items.map(row);
    if (rows.includes(null)) return null;
    const head = Number(opts['header-rows']) >= 1 && rows.length > 0;
    return { type: 'table', ...(head ? { head: rows[0] } : {}), rows: head ? rows.slice(1) : rows };
  }

  /** A grid table's lines as a table: the rows above a +===+ border its head. */
  function grid(rows, line) {
    const cuts = [...rows[0]].flatMap((c, n) => (c === '+' ? [n] : []));
    // Its cells, rows times columns, are charged before it is built; past the budget it is not.
    if (!meter.spend(rows.length * Math.max(1, cuts.length - 1) * CELL_WORK)) return null;
    const head = [];
    const body = [];
    let cur = null;
    let seenHead = false;
    for (const r of rows) {
      if (/^\+[-=+]+\+$/.test(r)) {
        if (cur) (seenHead ? body : head).push(cur);
        if (r.includes('=')) seenHead = true;
        cur = null;
        continue;
      }
      cur ??= cuts.slice(1).map(() => []);
      cuts.slice(1).forEach((c, n) => cur[n].push(r.slice(cuts[n] + 1, c).trim()));
    }
    if (cur) (seenHead ? body : head).push(cur);
    const cell = (c) => inline(c.filter(Boolean).join(' '), line);
    if (!seenHead) return { type: 'table', rows: head.map((r) => r.map(cell)) };
    return { type: 'table', ...(head.length ? { head: head[0].map(cell) } : {}), rows: body.map((r) => r.map(cell)) };
  }

  /** The simple table at lines[k] pushed through `own`; the index after it. */
  function simple(lines, k, line, own) {
    const cols = [...lines[k].matchAll(/=+/g)].map((m) => m.index);
    // A row's cells: the columns past the line's end are empty, not sliced.
    const rowOf = (l) => cols.map((c, n) => (c < l.length ? l.slice(c, n + 1 < cols.length ? cols[n + 1] : undefined).trim() : ''));
    const parts = [[]];
    let j = k + 1;
    for (; j < lines.length; j++) {
      const l = lines[j];
      if (SIMPLE.test(l)) {
        if (blank(lines[j + 1]) || parts.length === 2) break;
        parts.push([]);
      } else if (!blank(l)) {
        // Each row is charged its cells before it is built; past the budget the table is not read.
        if (!meter.spend(cols.length * CELL_WORK)) return k;
        const row = rowOf(l);
        if (row[0] === '' && parts.at(-1).length) parts.at(-1).at(-1).forEach((c, n) => (parts.at(-1).at(-1)[n] = `${c} ${row[n]}`.trim()));
        else parts.at(-1).push(row);
      }
    }
    const cell = (c) => inline(c, line);
    const rows = parts.at(-1).map((r) => r.map(cell));
    own({ type: 'table', ...(parts.length === 2 && parts[0].length ? { head: parts[0][0].map(cell) } : {}), rows });
    return j + 1;
  }

  /** The list at lines[k] pushed through `own`; the index after it. */
  function list(lines, k, base, own, d) {
    const ordered = !BULLET.test(lines[k]);
    const kind = (l) => (ordered ? ENUM.exec(l) : BULLET.exec(l)?.[1] === BULLET.exec(lines[k])[1] ? BULLET.exec(l) : null);
    const first = ENUM.exec(lines[k]);
    const start = ordered ? Number(first[1] ?? first[2]) : 1;
    const items = [];
    let j = k;
    while (j < lines.length) {
      const m = kind(lines[j]);
      if (!m) break;
      const [body, next] = indented(lines, j + 1, lines[j].slice(m[0].length));
      const blocks = [];
      read(body, base + j, blocks, d + 1);
      const lead = blocks[0]?.type === 'paragraph' ? blocks.shift().content : [];
      items.push(blocks.length ? { content: lead, children: blocks } : lead);
      j = next;
      while (j < lines.length && blank(lines[j])) j++;
    }
    own({ type: 'list', ordered, ...(Number.isSafeInteger(start) && start !== 1 ? { start } : {}), items });
    return j;
  }

  read(all, 0, top, 0);
  // The doc's title: a first heading no other heading's adornment matches. The rest by first-seen adornment.
  let title;
  if (top[0]?.type === 'heading' && top.filter((b) => b.style === top[0].style).length === 1) title = top.shift().words;
  const heads = top.filter((b) => b.type === 'heading');
  const styles = [...new Set(heads.map((h) => h.style))];
  for (const h of heads) {
    h.level = Math.min(styles.indexOf(h.style) + (title === undefined ? 1 : 2), 6);
    delete h.style;
    delete h.words;
  }
  const shift = title === undefined ? 0 : 1;
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: top });
  return { doc, notices: notices.map(({ at, ...n }) => (at === undefined ? n : { ...n, path: `/blocks/${Math.max(0, at - shift)}` })) };
}
