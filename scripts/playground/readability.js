// The playground's Readability tab: how hard the doc's prose reads, and each top-level section's,
// as `portable-doc stats --readability --sections` scores them (the same readability() and
// sectionStats(), from the CLI's browser-safe part). Flesch for English (meta.lang absent or en),
// else LIX. A click on a section selects the block holding its longest sentence.
import { readability } from '../../packages/cli/readability.js';
import { sectionStats } from '../../packages/cli/section-stats.js';
import { blocksOf, prettyBytes } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/** What each scale means, as the tab says it under the doc's score. */
export const SCALES = {
  Flesch: 'Flesch reading ease, for English (meta.lang absent or en): higher reads easier',
  LIX: 'LIX, for any other meta.lang (Norwegian, Swedish, Danish): lower reads easier',
};

/**
 * The scores of `doc` (a blocks array or { blocks }): { doc, sections }, doc the whole doc's readability
 * and sections the rows of `stats --readability --sections --json`, each with `jump`: the JSON pointer
 * of the block holding its longest sentence (its first block when it has no sentence), into the doc as
 * written (/blocks/3, or /3 for a bare array). A doc whose blocks pass the editor's cap is not scored: { tooBig: true }.
 * One that cannot be read scores nothing: { error }.
 */
export function readabilityOf(doc, cap = MAX_DOC_BYTES) {
  const blocks = blocksOf(doc);
  if (overCap(prettyBytes(blocks, cap), cap)) return { tooBig: true };
  const lang = Array.isArray(doc) ? undefined : doc?.meta?.lang;
  const root = Array.isArray(doc) ? '' : '/blocks';
  const asWritten = (path) => root + path.slice('/blocks'.length);
  try {
    const sections = sectionStats(blocks, (part, at) => ({ readability: readability(part, lang, at) }));
    return {
      doc: readability(blocks, lang),
      sections: sections.map((s) => ({ ...s, jump: asWritten(s.readability.longestPath ?? s.path) })),
    };
  } catch (error) {
    return { error: error.message };
  }
}

const counted = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/** A readability (the doc's or a section's) in words, as the tab shows it on one line. */
export function scoreLine(r) {
  if (r.sentences === 0) return `no sentences, no ${r.measure} score`;
  return `${counted(r.sentences, 'sentence')}, ${r.averageWords} words a sentence, longest ${r.longestWords}, ${r.measure} ${r.score}`;
}
