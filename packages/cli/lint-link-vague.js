// SPDX-License-Identifier: Apache-2.0
// link-vague's fix for lint --fix, with no file reads so the playground bundles it: a link that says only
// "click here" or "read more" gets the words of what it opens, the heading its #anchor reaches, else the
// linked doc's title. When the vague words end the sentence ("For setup, click here."), "see" goes before
// them ("For setup, see Setup."). The address, the id and the marks stay; an external link is left, as
// its page's title is not known without fetching it, and nothing is fetched.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { anchors } from './anchors.js';
import { eachBlock, markHref } from './block-walk.js';
import { headings, isVague } from './lint-core.js';
import { fragment, isRelative, target } from './link-list.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const flat = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(flat).join('') : isMap(v) ? (typeof v.value === 'string' ? v.value : flat(v.children)) : '');
// A plain text leaf, no link on it: the words a "see" can join.
const plain = (v) => isMap(v) && v.type !== 'link' && typeof v.value === 'string' && markHref(v) === null;
const hrefOf = (n) => {
  const href = (isMap(n.attrs) ? n.attrs.href : undefined) ?? n.href;
  return typeof href === 'string' ? href : '';
};

/** A doc's heading words by their anchors, as links reach them: Map of #name to the heading's text. */
export function headingTitles(blocks) {
  const heads = headings(blocks);
  return new Map(anchors(heads).map((name, i) => [name, heads[i].text]));
}

/** A doc's title: its meta.title, else its first heading's words; '' when it has neither. */
export function docTitle(doc) {
  const title = isMap(doc) && isMap(doc.meta) && typeof doc.meta.title === 'string' ? doc.meta.title.trim() : '';
  return title || (headings(Array.isArray(doc) ? doc : (doc?.blocks ?? []))[0]?.text ?? '');
}

/**
 * Fixes link-vague in `blocks` in place: { fixes, left }, each { rule, path, message }, `left` the vague links
 * kept with why. `linkedTitle(file, name)` gives the title a relative link to `file` (#name, '' for none) opens,
 * or '' when it does not read; unset, such links are left too.
 */
export function fixVagueLinks(blocks, linkedTitle = undefined) {
  const own = headingTitles(blocks);
  const titleOf = (href) => {
    if (href.startsWith('#')) return own.get(fragment(href)) || { why: `no heading here has the anchor #${fragment(href)}` };
    if (!isRelative(href)) return { why: `${href || '(no address)'} is not in the folder, and its page's title is not fetched` };
    if (!linkedTitle) return { why: `${target(href)} is not read here; run lint --fix on the file` };
    return linkedTitle(target(href), fragment(href)) || { why: `${target(href)} gives no title${fragment(href) ? ` for #${fragment(href)}` : ''}` };
  };
  const paths = new Set();
  eachBlock(blocks, (_, path) => paths.add(path));
  const fixes = [];
  const left = [];
  const fix = (list, i, path) => {
    const v = list[i];
    const node = v.type === 'link';
    const words = node ? flat(v.children) : v.value;
    // A run of leaves under one link is not one leaf's words: left to the writer.
    if (!isVague(words) || (!node && [list[i - 1], list[i + 1]].some((n) => isMap(n) && n.type !== 'link' && markHref(n) === markHref(v)))) return;
    const title = titleOf(node ? hrefOf(v) : markHref(v));
    if (typeof title !== 'string') return void left.push({ rule: 'link-vague', path, message: title.why });
    if (node) {
      const first = Array.isArray(v.children) ? v.children.find((c) => isMap(c) && typeof c.value === 'string') : undefined;
      v.children = [first ? { ...first, value: title } : { type: 'text', value: title }];
    } else v.value = title;
    // The vague words end the sentence after a clause ("For setup, click here."): "see" goes before the title.
    const before = list[i - 1];
    const starts = i === 0 || (plain(before) && /(^|[.!?]\s+)$/.test(before.value));
    const clause = starts || (plain(before) && /[,;:]\s+$/.test(before.value));
    const ends = i === list.length - 1 || (plain(list[i + 1]) && /^[.!?]/.test(list[i + 1].value));
    if (clause && ends) {
      const see = starts ? 'See ' : 'see ';
      if (plain(before)) before.value += see;
      else list.splice(i, 0, { type: 'text', value: see });
    }
    fixes.push({ rule: 'link-vague', path, message: `${words.trim()} -> ${clause && ends ? (starts ? 'See ' : 'see ') : ''}${title}` });
  };
  eachBlock(blocks, (block, path) => {
    // A nested block is skipped here: eachBlock visits it with its own path.
    const walk = (v, at, depth) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v)) {
        // Last first, so a "See " put in before a link leaves the places still to visit as they were.
        for (let i = v.length - 1; i >= 0; i--) {
          if (paths.has(`${at}/${i}`)) continue;
          if (isMap(v[i]) && (v[i].type === 'link' || (typeof v[i].value === 'string' && markHref(v[i]) !== null))) fix(v, i, path);
          else walk(v[i], `${at}/${i}`, depth + 1);
        }
      } else if (isMap(v)) {
        for (const [k, x] of Object.entries(v)) if (k !== 'marks' && !paths.has(`${at}/${k}`)) walk(x, `${at}/${k}`, depth + 1);
      }
    };
    const [f, l] = [fixes.length, left.length];
    walk(block, path, 0);
    // Walked last first: each block's own back in reading order.
    for (const x of fixes.splice(f).reverse()) fixes.push(x);
    for (const x of left.splice(l).reverse()) left.push(x);
  });
  return { fixes, left };
}
