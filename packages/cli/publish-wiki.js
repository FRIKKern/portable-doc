// SPDX-License-Identifier: Apache-2.0
// publish --to github-wiki: page names as a GitHub wiki names its pages, [[links]] between them and _Sidebar.md.

// Names the wiki keeps for itself, case ignored: Home is the folder's index or first doc.
const RESERVED = ['home', '_sidebar', '_footer'];

/** A title as a wiki page's file name: no character a page name cannot hold, each run of spaces one hyphen. */
export const pageName = (title) =>
  title
    .replace(/[\\/:*?"<>|#%[\]\x00-\x1f\x7f]/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/^[-._]+|[-.]+$/g, '');

/** The id of the doc that is Home.md: an index, readme or home doc at the folder's top, else the first. */
export const homeOf = (docs) => (docs.find((d) => /^(?:index|readme|home)$/i.test(d.id)) ?? docs[0])?.id;

/** Each doc's page name by id, docs [{ id, title }] in order: the doc whose id is `home` gets Home, the rest their title's name, -2, -3 on a clash, case ignored. */
export function pageNames(docs, home) {
  const taken = new Set(RESERVED);
  const names = new Map(home === undefined ? [] : [[home, 'Home']]);
  for (const d of docs) {
    if (d.id === home) continue;
    const base = pageName(d.title) || pageName(d.id.split('/').pop()) || 'Page';
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}-${n}`;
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

const regex = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/**
 * Markdown `md` with each [words](<sentinel><n>) as its wiki link to targets[n], { name, anchor }, and
 * any other use of the sentinel (a link around an image, a button) as the page's address.
 */
export function wikiLinks(md, sentinel, targets) {
  const at = regex(sentinel);
  return md
    .replace(new RegExp(`\\[((?:[^[\\]\\\\\\n]|\\\\.)*)\\]\\(<?${at}(\\d+)>?\\)`, 'g'), (m, words, n, i, all) => {
      const t = targets[Number(n)];
      return wikiLink(words, t.name, t.anchor, all[all.lastIndexOf('\n', i) + 1] === '|');
    })
    .replace(new RegExp(`${at}(\\d+)`, 'g'), (m, n) => href(targets[Number(n)].name, targets[Number(n)].anchor));
}

const mdWords = (s) => s.replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>|~]/g, '\\$&');

/** _Sidebar.md's list: the outline (navTree) as nested bullets, each page a [[link]] by its title, each folder its name. */
export function sidebar(items, names, pad = '') {
  return items
    .map((n) => (n.folder === undefined ? `${pad}- ${wikiLink(mdWords(n.title), names.get(n.id))}\n` : `${pad}- ${mdWords(n.folder)}\n${sidebar(n.items, names, `${pad}  `)}`))
    .join('');
}
