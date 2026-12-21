// SPDX-License-Identifier: Apache-2.0
// rename --title and rename_doc's title: give one of the docs a new title and rewrite each [[Old title]] wikilink that names it,
// resolved as links --check resolves one (wikilinks.js), each target written in place as rename writes a file-name one.

import { wikiTarget } from './wikilink-links.js';
import { wikiPages, wikilinks } from './wikilinks.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/**
 * Gives docs[at] (`docs` [{ name, doc }], names as they are after any rename) the title `title`, in place: its title, its
 * first h1 when that reads the old title, and in every doc each [[Old title]], [[Old title#heading]] or [[Old title|words]]
 * that names it (case and outer spaces ignored), the #heading and alias kept. Gives { bare: true } for a doc that is a
 * bare list of blocks, { taken: name } for the doc whose title or file name the new title is already, else
 * { from, to, places: [{ name, path, from, to }] }.
 */
export function retitle(docs, at, title) {
  const own = docs[at].doc;
  if (!isMap(own)) return { bare: true };
  const to = title.trim();
  const from = typeof own.title === 'string' ? own.title.trim() : '';
  const pages = wikiPages(docs.map(({ name, doc }) => ({ file: name, doc })));
  const taken = pages.findIndex((p, i) => i !== at && p.keys.has(to.toLowerCase()));
  if (taken >= 0) return { taken: docs[taken].name };

  const places = [];
  const h1 = blocksOf(own).findIndex((b) => isMap(b) && b.type === 'heading' && b.level === 1);
  const head = h1 < 0 ? undefined : blocksOf(own)[h1];
  const text = head?.content;
  // An h1 is its content's one plain text, or its text string when it has no content.
  const only = Array.isArray(text) && text.length === 1 && isMap(text[0]) && text[0].type === 'text' && !text[0].marks?.length ? text[0]
    : head !== undefined && text === undefined && typeof head.text === 'string' ? { get value() { return head.text; }, set value(v) { head.text = v; } } : undefined;
  if (from !== '' && typeof only?.value === 'string' && only.value.trim() === from && from !== to) {
    places.push({ name: docs[at].name, path: `/blocks/${h1}`, from: only.value, to });
    only.value = to;
  }
  if (Object.hasOwn(own, 'title')) own.title = to;
  else {
    // The title first among the doc's keys when it had none.
    const rest = { ...own };
    for (const key of Object.keys(own)) delete own[key];
    Object.assign(own, { title: to }, rest);
  }

  // Pages were read before the title changed, so each link resolves as it did; one by file name is left.
  for (const { name, doc } of from === '' ? [] : docs) {
    for (const w of wikilinks(blocksOf(doc))) {
      const cut = w.target.indexOf('#');
      const page = (cut < 0 ? w.target : w.target.slice(0, cut)).trim();
      const key = page.toLowerCase();
      if (key !== from.toLowerCase() || key === pages[at].base || page === to) continue;
      if (wikiTarget(page, pages, undefined)?.page !== pages[at]) continue;
      const next = to + (cut < 0 ? '' : w.target.slice(cut));
      places.push({ name, path: w.path, from: w.href, to: `[[${next}]]` });
      w.set(next, { retitle: true });
    }
  }
  return { from, to, places };
}
