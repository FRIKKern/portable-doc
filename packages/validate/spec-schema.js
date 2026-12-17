// SPDX-License-Identifier: Apache-2.0
// The block schema validate checks against, as one object, from the synced spec/ folder.
// Barkpark's split (its decision 0014) gives spec/core.schema.json, the core types, and one
// spec/packs/<name>.schema.json per public pack. Where core.schema.json is there, the schema is core
// with every pack's definitions, allOf rows and type names folded in (spec-merge.js). Where it is not
// (a spec from before the split), the schema is spec/blocks.schema.json as it is. Bundled code has no spec/
// two folders up (a browser has no folder at all): there the default export is the
// spec/blocks.schema.json the bundler inlined, unless the bundle takes the merged schema in place of
// #block-schema, as the playground's (scripts/playground/build.mjs) and React's
// (packages/react/tsup.config.ts) do.
import legacy from '../../spec/blocks.schema.json' with { type: 'json' };
import { mergeBlockSchema, readBlockSchema as readSpec } from './spec-merge.js';

const fs = globalThis.process?.getBuiltinModule?.('node:fs');
/** The spec folder beside this file in a checkout, or undefined where there is none (a bundle, a browser). */
function specHere() {
  try {
    const spec = new URL('../../spec/', import.meta.url);
    return spec.protocol === 'file:' && fs?.existsSync(new URL('blocks.schema.json', spec)) ? spec : undefined;
  } catch {
    return undefined;
  }
}
const SPEC = specHere();

export { mergeBlockSchema };

/**
 * The block schema of the spec folder `spec` (a file URL ending in /, or a path), by default the one
 * beside this file: core and its packs merged where spec/core.schema.json is there, else
 * spec/blocks.schema.json. Reads the folder each call.
 */
export function readBlockSchema(spec = SPEC) {
  if (spec === undefined) throw new Error('readBlockSchema: no spec folder given, and none is beside packages/validate');
  return readSpec(spec);
}

export default SPEC ? readBlockSchema(SPEC) : legacy;
