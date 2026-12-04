// SPDX-License-Identifier: Apache-2.0
// What the format files in formats/ share. Not exported from the package: a format file is its only reader.

/** A file name without its folder and last ending: a page's or a board's title ('' for no name). */
export const stem = (name) => (typeof name === 'string' ? name : '').replace(/^.*[/\\]/, '').replace(/(.)\.[^.]*$/, '$1');
