// SPDX-License-Identifier: Apache-2.0
// `shown`, alone: nothing Node-only, so the playground bundles it with diff --html's sections.

/** Text from a doc, a file name or an argument, safe to print: control
 * characters (C0, DEL, C1), bidi marks (U+200E, U+200F, U+061C), overrides
 * and isolates (U+202A-U+202E, U+2066-U+2069) and line and paragraph
 * separators (U+2028-U+2029) shown as \\u escapes, so they never reach a
 * terminal to reorder or split a line; invisibles (U+00AD, U+200B,
 * U+2060-U+2064, U+FEFF) and lone surrogates too, so look-alike ids differ.
 * Joiners (U+200C, U+200D) stay, as emoji and scripts need them. */
export const shown = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
