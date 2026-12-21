// The block types Barkpark's decision 0014 moved out of the public format, into app packs it keeps to itself.
// Before the split syncs here, the spec has every one of them; after it, it has none
// (scripts/app-pack-types.test.mjs holds both). Code here still reads and writes them, for docs saved before.
// A test that finds a table entry, a handler or a writer row for a type the spec does not have takes one of
// these as moved, not as stale. Any other name still fails. Whether the code for them stays or goes is a
// decision of its own, not one these tests make.
export const APP_PACK_TYPES = new Set([
  'arrayOf',
  'chat-approval',
  'chat-plan',
  'chat-question',
  'chat-thinking',
  'chat-todo',
  'chat-tool-diff',
  'codelist',
  'composite',
  'criteria-progress',
  'embed',
  'field-boolean',
  'field-color',
  'field-datetime',
  'field-image',
  'field-number',
  'field-reference',
  'field-select',
  'field-slug',
  'field-string',
  'field-text',
  'form',
  'localizedText',
  'master-ref',
  'paper-links',
  'pre-gate-badge',
  'questionnaire',
  'roadmap',
  'route',
  'sheet',
  'status-legend',
  'task-board',
  'task-detail',
  'task-list',
  'tasks',
]);

/**
 * Is `type` a block type the spec does not have only because Barkpark moved it to an app pack?
 * `spec` is a block schema, or the list of block types it has.
 */
export function movedOut(type, spec) {
  const has = Array.isArray(spec) || spec instanceof Set ? new Set(spec).has(type) : Object.hasOwn(spec.definitions?.blocks ?? {}, type);
  return APP_PACK_TYPES.has(type) && !has;
}
