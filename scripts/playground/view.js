// Everything the playground page shows for one text: render, outputs, checks, outline and size.
// Apart from main.jsx so a test can bundle and call it without a page.
import { validate } from '@portable-doc/validate';
import { renderPortableDocument } from '../../packages/react/src/index.ts';
import { fieldBlocks } from '../../packages/react/src/field-blocks.ts';
import { embedBlocks } from '../../packages/react/src/embed.ts';
import { explainWith, readCodes } from '../../packages/mcp/explain-words.js';
import { stats } from '../../packages/cli/doc-stats.js';
import codesMarkdown from '../../packages/validate/CODES.md';
import { blocksOf, parseJson } from './parse.js';
import { outputsOf } from './outputs.js';
import { headingsOf } from './outline.js';

const explain = explainWith(readCodes(codesMarkdown));
const renderOptions = { blocks: { ...fieldBlocks, ...embedBlocks() } };
// Engine messages for a blown stack differ by browser and mean nothing to a reader.
const plainWords = (error) => (error instanceof RangeError && /call stack|recursion/i.test(error.message) ? 'the doc nests too deep to draw' : error.message);

const counted = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
/** The Check pane's size line, from the counts `portable-doc stats` prints. */
export const statsLine = (s) => `${counted(s.words, 'word')} · ${counted(s.headings, 'heading')} · ${counted(s.links, 'link')} · about ${s.minutes} min read`;

/** The view of `text`. `previous` supplies the last good render, and the last good size when the text does not parse. */
export function viewOf(text, previous) {
  const parsed = parseJson(text);
  if (!parsed.ok) return { ...previous, parseError: parsed.error, stale: true };
  const blocks = blocksOf(parsed.value);
  const result = validate(parsed.value);
  const checks = result.ok ? [] : explain(result.errors, parsed.value);
  // Past MAX_ERRORS validate only counts the rest; the page counts them too.
  const more = result.ok ? 0 : (result.more ?? 0);
  const outline = headingsOf(parsed.value);
  const { words, headings, links, minutes } = stats(parsed.value);
  const size = { words, headings, links, minutes };
  try {
    return { html: renderPortableDocument(blocks, renderOptions), ...outputsOf(parsed.value), doc: parsed.value, blocks: blocks.length, checks, more, outline, stats: size, parseError: null, renderError: null, stale: false };
  } catch (error) {
    return { ...previous, checks, more, outline, stats: size, parseError: null, renderError: plainWords(error), stale: true };
  }
}
