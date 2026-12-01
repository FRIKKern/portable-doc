// Where a reason code is explained: its anchored section on the docs site's codes.html.
// codes.html writes each section's id with codeAnchor and the playground's Check pane links
// with codeHref, so the two cannot drift. Only codes in CODES have a section; others get null.
import { CODES } from '@portable-doc/validate';

export const codeAnchor = (code) => (CODES.includes(code) ? code : null);
export const codeHref = (code) => (codeAnchor(code) === null ? null : `codes.html#${encodeURIComponent(codeAnchor(code))}`);
