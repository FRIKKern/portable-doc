// The playground's Images tab: every image block of the doc in document order (those in cards and
// figures too), with its alt text, caption and declared width and height, flagged with the problems
// lint's image-alt, alt-filename and alt-long give (lintOf, so lint's own core), and a preview only
// where the browser already loads one: a data: image or a web address; a local path is shown as text.
import { eachBlock } from '../../packages/cli/block-walk.js';
import { blocksOf } from './parse.js';
import { lintOf } from './lint.js';

/** The lint rules an image is flagged with. */
export const IMAGE_RULES = ['image-alt', 'alt-filename', 'alt-long'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v : '');
const size = (v) => (typeof v === 'number' || typeof v === 'string' ? String(v) : '');

/** Whether the tab shows `src` as a picture: a data: image, or an http(s) address the render loads too. */
export const previewable = (src) => /^data:image\//i.test(src) || /^https?:\/\//i.test(src);

/**
 * The images of `doc` (a blocks array or { blocks }): [{ path, src, alt, caption, width, height, problems }],
 * path the JSON pointer of the image block as written (/blocks/2, or /2 for a bare array), caption the
 * image's own or else its figure's, problems lint's { rule, message } for that block from IMAGE_RULES,
 * minus the rules in `options.skip`. A doc that cannot be read lists nothing.
 */
export function imagesOf(doc, options = {}) {
  const blocks = blocksOf(doc);
  if (!Array.isArray(blocks)) return [];
  const flagged = new Map();
  for (const p of lintOf(doc, Infinity, options).list) {
    if (!IMAGE_RULES.includes(p.rule)) continue;
    if (!flagged.has(p.path)) flagged.set(p.path, []);
    flagged.get(p.path).push({ rule: p.rule, message: p.message });
  }
  const root = Array.isArray(doc) ? '' : '/blocks';
  const held = new Map();
  const out = [];
  eachBlock(blocks, (b, at) => {
    if (b.type === 'figure' && isMap(b.child)) held.set(b.child, b.caption);
    if (b.type !== 'image') return;
    const path = root + at.slice('/blocks'.length);
    out.push({ path, src: text(b.src), alt: text(b.alt), caption: text(b.caption) || text(held.get(b)), width: size(b.width), height: size(b.height), problems: flagged.get(path) ?? [] });
  });
  return out;
}

/** The images the Flagged only filter keeps: those with a problem. */
export const flaggedOf = (images) => images.filter((image) => image.problems.length !== 0);
