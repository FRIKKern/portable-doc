// The Markdown tab's flavor picker: the doc as a site's Markdown (GitHub, GitLab, MkDocs, ...), as
// toMarkdown's flavor option writes it. The choice is kept in localStorage and rides in a share
// link as `&flavor=<name>`. Plain functions: the tests run them without a browser.
import { MARKDOWN_FLAVORS, toMarkdown } from '@portable-doc/text';

export const FLAVOR_KEY = 'portable-doc:playground-markdown-flavor';
const LABELS = { github: 'GitHub', gitlab: 'GitLab', mkdocs: 'MkDocs', docusaurus: 'Docusaurus', obsidian: 'Obsidian', hugo: 'Hugo', myst: 'MyST', jekyll: 'Jekyll' };
const FIELD = /&flavor=([^&]*)/;

/** Whether `name` is a flavor toMarkdown takes. */
export const isFlavor = (name) => typeof name === 'string' && MARKDOWN_FLAVORS.includes(name);

/** The picker's choices, [name, label] each: '' (readable Markdown) first, then every flavor of `names` in its order. */
export const flavorsOf = (names = MARKDOWN_FLAVORS) => [['', 'Readable'], ...names.map((name) => [name, LABELS[name] ?? name])];

/** The doc as `flavor`'s Markdown, as toMarkdown(doc, { flavor }) writes it. */
export const flavoredOf = (doc, flavor) => toMarkdown(doc, { flavor });

/** A hash split into the rest and its flavor field: { hash, flavor }, flavor null when there is none or it names no flavor. */
export function splitFlavor(hash) {
  const found = FIELD.exec(hash);
  if (!found) return { hash, flavor: null };
  return { hash: hash.slice(0, found.index) + hash.slice(found.index + found[0].length), flavor: isFlavor(found[1]) ? found[1] : null };
}

/** `hash` with `flavor` added as `&flavor=<name>`; `hash` as it is for readable Markdown. */
export const withFlavor = (hash, flavor) => (isFlavor(flavor) ? `${hash}&flavor=${flavor}` : hash);

/** The kept flavor, '' (readable) when there is none, it is not a flavor or the store refuses. */
export function storedFlavor(storage) {
  try {
    const name = storage?.getItem(FLAVOR_KEY);
    return isFlavor(name) ? name : '';
  } catch {
    return '';
  }
}

/** Keeps `flavor` for the next visit; readable Markdown forgets it. */
export function storeFlavor(storage, flavor) {
  try {
    if (isFlavor(flavor)) storage?.setItem(FLAVOR_KEY, flavor);
    else storage?.removeItem(FLAVOR_KEY);
  } catch {
    // A full or blocked store keeps nothing.
  }
}
