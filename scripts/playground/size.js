// The last line of the playground's Check pane: how big the doc is, as `portable-doc stats`
// counts it (the same stats(), from the CLI's browser-safe part), and how much of the
// editor's cap its laid-out JSON takes, counted as the editor and share links count it.
import { stats } from '../../packages/cli/doc-stats.js';
import { prettyBytes } from './parse.js';
import { MAX_DOC_BYTES } from './share.js';

const counted = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/** `doc`'s size: { blocks, words, headings, links, minutes, bytes, line }, line as the pane shows it. */
export function sizeOf(doc) {
  const { blocks, words, headings, links, minutes } = stats(doc);
  const bytes = prettyBytes(doc);
  const read = minutes === 0 ? 'nothing to read' : `about ${minutes} min read`;
  const share = `${(bytes / 1000).toFixed(1)} kB of ${MAX_DOC_BYTES / 1_000_000} MB`;
  const line = [counted(blocks, 'block'), counted(words, 'word'), counted(headings, 'heading'), counted(links, 'link'), read, share].join(' · ');
  return { blocks, words, headings, links, minutes, bytes, line };
}
