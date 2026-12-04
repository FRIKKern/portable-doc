// The playground's Present mode, the parts with no page: the doc cut into slides by the slides writer's
// own cut (packages/cli/slide-cut.js, the same --heading-level default), each slide's expandable blocks
// titled Notes kept apart as speaker notes, where each move goes, and the #slide-n deep link.
import { slideCut } from '../../packages/cli/slide-cut.js';

const isNotes = (b) => b?.type === 'expandable' && typeof b.summary === 'string' && b.summary.trim().toLowerCase() === 'notes';

/**
 * The doc as slides, as `render --format slides` cuts it: a title slide for the blocks before the first
 * heading (titled by the doc's title), then one per section. Each is { title, blocks, notes }: `blocks`
 * what the audience sees, `notes` the blocks inside its Notes expandables, for the presenter only.
 */
export function slidesOf(doc, level) {
  const { before, sections } = slideCut(doc, level);
  const own = typeof doc?.title === 'string' ? doc.title.trim() : '';
  const slide = (cut, title = '') => ({ title, blocks: cut.filter((b) => !isNotes(b)), notes: cut.filter(isNotes).flatMap((b) => (Array.isArray(b.blocks) ? b.blocks : [])) });
  return [...(before.length ? [slide(before, own)] : []), ...sections.map((cut) => slide(cut))];
}

/** The slide a Present action ('next', 'previous', 'first', 'last') moves to from `at` of `count`, kept in range; null for any other action. */
export function moveOf(action, at, count) {
  const to = { next: at + 1, previous: at - 1, first: 0, last: count - 1 }[action];
  return to === undefined ? null : Math.min(Math.max(to, 0), Math.max(count - 1, 0));
}

const SLIDE = /(^#|&)slide-([1-9][0-9]{0,5})$/;

/** A page hash split into the rest and its slide number (1-based), `#slide-3` alone or after a link as `&slide-3`. */
export function splitSlide(hash) {
  const m = SLIDE.exec(hash);
  return m ? { hash: m[1] === '#' ? '' : hash.slice(0, m.index), slide: Number(m[2]) } : { hash, slide: null };
}

/** The hash that opens slide `n` (1-based) of the doc `rest` links to. */
export const slideHash = (rest, n) => (rest === '' || rest === '#' ? `#slide-${n}` : `${rest}&slide-${n}`);

/** "m:ss" for the presenter's timer. */
export function clockOf(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${`${s % 60}`.padStart(2, '0')}`;
}
