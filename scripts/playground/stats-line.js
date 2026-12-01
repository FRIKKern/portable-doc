// The Check pane's last line: how big the doc is, counted by the same stats() as
// `portable-doc stats`, so the page and the command never disagree.
import { stats } from '../../packages/cli/stats-count.js';

const counted = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** One line for a parsed doc, such as '412 words · 6 headings · 9 links · about 2 min read'. */
export function statsLine(doc) {
  const s = stats(doc);
  return `${counted(s.words, 'word')} · ${counted(s.headings, 'heading')} · ${counted(s.links, 'link')} · about ${s.minutes} min read`;
}
