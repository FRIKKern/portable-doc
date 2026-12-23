// SPDX-License-Identifier: Apache-2.0
// A format file (formats/) gives its `read` through here, so whoever reads the format, the command line, MCP, the
// playground or a caller of the file, gets the same finished doc.

import { hideKeys } from './masked-doc.js';

/** `read`, marked as an import that hides secrets. */
export const hides = (read) => Object.assign(read, { hides: true });

/** `read` with what has the shape of a key or token (plain-keys.js) shown as (hidden) in all it gives; marked by hides. */
export const hidesKeys = (read) => hides((text, options) => hideKeys(read(text, options)));
