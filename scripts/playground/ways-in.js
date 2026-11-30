// Every way text enters the playground editor, as one list, and the editor's doc itself: it is
// created here, in useEditorDoc, and changes only through `enter`, so each way is held to the
// cap. playground.test.mjs drives each door of the real page with one byte over the cap and
// one byte under.
import { useEffect, useState } from 'react';
import { tidyJson } from './parse.js';
import { docFromMarkdown } from './outputs.js';
import { decodeShare, MAX_DOC_BYTES, overCap } from './share.js';

const MB = MAX_DOC_BYTES / 1_000_000;
const pretty = (value) => JSON.stringify(value, null, 2);

/**
 * Each way in takes its input and gives { text, status } for the editor, { error } when
 * it refuses the input, or {} when there is nothing to take (a page with no share link).
 */
export const WAYS_IN = Object.freeze({
  /** JSON typed or pasted into the editor, or the editor's own JSON formatted. Going in clears any message. */
  typed: (text) => (overCap(text) ? { error: `The doc is too big for the editor (over ${MB} MB)` } : { text, status: '' }),
  /** Markdown pasted in the Markdown box: its doc's JSON, and in the status how many notices the import gave and the first one's code. */
  markdown: (markdown) => {
    const made = docFromMarkdown(markdown);
    if (made.error) return { error: made.error };
    const said = `Made a doc of ${made.blocks} ${made.blocks === 1 ? 'block' : 'blocks'} from the Markdown.`;
    const [first] = made.notices;
    if (!first) return { text: made.text, status: said };
    const count = made.notices.length;
    return { text: made.text, status: `${said} ${count} ${count === 1 ? 'notice' : 'notices'}, the first ${first.code}${first.line ? ` at line ${first.line}` : ''}.` };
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
 * quiet). Gives { text, settled, status, take, say }: `say` shows a status of the page's own.
 */
export function useEditorDoc(initial) {
  const [text, setText] = useState(initial.text);
  const [settled, setSettled] = useState(initial.text);
  const [status, say] = useState(initial.status ?? '');
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const apply = (next, now) => {
    if (next.status !== undefined) say(next.status);
    if (!next.entered) return false;
    setText(next.text);
    if (now) setSettled(next.text);
    return true;
  };
  const take = (way, input, now = true) => {
    const next = enter(way, input, text);
    return next instanceof Promise ? next.then((n) => apply(n, now)) : apply(next, now);
  };
  return { text, settled, status, take, say };
}

const EXAMPLE = '#example=';

/**
 * What the page opens on: the example named by `#example=<id>` in `hash` (as a docs-site
 * block page links to), else the doc in a share link, else the first example.
 * { text, exampleId, status, broken }: `broken` when the link could not be opened.
 */
export async function opening(examples, hash) {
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
    return { text: start.text, exampleId: first.id, status: `${why}. Showing ${first.label} instead.`, broken: true };
  }
  const shared = await enter('link', hash, start.text);
  if (shared.entered) return { text: shared.text, exampleId: '', status: shared.status };
  if (shared.error) return { text: start.text, exampleId: first.id, status: `${shared.error}. Showing ${first.label} instead.`, broken: true };
  return { text: start.text, exampleId: first.id };
}
