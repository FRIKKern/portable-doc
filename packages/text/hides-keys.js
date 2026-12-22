// SPDX-License-Identifier: Apache-2.0
// The one place an import that hides secrets hands over its finished doc: a format file (formats/) gives its `read`
// through here, so whoever reads the format, the command line, MCP, the playground or a caller of the file, gets the
// same. An import whose words are kept as written doesn't use it: redact takes the keys out before such a doc goes out.

import { hideKeys } from './masked-doc.js';

/** `read` with what has the shape of a key or token (plain-keys.js) shown as (hidden) in all it gives. */
export const hidesKeys = (read) => (text, options) => hideKeys(read(text, options));
