// The playground's Citations setting: off, numeric or author–year. When on and a references doc is at hand,
// the preview and every output tab show the doc as render --cite writes it, by @portable-doc/text's citeDoc
// (bundled, not copied), and each key the references doc lacks is a Check tab row naming its closest key.
// The references doc is the open folder's doc the Settings' portable-doc.json names ("references"), else its
// references.json, else one pasted in the Settings. The style rides in a share link as `&cite=<style>` and is
// kept in localStorage. Plain functions: the tests run them without a browser.
import { citeDoc } from '@portable-doc/text';
import { blockIds } from '../../packages/cli/citations.js';
import { closest } from '../../packages/cli/closest.js';
import { parseJson } from './parse.js';

/** The Citations choices, [style, label] each: Off ('') first, then render --cite's styles. */
export const CITE_STYLES = [['', 'Off'], ['numeric', 'Numeric: [1]'], ['author-year', 'Author–year: (Knuth 1984)']];
export const CITE_KEY = 'portable-doc:playground-cite';
const FIELD = '&cite=';
const REFERENCES = 'references.json';

/** `style` when render --cite takes it, else '' (off). */
export const knownCite = (style) => (typeof style === 'string' && style !== '' && CITE_STYLES.some(([s]) => s === style) ? style : '');

/** `hash` with Citations `style` as a field after the settings; off adds nothing. */
export const withCite = (hash, style) => (knownCite(style) ? `${hash}${FIELD}${style}` : hash);

/** A hash split into the rest and its style: { hash, cite }, cite null when it has none, '' when it names none known. */
export function splitCite(hash) {
  const at = hash.lastIndexOf(FIELD);
  return at === -1 ? { hash, cite: null } : { hash: hash.slice(0, at), cite: knownCite(hash.slice(at + FIELD.length)) };
}

/** The style kept in `storage` from the last visit, '' when none or the store refuses. */
export function storedCite(storage) {
  try {
    return knownCite(storage?.getItem(CITE_KEY));
  } catch {
    return '';
  }
}

/** Keeps `style` for the next visit; off forgets it. */
export function storeCite(storage, style) {
  try {
    if (knownCite(style)) storage?.setItem(CITE_KEY, style);
    else storage?.removeItem(CITE_KEY);
  } catch {
    // A full or blocked store keeps nothing.
  }
}

/**
 * Where the references doc is: { text, from }, the open `folder`'s doc `name` names (the Settings' "references",
 * else references.json), else the `pasted` text; null when there is none.
 */
export function referencesSource({ folder = null, name = null, pasted = '' } = {}) {
  const want = (name ?? REFERENCES).replace(/^\.\//, '');
  const found = folder?.docs.find((d) => d.path === want);
  if (found) return { text: found.text, from: found.path };
  return /\S/.test(pasted) ? { text: pasted, from: 'the pasted references doc' } : null;
}

/** referencesSource's doc read: { doc, from }, { error, from } when its text is not JSON, null when there is none. */
export function readReferences(source) {
  if (!source) return null;
  const parsed = parseJson(source.text);
  return parsed.ok ? { doc: parsed.value, from: source.from } : { error: parsed.error.message, from: source.from };
}

/**
 * What the preview and output tabs show of `doc` with Citations `style` and `references` (a references doc,
 * or null): { doc, rows }. doc is citeDoc's, or `doc` as it is when off, with no references or nothing
 * cited; rows a Check tab row for each key the references doc lacks, under links as check's are, with its
 * closest key when one is within two edits.
 */
export function citedOf(doc, style, references) {
  if (!knownCite(style) || !references || doc === undefined) return { doc, rows: [] };
  const cited = citeDoc(doc, references, { style });
  const keys = [...blockIds(references)];
  const rows = cited.missing.map(({ key, path }) => {
    const near = closest(key, keys);
    const hint = near ? `; closest is @${near}` : '';
    return { check: 'links', rule: 'citation-missing', path, message: `[@${key}] names no entry of the references doc, so it is kept as written${hint}`, ...(near ? { closest: near } : {}) };
  });
  return { doc: cited.doc, rows };
}
