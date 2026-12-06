// SPDX-License-Identifier: Apache-2.0
// The article of a saved web page, found in readHtml's tree before its blocks are read: the one
// <main>, else the one <article>, else the one [role=main], else the block container whose
// paragraphs score best by length and commas, less its link share (the readability approach, kept
// small). Page parts are left out of it: nav, header and footer outside a <main>, <article> or <blockquote>,
// link-heavy asides, navigation/banner/contentinfo/complementary roles, an id or class naming a
// cookie, consent, share, social, newsletter, breadcrumb, sidebar or toc part, and hidden elements.

export const PAGE_PARTS_LEFT_OUT = 'page_parts_left_out';

const WS = /[ \t\n\r\f]+/g;
const EDGES = { nav: 'navigation', header: 'header', footer: 'footer' };
const ROLES = { navigation: 'navigation', banner: 'header', contentinfo: 'footer', complementary: 'sidebar' };
const NAMED = { cookie: 'cookie', consent: 'cookie', share: 'share', social: 'share', newsletter: 'newsletter', breadcrumb: 'breadcrumb', sidebar: 'sidebar', toc: 'toc' };
const LANDMARKS = new Set(['main', 'article']);

const elements = (node) => node.children.filter((c) => typeof c !== 'string');
const len = (s) => s.replace(WS, ' ').trim().length;
const hidden = (a) => a.has('hidden') || /^\s*true\s*$/i.test(a.get('aria-hidden') ?? '') || /(?:^|;)\s*display\s*:\s*none/i.test(a.get('style') ?? '');
// The id and class words, camelCase and dashes split, a plural s dropped: share-buttons, cookieBar, breadcrumbs.
const named = (a) => `${a.get('id') ?? ''} ${a.get('class') ?? ''}`.split(/[^A-Za-z0-9]+|(?<=[a-z])(?=[A-Z])/).map((w) => w.toLowerCase().replace(/s$/, ''));
// Words or a picture, so a part with nothing to show is left out uncounted.
const said = (node) => typeof node === 'string' ? len(node) > 0 : node.name === 'img' || node.children.some(said);

/** Each element's { len, link } text lengths, and its parent. */
function measure(node, sizes, parents, inLink = false) {
  let all = 0;
  let link = 0;
  for (const c of node.children) {
    if (typeof c === 'string') {
      const n = len(c);
      all += n;
      if (inLink) link += n;
      continue;
    }
    parents.set(c, node);
    const r = measure(c, sizes, parents, inLink || c.name === 'a');
    all += r.len;
    link += r.link;
  }
  const r = { len: all, link };
  sizes.set(node, r);
  return r;
}

/**
 * The page's article and what was left out: { content, lead?, left: { kind: count }, at? }, the
 * tree pruned in place. `lead` is the page's h1 above a scored container that has none.
 */
export function keepContent(root) {
  const sizes = new Map();
  const parents = new Map();
  measure(root, sizes, parents);
  const own = (n) => sizes.get(n).len - sizes.get(n).link;
  const page = own(root);
  // What kind of page part an element is, else null; `edges` leaves out nav, header and footer too.
  // One that holds most of the page's words is never a part (a <body class="has-sidebar">).
  const kindOf = (el, edges) => {
    const a = el.attrs;
    if (hidden(a)) return 'hidden';
    if (own(el) * 2 > page) return null;
    if (edges && Object.hasOwn(EDGES, el.name)) return EDGES[el.name];
    const role = (a.get('role') ?? '').trim().toLowerCase();
    if (Object.hasOwn(ROLES, role)) return ROLES[role];
    if (el.name === 'aside' && sizes.get(el).link * 2 > sizes.get(el).len) return 'sidebar';
    const word = named(a).find((w) => Object.hasOwn(NAMED, w));
    return word ? NAMED[word] : null;
  };

  const found = (pred, node = root, out = []) => {
    for (const c of elements(node)) {
      if (pred(c)) out.push(c);
      found(pred, c, out);
    }
    return out;
  };
  const one = (pred) => {
    const all = found(pred).filter((n) => !hidden(n.attrs) && own(n) > 0);
    return all.length === 1 ? all[0] : null;
  };
  const landmark = one((n) => n.name === 'main') ?? one((n) => n.name === 'article') ?? one((n) => (n.attrs.get('role') ?? '').trim().toLowerCase() === 'main');
  const content = landmark ?? scored(root, sizes, parents, kindOf);

  // Leave the page parts out, everywhere; the content and the elements holding it stay.
  const holds = new Set();
  for (let n = content; n; n = parents.get(n)) holds.add(n);
  const left = {};
  let at;
  const note = (kind, el) => {
    left[kind] = (left[kind] ?? 0) + 1;
    if (el.at !== undefined && (at === undefined || el.at < at)) at = el.at;
  };
  const prune = (node, edges) => {
    node.children = node.children.filter((c) => {
      if (typeof c === 'string') return true;
      const inner = edges && !(landmark && c === content) && !LANDMARKS.has(c.name) && c.name !== 'blockquote'; // a quote's <footer> is its source
      const kind = holds.has(c) ? null : kindOf(c, edges);
      if (kind) {
        if (said(c)) note(kind, c);
        return false;
      }
      prune(c, inner);
      return true;
    });
  };
  prune(root, true);

  // The page's h1 above a scored container with none of its own leads it.
  const firstH1 = (node) => found((n) => n.name === 'h1', node)[0];
  const lead = content !== root && !landmark && !firstH1(content) ? firstH1(root) : undefined;
  // What else lies outside the content is left out too.
  const outside = (node) => {
    for (const c of node.children) {
      if (c === content || c === lead) continue;
      if (holds.has(c) || (lead && typeof c !== 'string' && found((n) => n === lead, c).length)) outside(c);
      else if (said(c)) note('other', typeof c === 'string' ? node : c);
    }
  };
  if (content !== root) outside(root);
  return { content, ...(lead ? { lead } : {}), left, ...(at === undefined ? {} : { at }) };
}

// The container whose paragraphs score best: each <p> outside page parts gives its parent
// 1 + its commas + a point per 100 characters (3 at most), its grandparent half that, and a
// container's score falls with its link share. It is taken when it holds 250 characters or
// more and the words outside it and its page parts come to a tenth of its own at most; else the
// whole page.
function scored(root, sizes, parents, kindOf) {
  const score = new Map();
  const plain = new Map(); // words outside links and page parts
  const walk = (node) => {
    let words = 0;
    for (const c of node.children) {
      if (typeof c === 'string') {
        words += node.name === 'a' ? 0 : len(c);
        continue;
      }
      if (kindOf(c, true)) continue;
      words += c.name === 'a' ? 0 : walk(c);
      if (c.name !== 'p' || !sizes.get(c).len) continue;
      const text = sizes.get(c).len;
      const s = 1 + (raw(c).match(/,/g)?.length ?? 0) + Math.min(3, Math.floor(text / 100));
      score.set(node, (score.get(node) ?? 0) + s);
      const up = parents.get(node);
      if (up) score.set(up, (score.get(up) ?? 0) + s / 2);
    }
    plain.set(node, words);
    return words;
  };
  walk(root);
  let best = root;
  let top = -1;
  const ranked = (node) => {
    if (score.has(node)) {
      const { len: all, link } = sizes.get(node);
      const s = score.get(node) * (1 - (all ? link / all : 0));
      if (s > top) [best, top] = [node, s];
    }
    for (const c of elements(node)) if (plain.has(c)) ranked(c);
  };
  ranked(root);
  const mine = plain.get(best);
  return best !== root && mine >= 250 && plain.get(root) - mine <= mine / 10 ? best : root;
}

const raw = (node) => (typeof node === 'string' ? node : node.children.map(raw).join(''));

/** The notice for what keepContent left out, else none. */
export function leftOutNotice({ left, at }, lineAt) {
  if (!Object.keys(left).length) return [];
  const sorted = Object.fromEntries(Object.entries(left).sort(([a], [b]) => (a < b ? -1 : 1)));
  return [{ code: PAGE_PARTS_LEFT_OUT, path: '/blocks', line: at === undefined ? 1 : lineAt(at), left: sorted, fix: 'import with --whole-page to keep the whole page' }];
}
