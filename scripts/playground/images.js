// The playground's Images pane, its pure part: every image block in a doc, nested ones too (in
// figures and cards), in document order, each with the problems lint's image-alt, alt-filename and
// alt-long rules give it (lintOf, so lint's own words and the Settings' ignore, not copies).
import { eachBlock } from '../../packages/cli/block-walk.js';
import { inDoc, lintOf } from './lint.js';
import { blocksOf } from './parse.js';

/** The lint rules the pane flags an image with. */
export const IMAGE_RULES = ['image-alt', 'alt-filename', 'alt-long'];

const text = (v) => (typeof v === 'string' ? v : '');
const size = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
// A src the browser shows as it loads the render: a web address or a data: image. Any other (a local
// path) is shown as its path, so the pane fetches nothing the preview does not.
const loads = (src) => /^(?:https?:\/\/|data:image\/)/i.test(src.trim());
// The src as the list names it: a long one (a data: image) cut to its first 60 characters.
const nameOf = (src) => (src === '' ? '(no src)' : src.slice(0, 60) === src ? src : `${src.slice(0, 60)}…`);

/**
 * Each image block under `doc` (a blocks array or { blocks }): { path, src, alt, caption, width,
 * height, name, shown, problems: [{ rule, message }] }. path points into the doc as written, as the
 * Lint tab's do; caption is the figure's that holds it, else ''; name is the src as the list shows it;
 * shown is false for a src the pane only names. `options` are lint's, as the Lint tab gets them.
 */
export function imagesOf(doc, options = {}) {
  const problems = new Map();
  for (const p of lintOf(doc, Infinity, options).list) {
    if (!IMAGE_RULES.includes(p.rule)) continue;
    if (!problems.has(p.path)) problems.set(p.path, []);
    problems.get(p.path).push({ rule: p.rule, message: p.message });
  }
  const byPath = new Map();
  const out = [];
  eachBlock(blocksOf(doc), (b, at) => {
    byPath.set(at, b);
    if (b.type !== 'image') return;
    const holder = at.endsWith('/child') ? byPath.get(at.slice(0, -'/child'.length)) : undefined;
    const path = inDoc(doc, at);
    const src = text(b.src);
    out.push({ path, src, alt: text(b.alt), caption: holder?.type === 'figure' ? text(holder.caption) : '', width: size(b.width), height: size(b.height), name: nameOf(src), shown: loads(src), problems: problems.get(path) ?? [] });
  });
  return out;
}

/** The images a list shows: all of them, or with `flagged` only those with a problem. */
export const imagesShown = (images, flagged) => (flagged ? images.filter((image) => image.problems[0]) : images);
