// SPDX-License-Identifier: Apache-2.0
// link-empty: a link that leads nowhere (no address, "#", "#!" or javascript:void(0), as a paste or an
// unfinished edit leaves) or shows nothing to click (only zero-width characters for words; a link with no
// words at all is link-words'). lint --fix unwraps a link with a placeholder address, its words kept as plain
// text; a link with no words to keep, and a block's own href, are left to the writer. No file or process
// access, so the playground bundles it.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock, markHref } from './block-walk.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isLinkMark = (m) => m === 'link' || (isMap(m) && m.type === 'link');
// Characters that take no room on the page: whitespace, a soft hyphen, zero-width spaces and joiners, the word joiner, the BOM.
const INVISIBLE = /[\s\u00ad\u180e\u200b-\u200d\u2060\ufeff]/gu;
const flat = (v, depth = 0) => (depth >= MAX_VALUE_DEPTH ? '' : typeof v === 'string' ? v : Array.isArray(v) ? v.map((x) => flat(x, depth + 1)).join('') : isMap(v) ? (typeof v.value === 'string' ? v.value : typeof v.text === 'string' ? v.text : flat(v.children, depth + 1)) : '');
// Does an inline tree hold an image with alt text: words a screen reader says for the link.
const hasAlt = (v, depth = 0) => depth < MAX_VALUE_DEPTH && (Array.isArray(v) ? v.some((x) => hasAlt(x, depth + 1)) : isMap(v) && ((v.type === 'image' && typeof v.alt === 'string' && v.alt.trim() !== '') || hasAlt(v.children, depth + 1)));
const hrefOf = (n) => {
  const href = (isMap(n.attrs) ? n.attrs.href : undefined) ?? n.href;
  return typeof href === 'string' ? href : '';
};
// A leaf a link mark makes a link: not a link node, with a link mark on it.
const marked = (x) => isMap(x) && x.type !== 'link' && markHref(x) !== null;
// Is `o[key]` a plain value or not there at all: reading it runs no getter.
const data = (o, key) => {
  const d = Object.getOwnPropertyDescriptor(o, key);
  return d ? 'value' in d : !(key in o);
};
// Is the array `a` a stock one: Array.prototype its prototype, and nothing of its own but its length and its items
// (and, when `dense`, no holes). The array methods called on it (slice, splice, find, findIndex) then read no
// constructor, method or getter of its own, so they run nothing of the doc's. O(a.length).
function stockArray(a, dense = false) {
  if (Object.getPrototypeOf(a) !== Array.prototype) return false;
  const keys = Reflect.ownKeys(a);
  if (dense && keys.length !== a.length + 1) return false;
  return keys.every((k) => k === 'length' || (typeof k === 'string' && /^(0|[1-9]\d*)$/.test(k) && Number(k) < a.length));
}
// The same in O(1) for a list walked run by run, where checking every key at each run would cost its length each
// time: Array.prototype its prototype, and none of its own of what slice reads or is.
const bare = (a) => Object.getPrototypeOf(a) === Array.prototype && !['constructor', 'slice', 'splice', 'find', 'findIndex'].some((name) => Object.hasOwn(a, name));
// Do marked and markHref read only plain values on leaf `n`: its type, its marks up to the link one, that mark's
// type, attrs and href. Then reading them runs nothing and gives the same each time.
function steady(n) {
  if (!data(n, 'type') || !data(n, 'marks')) return false;
  if (!Array.isArray(n.marks)) return true;
  if (!stockArray(n.marks)) return false;
  for (let i = 0; i < n.marks.length; i++) {
    if (!data(n.marks, i)) return false;
    const m = n.marks[i];
    if (isMap(m) && !data(m, 'type')) return false;
    if (isLinkMark(m)) return !isMap(m) || (data(m, 'attrs') && data(m, 'href') && (!isMap(m.attrs) || data(m.attrs, 'href')));
  }
  return true;
}

/** Is `href` a placeholder that leads nowhere: empty or whitespace, "#", "#!" or javascript:void(0). */
export const isPlaceholder = (href) => {
  const h = href.trim();
  return h === '' || h === '#' || h === '#!' || /^javascript:\s*void\s*\(\s*0\s*\)\s*;?$/i.test(h);
};

/** Are `words` there but invisible: only whitespace and zero-width characters, and not none at all. */
export const isInvisible = (words) => words.trim() !== '' && words.replace(INVISIBLE, '') === '';

// Each link under `blocks`, in document order: { path, href, words, image, list, from, to, node }. A link node
// or a run of neighbouring leaves under one link mark in an inline list has its list and places, to unwrap; a
// block's own href (a card's, a button's) has words null and is only told.
function eachLink(blocks, visit) {
  const paths = new Set();
  eachBlock(blocks, (_, path) => paths.add(path));
  eachBlock(blocks, (block, path) => {
    // A nested block is skipped here: eachBlock visits it with its own path.
    const walk = (v, at, depth) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v)) {
        for (let i = 0; i < v.length; i++) {
          const x = v[i];
          if (paths.has(`${at}/${i}`)) continue;
          if (isMap(x) && x.type === 'link') visit({ path, href: hrefOf(x), words: flat(x.children), image: hasAlt(x.children), list: v, from: i, to: i, node: x });
          else if (marked(x)) {
            // The run's address once, not again for each neighbour, as a leaf may carry any number of marks before
            // its link: while every place read is a plain value, none a getter, so reading it again gives the same.
            let same = bare(v) && data(v, i) && steady(x);
            const href = same ? markHref(x) : null;
            let to = i;
            for (;;) {
              same = same && data(v, to + 1) && (!isMap(v[to + 1]) || steady(v[to + 1]));
              if (!(marked(v[to + 1]) && markHref(v[to + 1]) === (same ? href : markHref(x)))) break;
              to++;
            }
            const run = v.slice(i, to + 1);
            visit({ path, href: same ? href : markHref(x), words: flat(run), image: hasAlt(run), list: v, from: i, to });
            i = to;
          } else walk(x, `${at}/${i}`, depth + 1);
        }
        return;
      }
      if (!isMap(v)) return;
      if (v.type === 'link' && v !== block) return void visit({ path, href: hrefOf(v), words: flat(v.children), image: hasAlt(v.children) });
      if (v === block && typeof v.href === 'string') visit({ path, href: v.href, words: null, type: v.type });
      for (const [k, x] of Object.entries(v)) if (k !== 'marks' && !paths.has(`${at}/${k}`)) walk(x, `${at}/${k}`, depth + 1);
    };
    walk(block, path, 0);
  });
}

const where = (href, show) => (href.trim() === '' ? '(no address)' : `"${show(href.trim())}"`);

/** link-empty's problems under `blocks`, in document order: { rule, path, message }. */
export function linkEmptyProblems(blocks, show = String) {
  const out = [];
  eachLink(blocks, (l) => {
    // An action's own address is action-label's.
    if (l.type === 'action') return;
    const said = l.words === null ? '' : l.words.trim();
    if (isPlaceholder(l.href)) {
      const what = l.words === null ? `the ${typeof l.type === 'string' ? `${show(l.type)} ` : ''}block's link` : said && !isInvisible(said) ? `the link "${show(said)}"` : 'the link';
      out.push({ rule: 'link-empty', path: l.path, message: `${what} goes to ${where(l.href, show)}, a placeholder that leads nowhere; give it its address or remove the link` });
    } else if (l.words !== null && isInvisible(l.words) && !l.image) {
      out.push({ rule: 'link-empty', path: l.path, message: `the link to ${show(l.href)} has only invisible characters for words, so there is nothing to click; give it words that say where it goes` });
    }
  });
  return out;
}

// Does rebuilding each list once give what the splices give: each list's links in reading order with none
// overlapping, the list open to growth and with no holes when a link in it is unwrapped, each marked leaf met once,
// no leaf's marks the same array as a list or a link's children, nor a link's children a list, and every list,
// leaf's marks and link's children a plain array, nothing frozen, sealed or read through a getter. Only property
// descriptors are read before a value, so asking runs no getter. Then no unwrap or mark taken off sees another, and
// nothing can throw part way. Each link must still be where the walk found it, as a getter or method run since may
// have moved it. A doc read from JSON always passes.
function onePass(found, lists) {
  const kids = new Set();
  for (const l of found)
    if (l.node) {
      const at = Object.getOwnPropertyDescriptor(l.list, l.from);
      if (at === undefined || !('value' in at) || at.value !== l.node) return false;
      if (!plain(l.node, 'children') || !Array.isArray(l.node.children) || !items(l.node.children, false) || !stockArray(l.node.children, true)) return false;
      kids.add(l.node.children);
    }
  for (const [list, links] of lists) {
    if (kids.has(list)) return false;
    for (let i = 1; i < links.length; i++) if (links[i - 1].to >= links[i].from) return false;
    // Every list first, before any leaf in it is read: a getter there runs when it is read.
    const unwrapped = links.some((l) => l.node);
    if (!items(list, unwrapped) || !stockArray(list, unwrapped)) return false;
    if (unwrapped) for (let i = 0; i < list.length; i++) if (!(i in list)) return false;
  }
  const leaves = new Set();
  const markLists = new Set();
  for (const l of found)
    if (!l.node)
      for (let k = l.from; k <= l.to; k++) {
        if (k >= l.list.length) return false;
        const leaf = l.list[k];
        // steady: taking the mark off reads each mark's type up to the link one, and a getter there would see the list.
        // One marks array on two leaves is read past its link mark the second time, so it is not allowed either.
        if (!isMap(leaf) || leaves.has(leaf) || !plain(leaf, 'marks') || !Array.isArray(leaf.marks) || !items(leaf.marks, true) || !stockArray(leaf.marks) || !steady(leaf)) return false;
        if (markLists.has(leaf.marks) || lists.has(leaf.marks) || kids.has(leaf.marks)) return false;
        leaves.add(leaf);
        markLists.add(leaf.marks);
      }
  return true;
}

// Is `o[key]` its own plain value that can be changed and taken out: not a getter, not frozen or sealed.
const plain = (o, key) => {
  const d = Object.getOwnPropertyDescriptor(o, key);
  return d !== undefined && 'value' in d && d.writable && d.configurable;
};

// Is each item of the array `a` a plain value, no getter; and, when `changed`, `a` open to growth and its length and
// every item open to change and enumerable (a splice puts an item back enumerable; writing it by index keeps it as
// it was): so a splice, a mark taken off or a rebuild does what it does on an array from JSON.
function items(a, changed) {
  if (changed && (!Object.isExtensible(a) || !Object.getOwnPropertyDescriptor(a, 'length').writable)) return false;
  for (let i = 0; i < a.length; i++) {
    const d = Object.getOwnPropertyDescriptor(a, i);
    if (d !== undefined && !('value' in d && (!changed || (d.writable && d.configurable && d.enumerable)))) return false;
  }
  return true;
}

/**
 * link-empty's fix, in place: each link node or link-marked run with a placeholder address and words to show (or an
 * image with alt) is unwrapped, its words left as plain text with their other marks. A link node with marks of its own,
 * one with no words and a block's own href are left. Returns the fixes, { rule, path, message }, in document order.
 */
export function fixEmptyLinks(blocks) {
  const found = [];
  eachLink(blocks, (l) => {
    if (!l.list || !isPlaceholder(l.href) || (!l.image && (l.words.trim() === '' || isInvisible(l.words)))) return;
    if (l.node && (!Array.isArray(l.node.children) || (Array.isArray(l.node.marks) && l.node.marks.length))) return;
    found.push(l);
  });
  const lists = new Map();
  for (const l of found) {
    const links = lists.get(l.list);
    if (links) links.push(l);
    else lists.set(l.list, [l]);
  }
  // One pass per list, not a splice per link and per child (each costs the list's length), when it gives what the
  // splices give: else the splices stay.
  const once = onePass(found, lists);
  // Last first, so unwrapping one leaves the places of the ones before it in its list as they were.
  for (const l of [...found].reverse()) {
    if (l.node) {
      if (once) continue;
      // One at a time, last first, not spread into the call: a link may hold any number of children.
      l.list.splice(l.from, 1);
      for (let k = l.node.children.length - 1; k >= 0; k--) l.list.splice(l.from, 0, l.node.children[k]);
    } else
      for (const leaf of l.list.slice(l.from, l.to + 1)) {
        leaf.marks.splice(leaf.marks.findIndex(isLinkMark), 1);
        if (!leaf.marks.length) delete leaf.marks;
      }
  }
  if (once)
    for (const [list, links] of lists) {
      if (!links.some((l) => l.node)) continue;
      const next = [];
      let at = 0;
      for (const l of links) {
        if (!l.node) continue;
        while (at < l.from) next.push(list[at++]);
        for (let k = 0; k < l.node.children.length; k++) next.push(l.node.children[k]);
        at = l.from + 1;
      }
      while (at < list.length) next.push(list[at++]);
      // In place, by index: the list is the doc's own, a link may hold any number of children, and no method of the
      // list's is called.
      for (let i = 0; i < next.length; i++) list[i] = next[i];
      list.length = next.length;
    }
  return found.map((l) => ({ rule: 'link-empty', path: l.path, message: `link to ${l.href.trim() || '(no address)'} -> plain text` }));
}
