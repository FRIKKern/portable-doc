// SPDX-License-Identifier: Apache-2.0
// What the format files in formats/ and the writer files in writers/ share. Not exported from the
// package: a format or writer file is its only reader.

/** A file name without its folder and last ending: a page's or a board's title ('' for no name). */
export const stem = (name) => (typeof name === 'string' ? name : '').replace(/^.*[/\\]/, '').replace(/(.)\.[^.]*$/, '$1');

/** A value as render prints a JSON format: two-space indented, a line end after it. */
export const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
