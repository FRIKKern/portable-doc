// SPDX-License-Identifier: Apache-2.0
// The block schema validate checks against: spec/blocks.schema.json, outside this package. npm pack
// copies it in and points the line below at the copy (scripts/pack-validate-schema.mjs, prepack),
// then points it back (postpack), so the packed package holds its own schema.
export { default } from '../../spec/blocks.schema.json' with { type: 'json' };
