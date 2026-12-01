// The last line of the playground's Check pane: how big the doc is, as `portable-doc stats`
// counts it (the same stats(), from the CLI's browser-safe part).
import { stats } from '../../packages/cli/doc-stats.js';

const counted = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/** `doc`'s size: { words, headings, links, minutes, line }, line as the pane shows it. */
export function sizeOf(doc) {
  const { words, headings, links, minutes } = stats(doc);
  const read = minutes === 0 ? 'nothing to read' : `about ${minutes} min read`;
  return { words, headings, links, minutes, line: [counted(words, 'word'), counted(headings, 'heading'), counted(links, 'link'), read].join(' · ') };
}
