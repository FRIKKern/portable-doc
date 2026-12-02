// Every way text enters the playground editor, as one list, and the editor's doc itself: it is
// created here, in useEditorDoc, and changes only through `enter`, so each way is held to the
// cap. playground.test.mjs drives each door of the real page with one byte over the cap and
// one byte under.
import { useEffect, useRef, useState } from 'react';
import { closestExample } from './near.js';
import { tidyJson } from './parse.js';
import { fromLatex, fromOrg, readHtml } from '@portable-doc/text';
import { readCsv } from '../../packages/cli/csv-import.js';
import { docFromImport, docFromMarkdown, docFromMdx, docFromNotebook } from './outputs.js';
import { docFromHtml } from './paste-html.js';
import { decodeShare, MAX_DOC_BYTES, overCap } from './share.js';
import { draftAge, pageStorage, readDraft, readDraftAt, replaced, saveDraft, saveReplaced } from './draft.js';

const MB = MAX_DOC_BYTES / 1_000_000;
const pretty = (value) => JSON.stringify(value, null, 2);

/**
 * An imported doc ({ text, blocks, notices } or { error }) as a way in gives it: in the status how many
 * blocks it made `from`, how many notices the import gave and where the first one is.
 */
function imported(made, from) {
  if (made.error) return { error: made.error };
  const said = `Made a doc of ${made.blocks} ${made.blocks === 1 ? 'block' : 'blocks'} from ${from}.`;
  const [first] = made.notices;
  if (!first) return { text: made.text, status: said };
  const count = made.notices.length;
  const where = `${first.cell ? ` in cell ${first.cell}` : ''}${first.line ? ` at line ${first.line}` : ''}`;
  return { text: made.text, status: `${said} ${count} ${count === 1 ? 'notice' : 'notices'}, the first ${first.code}${where}.` };
}

// An HTML file's { doc, notices } as `portable-doc import page.html` reads it: its <title> the doc's title.
function htmlDoc(html) {
  const { blocks, notices, title } = readHtml(html);
  return { doc: { ...(title ? { title } : {}), blocks }, notices };
}

const html = { from: 'the HTML page', read: (text) => docFromImport(htmlDoc(text), 'The HTML page'), types: ['text/html'] };
const markdown = { from: 'the Markdown', read: docFromMarkdown, types: ['text/markdown'] };
const csv = { from: 'the table', read: (text, name) => docFromImport(readCsv(text, name), 'The table') };
// EPUB and Word files are zip archives the command line unzips with node:zlib, which a page cannot bundle.
const zipped = (what) => ({ cli: what });

/**
 * Every file ending Open file and a drop know, lowercase, each as the importer `portable-doc import` uses
 * for it: { from, read(text, name) } giving { text, blocks, notices } or { error }, with `from` the words the
 * status says it was made from and `types` its media types for the Open dialog; { cli } for a file only the
 * command line can import, `cli` naming what it is; a .json file goes in as it is.
 */
export const FILE_TYPES = Object.freeze({
  json: { types: ['application/json'] },
  md: markdown,
  markdown,
  mdx: { from: 'the MDX', read: docFromMdx },
  ipynb: { from: 'the notebook', read: docFromNotebook },
  html,
  htm: html,
  org: { from: 'the Org file', read: (text) => docFromImport(fromOrg(text), 'The Org file') },
  tex: { from: 'the LaTeX', read: (text) => docFromImport(fromLatex(text), 'The LaTeX') },
  csv,
  tsv: csv,
  epub: zipped('an EPUB book'),
  docx: zipped('a Word file'),
});

/** The Open dialog's accept list: each ending in FILE_TYPES the playground imports itself, then their media types. */
export const OPEN_ACCEPT = (() => {
  const opened = Object.entries(FILE_TYPES).filter(([, type]) => !type.cli);
  return [...opened.map(([ending]) => `.${ending}`), ...new Set(opened.flatMap(([, type]) => type.types ?? []))].join(',');
})();

/**
 * Each way in takes its input and gives { text, status } for the editor, { error } when
 * it refuses the input, or {} when there is nothing to take (a page with no share link).
 */
export const WAYS_IN = Object.freeze({
  /** JSON typed or pasted into the editor, or the editor's own JSON formatted. Going in clears any message. */
  typed: (text) => (overCap(text) ? { error: `The doc is too big for the editor (over ${MB} MB)` } : { text, status: '' }),
  /** Markdown pasted in the Markdown box: its doc's JSON, and in the status how many notices the import gave and the first one's code. */
  markdown: (markdown) => imported(docFromMarkdown(markdown), 'the Markdown'),
  /**
   * HTML pasted from a web page or Google Docs into the Markdown box or an empty editor, read by the
   * HTML import (paste-html.js): its doc's JSON, each block a fresh id, and the import's notices as the Markdown way says them.
   */
  html: (html) => imported(docFromHtml(html), 'the pasted page'),
  /**
   * A file picked with Open file or dropped on the editor (a File, or anything with name, size and
   * text()), read by its ending's row in FILE_TYPES: a .json file goes in as it is, any other the doc
   * its importer makes, the import's notices in the status as the Markdown way says them; an ending only
   * the command line imports says to run `portable-doc import`; any other name is JSON when its text
   * starts with { or [, else Markdown.
   */
  file: async (file) => {
    const ending = /\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase();
    const type = Object.hasOwn(FILE_TYPES, ending ?? '') ? FILE_TYPES[ending] : null;
    if (type?.cli) {
      const stem = file.name.slice(0, -ending.length - 1) || 'doc';
      return { error: `${file.name} is ${type.cli}, which the playground cannot open; import it with portable-doc import ${file.name} -o ${stem}.json` };
    }
    const refused = { error: `${file.name} is too big for the editor (over ${MB} MB)` };
    if (overCap(file.size ?? 0)) return refused;
    let text;
    try {
      text = await file.text();
    } catch {
      return { error: `Could not read ${file.name}` };
    }
    if (overCap(text)) return refused;
    const json = type ? !type.read : /^\uFEFF?\s*[[{]/.test(text);
    if (json) return { text, status: `Opened ${file.name} as JSON.` };
    const made = imported((type ?? markdown).read(text, file.name), (type ?? markdown).from);
    return made.error ? { error: `${file.name}: ${made.error}` } : { text: made.text, status: `Opened ${file.name}. ${made.status}` };
  },
  /** A share link in the page's hash, on load and on hashchange. */
  link: async (hash) => {
    let shared;
    try {
      shared = await decodeShare(hash);
    } catch (error) {
      return { error: error.message };
    }
    return shared === null ? {} : { text: tidyJson(shared, MAX_DOC_BYTES), status: 'Opened the doc from the link.' };
  },
  /** A built-in example picked from the menu. */
  example: (example) => {
    const text = pretty(example.doc);
    return overCap(text) ? { error: `${example.label} is too big for the editor (over ${MB} MB)` } : { text, status: `Loaded ${example.label}.` };
  },
});

const settle = (taken, current) =>
  taken.error
    ? { text: current, entered: false, error: taken.error, status: `${taken.error}. The editor still holds your doc.` }
    : { text: taken.text ?? current, entered: taken.text !== undefined, status: taken.status };

/**
 * What the editor holds once `input` comes in by `way`: { text, entered, status, error }.
 * A refused input leaves `current`, the editor's text, as it was. Synchronous for a
 * synchronous way, so typing never waits.
 */
export function enter(way, input, current) {
  const taken = WAYS_IN[way](input);
  return taken instanceof Promise ? taken.then((t) => settle(t, current)) : settle(taken, current);
}

const DEBOUNCE_MS = 200;

/**
 * The editor's doc, held here and nowhere else: the only way to change it is `take(way, input,
 * now = true)`, which enters `input` by `way`, shows the result's status, and puts the text in
 * the editor only when it goes in (rendered at once when `now`, else after DEBOUNCE_MS of
 * quiet). Gives { text, settled, status, undo, take, say, base }: `say` shows a status of the page's own.
 * Each settled text after the first is kept as the draft the next opening restores.
 * A way other than typing that swaps the doc for a different one sets `undo` to the text it
 * replaced (one level); the next typed text, the Undo itself too, clears it.
 * `base` is the text the doc was opened with, by any way but typing (null for a restored draft),
 * for the Changes tab; typing back the text a replace threw out (the Undo) puts back its base too.
 */
export function useEditorDoc(initial) {
  const [text, setText] = useState(initial.text);
  const [settled, setSettled] = useState(initial.text);
  const [status, say] = useState(initial.status ?? '');
  const [undo, setUndo] = useState(null);
  const [base, setBase] = useState(initial.draft ? null : initial.text);
  const bases = useRef({ now: base, before: null });
  const latest = useRef(text);
  latest.current = text;
  const opened = useRef(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => {
    // The doc the page opened on is not a draft until it changes; an example picked later is.
    if (opened.current) saveDraft(pageStorage(), settled);
    opened.current = true;
  }, [settled]);
  const apply = (way, before, next, now) => {
    if (next.status !== undefined) say(next.status);
    if (!next.entered) return false;
    const offer = way === 'typed' ? null : replaced(before, next.text);
    if (offer) saveReplaced(pageStorage(), offer.undo);
    // Typing ends the offer; the same doc coming in again leaves the one already made.
    if (way === 'typed' || offer) setUndo(offer ? offer.undo : null);
    // A replace moves the base on and keeps the one it left for the Undo; the Undo puts it back.
    const nextBase = way !== 'typed' ? next.text : undo !== null && next.text === undo ? bases.current.before : bases.current.now;
    if (offer) bases.current.before = bases.current.now;
    bases.current.now = nextBase;
    setBase(nextBase);
    setText(next.text);
    if (now) setSettled(next.text);
    return true;
  };
  const take = (way, input, now = true) => {
    const before = latest.current;
    const next = enter(way, input, before);
    return next instanceof Promise ? next.then((n) => apply(way, before, n, now)) : apply(way, before, next, now);
  };
  return { text, settled, status, undo, take, say, base };
}

const EXAMPLE = '#example=';

/**
 * What the page opens on: the example named by `#example=<id>` in `hash` (as a docs-site
 * block page links to), else the doc in a share link, else the draft saved in `storage`,
 * else the first example; an unknown id opens the closest example instead (near.js), saying so.
 * { text, exampleId, status, broken, draft }: `broken` when the link could not be opened as it is, `draft` when the text is the saved draft (its status says when it last changed, from `now`).
 */
export async function opening(examples, hash, storage = pageStorage(), now = Date.now()) {
  const first = examples[0];
  const start = enter('example', first, '');
  if (hash.startsWith(EXAMPLE)) {
    let id;
    try {
      id = decodeURIComponent(hash.slice(EXAMPLE.length));
    } catch {
      id = hash.slice(EXAMPLE.length);
    }
    const named = examples.find((example) => example.id === id);
    const picked = named ? enter('example', named, start.text) : null;
    if (picked?.entered) return { text: picked.text, exampleId: named.id, status: picked.status };
    const why = picked ? picked.error : `There is no example called "${id.slice(0, 60)}"`;
    const near = named ? null : closestExample(examples, id);
    const guessed = near ? enter('example', near, start.text) : null;
    if (guessed?.entered) return { text: guessed.text, exampleId: near.id, status: `${why}; did you mean ${near.group}: ${near.label}?`, broken: true };
    return { text: start.text, exampleId: first.id, status: `${why}. Showing ${first.label} instead.`, broken: true };
  }
  const shared = await enter('link', hash, start.text);
  if (shared.entered) return { text: shared.text, exampleId: '', status: shared.status };
  if (shared.error) return { text: start.text, exampleId: first.id, status: `${shared.error}. Showing ${first.label} instead.`, broken: true };
  const draft = readDraft(storage);
  if (draft === null) return { text: start.text, exampleId: first.id };
  const at = readDraftAt(storage);
  return { text: draft, exampleId: '', status: at === null ? 'Restored your draft.' : `Restored your draft from ${draftAge(at, now)}.`, draft: true };
}
