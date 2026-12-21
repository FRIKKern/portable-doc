// SPDX-License-Identifier: Apache-2.0
// publish --to github-wiki: page names as a GitHub wiki names its pages, [[links]] between them and _Sidebar.md.

// Names the wiki keeps for itself, case ignored: Home is the folder's index or first doc.
const RESERVED = ['home', '_sidebar', '_footer'];

/** A title as a wiki page's file name: no character a page name cannot hold, each run of spaces one hyphen. */
export function pageName(title) {
  const name = title
    .replace(/[\\/:*?"<>|#%[\]\x00-\x1f\x7f]/g, ' ')
    .trim()
    .replace(/\s+/g, '-');
  // No leading - . _ or trailing - . : a scan from each end, where /[-.]+$/ would try every start in a long run.
  let from = 0;
  let to = name.length;
  while (from < to && (name[from] === '-' || name[from] === '.' || name[from] === '_')) from++;
  while (to > from && (name[to - 1] === '-' || name[to - 1] === '.')) to--;
  return name.slice(from, to);
}

/** The id of the doc that is Home.md: an index, readme or home doc at the folder's top, else the first. */
export const homeOf = (docs) => (docs.find((d) => /^(?:index|readme|home)$/i.test(d.id)) ?? docs[0])?.id;

/** Each doc's page name by id, docs [{ id, title }] in order: the doc whose id is `home` gets Home, the rest their title's name, -2, -3 on a clash, case ignored. */
export function pageNames(docs, home) {
  const taken = new Set(RESERVED);
  const names = new Map(home === undefined ? [] : [[home, 'Home']]);
  // By a name's lower case, the first n not yet seen taken for it: names only get taken, so a clash goes on from
  // there and many docs of one title cost one pass, not a count from 2 for each.
  const next = new Map();
  for (const d of docs) {
    if (d.id === home) continue;
    const base = pageName(d.title) || pageName(d.id.split('/').pop()) || 'Page';
    let name = base;
    if (taken.has(name.toLowerCase())) {
      const key = base.toLowerCase();
      let n = next.get(key) ?? 2;
      while (taken.has((name = `${base}-${n}`).toLowerCase())) n++;
      next.set(key, n + 1);
    }
    taken.add(name.toLowerCase());
    names.set(d.id, name);
  }
  return names;
}

// Words as the Markdown writer escapes them: no mark, code span or bracket a [[link]] would show as typed.
const PLAIN = /^(?:[^\\[\]|*`~<\r\n]|\\[!-/:-@[-`{-~])+$/;
const unescape = (md) => md.replace(/\\([!-/:-@[-`{-~])/g, '$1');
// Led by ./: import reads a bare page/name as no address.
const href = (name, anchor) => `./${encodeURI(name)}${anchor ? `#${encodeURIComponent(anchor)}` : ''}`;

/**
 * A link to page `name` (its file name) at `anchor`, `md` its words as the Markdown writer wrote them:
 * [[Page Name]] when the words are the page's, else [[words|Page Name]], #anchor after the name. Words
 * with marks or brackets, or an alias in a table row (its | would end the cell), stay a Markdown link.
 */
export function wikiLink(md, name, anchor = '', inTable = false) {
  const page = name.replace(/-/g, ' ') + (anchor ? `#${anchor}` : '');
  const words = unescape(md);
  const plain = PLAIN.test(md) && !/[[\]|]/.test(words) && words.trim() === words && !/[[\]|\r\n]/.test(page);
  if (plain && words === page) return `[[${page}]]`;
  if (plain && !inTable) return `[[${words}|${page}]]`;
  return `[${md}](${href(name, anchor)})`;
}

const LINE_END = /[\n\r\u2028\u2029]/;

/** Each index of `text` where `word` starts, marked 1 (every index for ''): Knuth–Morris–Pratt, so a long word that nearly matches at many places is not compared again from its start at each. */
function startsOf(text, word) {
  const starts = new Uint8Array(text.length + 1);
  if (word === '') return starts.fill(1);
  const back = new Int32Array(word.length);
  for (let i = 1, k = 0; i < word.length; i++) {
    while (k > 0 && word[i] !== word[k]) k = back[k - 1];
    if (word[i] === word[k]) k++;
    back[i] = k;
  }
  for (let i = 0, k = 0; i < text.length; i++) {
    while (k > 0 && text[i] !== word[k]) k = back[k - 1];
    if (text[i] === word[k]) k++;
    if (k === word.length) {
      starts[i - k + 1] = 1;
      k = back[k - 1];
    }
  }
  return starts;
}

/** For each index of `text`, where the run of digits 0-9 from it ends (the index itself when there is none). */
function digitsFrom(text) {
  const end = new Int32Array(text.length + 1);
  end[text.length] = text.length;
  for (let i = text.length - 1; i >= 0; i--) {
    const c = text.charCodeAt(i);
    end[i] = c >= 48 && c <= 57 ? end[i + 1] : i;
  }
  return end;
}

/**
 * Markdown `md` with each [words](<sentinel><n>) as its wiki link to targets[n], { name, anchor }, and
 * any other use of the sentinel (a link around an image, a button) as the page's address.
 *
 * The [words] are found by one scan back over `md`, not by a regex from each [ (a run of \[ read to its
 * end once per [ is a square): stop[i] is where words from i end, at a [ ] or line end, or a \ escaping
 * a line end or nothing. A [ links when stop[i + 1] is a ] and `](<sentinel>n)` follows it there. Where
 * the sentinel stands is found once for the whole page (startsOf), not compared again at each ](.
 */
export function wikiLinks(md, sentinel, targets) {
  const len = md.length;
  const stop = new Int32Array(len + 1);
  stop[len] = len;
  for (let i = len - 1; i >= 0; i--) {
    const c = md[i];
    if (c === '[' || c === ']' || c === '\n') stop[i] = i;
    else if (c !== '\\') stop[i] = stop[i + 1];
    else stop[i] = i + 1 < len && !LINE_END.test(md[i + 1]) ? stop[i + 2] : i;
  }
  const starts = startsOf(md, sentinel);
  const digits = digitsFrom(md);
  // <sentinel>n>) or <sentinel>n) from q: its end and n, or null.
  const numberAt = (q) => {
    if (!starts[q]) return null;
    const from = q + sentinel.length;
    const to = digits[from];
    if (to === from) return null;
    if (md[to] === '>' && md[to + 1] === ')') return { end: to + 2, n: md.slice(from, to) };
    return md[to] === ')' ? { end: to + 1, n: md.slice(from, to) } : null;
  };
  let out = '';
  let done = 0;
  // The line a [ is on: lineStart its first index, nextBreak the \n after it (len if none), each found once.
  let lineStart = 0;
  let nextBreak = -1;
  for (let i = md.indexOf('['); i !== -1; i = md.indexOf('[', Math.max(i + 1, done))) {
    const j = stop[i + 1];
    if (md[j] !== ']' || md[j + 1] !== '(') continue;
    const t = (md[j + 2] === '<' ? numberAt(j + 3) : null) ?? numberAt(j + 2);
    if (!t) continue;
    while (nextBreak < i) {
      if (nextBreak >= 0) lineStart = nextBreak + 1;
      nextBreak = md.indexOf('\n', lineStart);
      if (nextBreak === -1) nextBreak = len;
    }
    const target = targets[Number(t.n)];
    out += md.slice(done, i) + wikiLink(md.slice(i + 1, j), target.name, target.anchor, md[lineStart] === '|');
    done = t.end;
  }
  // Each other <sentinel>n, left to right, as the page's address.
  const linked = out + md.slice(done);
  const linkedStarts = startsOf(linked, sentinel);
  const linkedDigits = digitsFrom(linked);
  let page = '';
  done = 0;
  for (let q = 0; q <= linked.length; q++) {
    if (q < done || !linkedStarts[q]) continue;
    const from = q + sentinel.length;
    const to = linkedDigits[from];
    if (to === from) continue;
    const n = linked.slice(from, to);
    page += linked.slice(done, q) + href(targets[Number(n)].name, targets[Number(n)].anchor);
    done = to;
  }
  return page + linked.slice(done);
}

const mdWords = (s) => s.replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>|~]/g, '\\$&');

/** _Sidebar.md's list: the outline (navTree) as nested bullets, each page a [[link]] by its title, each folder its name. */
export function sidebar(items, names, pad = '') {
  // Each line written once into one list, not a folder's lines copied again into each folder around it, and
  // folders walked from a list of open ones, not by a call per level, so a deep outline cannot run out of stack.
  const lines = [];
  const open = [{ list: items, indent: pad, at: 0 }];
  while (open.length > 0) {
    const top = open[open.length - 1];
    if (top.at >= top.list.length) {
      open.pop();
      continue;
    }
    const at = top.at++;
    if (!(at in top.list)) continue;
    const n = top.list[at];
    if (n.folder === undefined) lines.push(`${top.indent}- ${wikiLink(mdWords(n.title), names.get(n.id))}\n`);
    else {
      lines.push(`${top.indent}- ${mdWords(n.folder)}\n`);
      open.push({ list: n.items, indent: `${top.indent}  `, at: 0 });
    }
  }
  return lines.join('');
}
