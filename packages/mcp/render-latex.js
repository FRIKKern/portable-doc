// render's format latex: the doc as toLatex writes it, as portable-doc render --format latex prints it,
// or with body: true its body alone, for a team's own preamble. omit_types leaves blocks of those
// types out at any depth, walking the child lists the React renderer's omitTypes walks.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { toLatex } from '@portable-doc/text';

const EACH = Symbol('each');
const LISTS = ['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'ordered-list', 'numbered_list'];
// Where each block type keeps its child blocks, as packages/react/src/blocks/depth.ts lists them.
const SLOTS = new Map([
  ['section', [['blocks', EACH]]],
  ['columns', [['columns', EACH, EACH]]],
  ['terminal', [['blocks', EACH], ['children', EACH]]],
  ['expandable', [['blocks', EACH], ['children', EACH]]],
  ['tabs', [['tabs', EACH, 'blocks', EACH]]],
  ['steps', [['steps', EACH, 'blocks', EACH], ['steps', EACH, 'children', EACH]]],
  ['figure', [['child']]],
  ['card', [['slots', 'action', EACH], ['slots', 'body', EACH], ['slots', 'media', EACH], ['slots', 'title', EACH]]],
  ['callout', [['slots', 'body', EACH]]],
  ['note', [['slots', 'body', EACH], ['slots', 'label', EACH], ['slots', 'lead', EACH]]],
  ['stage', [['slots', 'detail', EACH], ['slots', 'kind', EACH], ['slots', 'title', EACH]]],
  ...LISTS.map((t) => [t, [['items', EACH, 'children', EACH]]]),
]);
// The doc is validated first, so this only guards the walk; the validator caps depth well below it.
const MAX_WALK = 1000;

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function update(value, path, fn) {
  if (path.length === 0) return fn(value);
  const [head, ...rest] = path;
  if (head === EACH) return Array.isArray(value) ? value.map((v) => update(v, rest, fn)) : value;
  return isMap(value) && Object.hasOwn(value, head) ? { ...value, [head]: update(value[head], rest, fn) } : value;
}

/** Copies of `blocks` without any block whose type is in `drop` (a Set), at any depth. */
export function omitBlocks(blocks, drop) {
  const keep = (b) => !(isMap(b) && drop.has(b.type));
  const walk = (block, depth) => {
    if (!isMap(block) || depth >= MAX_WALK) return block;
    return (SLOTS.get(block.type) ?? []).reduce((acc, path) => {
      const last = path.length - 1;
      if (path[last] !== EACH) return update(acc, path, (c) => walk(c, depth + 1));
      return update(acc, path.slice(0, last), (list) => (Array.isArray(list) ? list.filter(keep).map((c) => walk(c, depth + 1)) : list));
    }, block);
  };
  return blocks.filter(keep).map((b) => walk(b, 0));
}

/** render's body argument: {} when absent, { body } for format latex, else InvalidParams naming it. */
export function latexBody(args, format) {
  if (!Object.hasOwn(args, 'body')) return {};
  if (format !== 'latex') throw new McpError(ErrorCode.InvalidParams, `body applies only to format latex, not ${format}`);
  if (typeof args.body !== 'boolean') throw new McpError(ErrorCode.InvalidParams, 'body must be true or false');
  return { body: args.body };
}

/** The doc (already validated and cut to its section) as LaTeX: { latex }. options: { body?, omitTypes? }. */
export function latexOf(doc, { body = false, omitTypes = [] } = {}) {
  let kept = doc;
  if (omitTypes.length) {
    const drop = new Set(omitTypes);
    kept = Array.isArray(doc) ? omitBlocks(doc, drop) : { ...doc, blocks: omitBlocks(doc.blocks, drop) };
  }
  return { latex: toLatex(kept, { body }) };
}
