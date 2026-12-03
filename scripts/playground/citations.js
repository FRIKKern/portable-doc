// The playground's Citations setting: off, numeric or author–year. When on and a references doc is at
// hand (pasted in the Settings pane, else the folder's doc the settings' "references" names, else the
// folder's doc titled References, as import writes a .bib), the doc's [@key] citations go through
// citeDoc, the pass render --cite runs (packages/text/citations.js, bundled, not copied), before the
// preview and every output tab; each key the references doc has not is a Check tab row with its
// closest key. The style rides in a share link as `&cite=<style>`. Plain functions: the tests run them
// without a browser.
import { citeDoc } from '@portable-doc/text';
import { blockIds } from '../../packages/cli/citations.js';
import { closest } from '../../packages/cli/closest.js';
import { parseJson } from './parse.js';

/** The setting's choices, [style, label] each: Off ('') first. */
export const CITE_STYLES = [
  ['', 'Off'],
  ['numeric', 'Numeric [1]'],
  ['author-year', 'Author–year (Knuth 1984)'],
];
const FIELD = '&cite=';
// A key longer than this gets no closest key, as portable-doc cite says: edit distance grows with the square of the length.
const MAX_KEY = 200;
const size = (s) => Array.from(s).length;

/** `style` when it is numeric or author-year, else '' (off): a linked choice the page does not know is dropped. */
export const knownCite = (style) => (style === 'numeric' || style === 'author-year' ? style : '');

/** A share `hash` carrying citation style `style` as its last field; off adds nothing. */
export const withCite = (hash, style) => (knownCite(style) ? `${hash}${FIELD}${style}` : hash);

/** A hash split into the rest and its style: { hash, cite }, cite null when it has none, '' when it names none known. */
export function splitCite(hash) {
  const at = hash.lastIndexOf(FIELD);
  return at === -1 ? { hash, cite: null } : { hash: hash.slice(0, at), cite: knownCite(hash.slice(at + FIELD.length)) };
}

/**
 * The references doc: the `pasted` text when it holds any ({ doc, from: 'pasted', text }, or { error }),
 * else the doc of `folder` ({ docs: [{ path, text }] }) at the path `config`'s references names, else
 * its doc titled References: { doc, from: its path, text }. null when there is none.
 */
export function referencesOf(pasted, folder = null, config = null) {
  if (/\S/.test(pasted ?? '')) {
    const parsed = parseJson(pasted);
    return parsed.ok ? { doc: parsed.value, from: 'pasted', text: pasted } : { error: `the pasted references doc is not JSON (${parsed.error.message})` };
  }
  const docs = folder?.docs ?? [];
  const named = typeof config?.references === 'string' ? config.references.replace(/^(?:\.\/)+/, '') : null;
  const titled = /"title"\s*:\s*"References"/;
  for (const d of [...docs.filter((x) => x.path === named), ...docs.filter((x) => x.path !== named && titled.test(x.text))]) {
    const parsed = parseJson(d.text);
    if (parsed.ok && (d.path === named || parsed.value?.title === 'References')) return { doc: parsed.value, from: d.path, text: d.text };
  }
  return null;
}

const on = (cite) => Boolean(knownCite(cite?.style) && cite.references?.doc !== undefined);

/** `doc` as the preview and the output tabs show it: with `cite` ({ style, references }) on, citeDoc's doc; else `doc` as it is. */
export const citedOf = (doc, cite) => (on(cite) && doc !== undefined ? citeDoc(doc, cite.references.doc, { style: cite.style }).doc : doc);

/**
 * With `cite` on, a Check row for each key of `doc` the references doc has not, as citeDoc finds them:
 * { check: 'cite', rule: 'citation-missing', path, message }, path the inline content holding it (into
 * { blocks }) and the message naming the closest key within 2 edits, as portable-doc cite finds it.
 */
export function citeRows(doc, cite) {
  if (!on(cite) || doc === undefined) return [];
  const { missing, more } = citeDoc(doc, cite.references.doc, { style: cite.style });
  const keys = [...blockIds(cite.references.doc)];
  const rows = missing.map(({ key, path }) => {
    const near = size(key) > MAX_KEY ? undefined : closest(key, keys.filter((k) => Math.abs(size(k) - size(key)) <= 2));
    return { check: 'cite', rule: 'citation-missing', path, message: `[@${key}] is not in the references doc, so it shows as written${near ? `; did you mean [@${near}]?` : ''}` };
  });
  if (more) rows.push({ check: 'cite', rule: 'citation-missing', path: '', message: `${more} more keys are not in the references doc` });
  return rows;
}

/** What the Settings pane says of the setting: off, no references doc, the pasted one broken, or where the entries come from. */
export function citeStateOf(cite) {
  if (!knownCite(cite?.style)) return { state: 'off', text: 'Citations off: each [@key] shows as written.' };
  if (cite.references?.error) return { state: 'error', text: `Not applied: ${cite.references.error}.` };
  if (!on(cite)) return { state: 'none', text: 'No references doc: paste one below, or open a folder holding the doc portable-doc.json\'s "references" names or one titled References.' };
  const count = blockIds(cite.references.doc).size;
  const from = cite.references.from === 'pasted' ? 'the pasted references doc' : cite.references.from;
  return { state: 'applied', text: `Applied, as render --cite does: ${count} ${count === 1 ? 'entry' : 'entries'} from ${from}.` };
}
