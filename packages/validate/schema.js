// SPDX-License-Identifier: Apache-2.0
// The block schema validate checks against: the synced spec/, outside this package, merged by
// spec-schema.js (core and its packs, or spec/blocks.schema.json before the split). npm pack writes
// that schema into the package as blocks.schema.json and points the line below at the copy
// (scripts/pack-validate-schema.mjs, prepack), then points it back (postpack), so the packed
// package holds its own schema.
export { default } from './spec-schema.js';
