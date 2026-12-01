// Where a reason code's entry sits on the docs site: codes.html writes each code's section under
// codeAnchor(code), and the playground's Check pane links each error code to codeHref(code).
// One helper for both, so the link and the anchor cannot drift. A code outside CODES has no entry: null.
import { CODES } from '@portable-doc/validate';

const KNOWN = new Set(CODES);
export const codeAnchor = (code) => encodeURIComponent(code);
export const codeHref = (code) => (KNOWN.has(code) ? `codes.html#${codeAnchor(code)}` : null);
