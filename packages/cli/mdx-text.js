// SPDX-License-Identifier: Apache-2.0
// Doc text in MDX (publish --to starlight): the one escape for that format. In MDX a { opens a JavaScript
// expression that runs when the site is built and a < opens JSX, so every one of them in a doc's words is
// written escaped; only code (fences and code spans, where MDX reads no expression) keeps them as they are.

/** The characters MDX reads as code in text: { } (an expression) and < > (JSX). */
export const MDX_CODE = /[{}<>]/g;

/** `s` as MDX words that show as written: each { } < > backslash-escaped. */
export const mdxText = (s) => String(s).replace(MDX_CODE, '\\$&');

/** `s` as a JSX attribute's value: in double quotes, or as a JavaScript string expression when it holds what they cannot. */
export const mdxAttr = (s) => (/^[^"{}<>&\\\n\r  ]*$/.test(s) ? `"${s}"` : `{${JSON.stringify(String(s))}}`);
