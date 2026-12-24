// SPDX-License-Identifier: Apache-2.0
// A format file (formats/) gives its `read` through here, so whoever reads the format, the command line, MCP, the
// playground or a caller of the file, gets the same finished doc.

import { hideKnownKeys, maskDoc } from './masked-doc.js';

/** `read`, marked as an import that hides secrets. */
export const hides = (read) => Object.assign(read, { hides: true });

/**
 * `read` with what is secret in any text (secret-text.js), or has the shape of a key or token (plain-keys.js), shown as
 * (hidden) in all it gives; marked by hides.
 */
export const hidesKeys = (read) => hides((text, options) => maskDoc(read(text, options), undefined, { hosts: true }));

/**
 * `read` of an import that has rules of its own (its file says which), with the keys of hideKnownKeys shown as (hidden) in
 * all it gives; marked by hides, and by `ownRules` for import's table.
 */
export const hidesByOwnRules = (read) => Object.assign(hides((text, options) => hideKnownKeys(read(text, options))), { ownRules: true });
