import { validate } from '@portable-doc/validate';
import { toChatMessages, toConfluence, toEmailHtml, toLatex, toMarkdown, toPlainText } from '@portable-doc/text';
import { eachBlock } from '../cli/block-walk.js';
import { toDocx } from '../cli/docx.js';
import { standalonePage, stylesheet } from '../cli/shared.js';
import { pageLang } from '../cli/page-lang.js';

export const FORMATS = ['html', 'markdown', 'text', 'slack', 'discord', 'email', 'latex', 'confluence', 'docx'];
export const MODES = ['readable', 'round-trip'];
// Plain text's wrap width, the range toPlainText accepts.
export const MIN_WIDTH = 20;
export const MAX_WIDTH = 1000;

// @portable-doc/react is TSX built into packages/react/dist. It loads on the first local
// html render, so a checkout that has not built it still runs every other tool. The field
// and embed emitters are opt-in there; the reader renders those blocks, so they load too.
let react;
async function loadReact() {
  react ??= Promise.all([
    import('@portable-doc/react'),
    import('@portable-doc/react/field-blocks'),
    import('@portable-doc/react/embed'),
  ]).then(([core, { fieldBlocks }, { embedBlocks }]) => ({
    render: core.renderPortableDocument,
    blocks: { ...fieldBlocks, ...embedBlocks() },
  })).catch((e) => {
    react = undefined;
    throw e;
  });
  return react;
}

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

const named = (s) => (typeof s === 'string' && s.trim()) || '';
const titleOf = (doc) => (!Array.isArray(doc) && (named(doc.title) || (doc.meta !== null && typeof doc.meta === 'object' && named(doc.meta.title)))) || 'PortableDoc';

const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();

/** An email's subject, as examples/email picks it: the doc's title, else its first heading's text, else PortableDoc. */
export function subjectOf(doc) {
  if (!Array.isArray(doc) && typeof doc.title === 'string' && oneLine(doc.title)) return oneLine(doc.title);
  const first = blocksOf(doc).find((b) => /^(heading|h[1-6])$/.test(b?.type));
  return (first && oneLine(toPlainText([first]))) || 'PortableDoc';
}

// One whole page around a render's html, as portable-doc render --standalone writes it:
// the html inside the paper surface, the built stylesheet inline, the doc's title, and lang and dir from its meta.
export function pageOf(doc, html) {
  const css = stylesheet();
  if (css === null) return { ok: false, value: { error: 'a standalone page needs the built @portable-doc/react stylesheet; run npm run react:build' } };
  return { ok: true, value: { html: standalonePage({ title: titleOf(doc), css, body: `<div class="bp-paper-surface">${html}</div>\n`, ...pageLang(doc) }) } };
}

// One JSON Pointer step read back: ~1 is /, ~0 is ~.
const unescape = (key) => key.replace(/~1/g, '/').replace(/~0/g, '~');

/** `doc` with every block of a type in `types` left out, at any depth where the schema puts blocks, as toMarkdown's omitTypes does; `doc` itself when `types` is empty. */
export function withoutTypes(doc, types) {
  if (!Array.isArray(types) || types.length === 0) return doc;
  const omit = new Set(types);
  const copy = structuredClone(Array.isArray(doc) ? { blocks: doc } : doc);
  const paths = [];
  eachBlock(copy.blocks, (b, path) => omit.has(b.type) && paths.push(path));
  // Last first, so an earlier sibling's index and a parent's path still hold when it is cut.
  paths.reverse();
  if (!cutAtOnce(copy, paths)) cutOneByOne(copy, paths);
  return Array.isArray(doc) ? copy.blocks : copy;
}

/** One path's keys read back: its parent's keys and its own last key. */
function stepsOf(path) {
  const keys = path.slice(1).split('/').map(unescape);
  const last = keys.pop();
  return { keys, last };
}

// Each path cut in turn, the last first: an array loses its item, an object its key.
function cutOneByOne(copy, paths) {
  for (const path of paths) {
    const { keys, last } = stepsOf(path);
    const parent = keys.reduce((n, k) => (n === null || typeof n !== 'object' ? undefined : n[k]), copy);
    if (Array.isArray(parent)) parent.splice(Number(last), 1);
    else if (parent !== null && typeof parent === 'object') delete parent[last];
  }
}

/**
 * The same cuts as cutOneByOne, each array's items left out in one pass instead of one splice each (a splice moves
 * every later item, so a long array losing many blocks was cut in square time). It holds when the parents read
 * through form a tree, as any JSON doc does: a later path's parent is then the one it was before any cut, and each
 * array's cuts come with their indices falling. When they do not (a value shared or looped in a doc built in code,
 * an array with holes), nothing is cut and false says so, for cutOneByOne.
 */
function cutAtOnce(copy, paths) {
  const from = new Map([[copy, null]]);
  // Whether `child` is reached only through `parent` at `key`, so the parents read form a tree.
  const once = (child, parent, key) => {
    if (child === null || typeof child !== 'object') return true;
    const seen = from.get(child);
    if (seen !== undefined) return seen !== null && seen.parent === parent && seen.key === key;
    from.set(child, { parent, key });
    return true;
  };
  const arrays = new Map();
  const objects = [];
  for (const path of paths) {
    const { keys, last } = stepsOf(path);
    let parent = copy;
    for (const k of keys) {
      if (parent === null || typeof parent !== 'object') {
        parent = undefined;
        break;
      }
      const next = parent[k];
      if (!once(next, parent, k)) return false;
      parent = next;
    }
    if (Array.isArray(parent)) {
      const at = Number(last);
      const cuts = arrays.get(parent);
      if (!(Number.isInteger(at) && at >= 0 && at < parent.length && String(at) === last)) return false;
      if (cuts && cuts[cuts.length - 1] <= at) return false;
      if (cuts) cuts.push(at);
      else arrays.set(parent, [at]);
    } else if (parent !== null && typeof parent === 'object') {
      if (!once(parent[last], parent, last)) return false;
      objects.push({ parent, last });
    }
  }
  for (const array of arrays.keys()) for (let i = 0; i < array.length; i++) if (!(i in array)) return false;
  for (const { parent, last } of objects) delete parent[last];
  for (const [array, cuts] of arrays) {
    let kept = 0;
    let next = cuts.length - 1;
    for (let i = 0; i < array.length; i++) {
      if (next >= 0 && cuts[next] === i) next--;
      else array[kept++] = array[i];
    }
    array.length = kept;
  }
  return true;
}

export async function renderLocal(doc, format, mode = 'readable', standalone = false, width = undefined, options = {}) {
  const checked = validate(doc);
  if (!checked.ok) {
    const n = checked.errors.length + (checked.more ?? 0);
    const more = checked.more ? { more: checked.more } : {};
    return { ok: false, value: { error: `the doc does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: checked.errors, ...more } };
  }
  if (format === 'markdown' && mode === 'round-trip') {
    const { markdown, lost } = toMarkdown(doc, { mode: 'round-trip' });
    return { ok: true, value: { markdown, lost } };
  }
  // options: render's links and headingOffset, already checked for this format (render-options.js).
  if (format === 'markdown') return { ok: true, value: { markdown: toMarkdown(doc, options) } };
  if (format === 'slack' || format === 'discord') return { ok: true, value: { messages: toChatMessages(doc, { flavor: format }) } };
  // An email ready to send: the body styled inline for mail apps, the text part wrapped at 72 with its links as notes.
  if (format === 'email') return { ok: true, value: { html: toEmailHtml(doc), text: toPlainText(doc, { width: 72, links: 'notes' }), subject: subjectOf(doc) } };
  // LaTeX and Confluence storage format, as portable-doc render --format latex and confluence print them; body: true gives the article's body alone.
  if (format === 'latex') return { ok: true, value: { latex: toLatex(withoutTypes(doc, options.omitTypes), { body: options.body === true }) } };
  if (format === 'confluence') return { ok: true, value: { confluence: toConfluence(withoutTypes(doc, options.omitTypes)) } };
  // The Word file portable-doc render --format docx writes, as base64; no file is read and nothing is fetched,
  // so a local image is its alt text, named in notices, and a web image its alt text linked to its address.
  if (format === 'docx') {
    const { data, notes } = toDocx(withoutTypes(doc, options.omitTypes), { files: false });
    return { ok: true, value: { docx: data.toString('base64'), bytes: data.length, ...(notes.length ? { notices: notes } : {}) } };
  }
  if (format === 'text') return { ok: true, value: { text: toPlainText(doc, width === undefined ? options : { ...options, width }) } };
  let renderer;
  try {
    renderer = await loadReact();
  } catch (e) {
    return { ok: false, value: { error: `local html needs the built @portable-doc/react (run npm run react:build), or set BARKPARK_URL: ${e.code ?? e.message}` } };
  }
  // A standalone page is read offline, so its headings carry their anchors for the doc's #links.
  const html = renderer.render(blocksOf(doc), { blocks: renderer.blocks, ...(standalone ? { headingIds: true } : {}) });
  return standalone ? pageOf(doc, html) : { ok: true, value: { html } };
}
