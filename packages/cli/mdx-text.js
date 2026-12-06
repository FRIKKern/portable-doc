// SPDX-License-Identifier: Apache-2.0
// Doc text in MDX (publish --to starlight): the one escape module for that format. In MDX a { opens a JavaScript
// expression that runs when the site is built and a < opens JSX, so every one of them in a doc's words is written
// escaped (mdxText); code is written as a <code> element holding a JavaScript string (mdxCode), and a component's
// attribute as a quoted value or a string expression (mdxAttr).

/** The characters MDX reads as code in text: { } (an expression) and < > (JSX). */
export const MDX_CODE = /[{}<>]/g;

/**
 * `s` as MDX words that show as written: each { } < > backslash-escaped, and each backslash too, so a \ before
 * one never escapes the backslash this adds (\{ would be a literal backslash and an open expression).
 */
export const mdxText = (s) => String(s).replace(/[\\{}<>]/g, '\\$&');

// What could end a string, an expression, a table cell or a code span around it, or a line: written as a \u escape.
const UNSAFE_IN_CODE = /[|<>{}`\u2028\u2029]/g;
const hex4 = (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`;

/**
 * `s` as code in MDX: an inline <code> element holding it as a JavaScript string, with | < > { } ` and line breaks
 * escaped. Not a code span (`…`): two side by side pair up again, and a \| in a table cell splits it.
 */
export const mdxCode = (s) => `<code>{${JSON.stringify(String(s)).replace(UNSAFE_IN_CODE, hex4)}}</code>`;

/** `s` as a JSX attribute's value: in double quotes, or as a JavaScript string expression when it holds what they cannot. */
export const mdxAttr = (s) => (/^[^"{}<>&\\\n\r\u2028\u2029]*$/.test(s) ? `"${s}"` : `{${JSON.stringify(String(s))}}`);
