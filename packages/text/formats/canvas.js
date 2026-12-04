// SPDX-License-Identifier: Apache-2.0
// An Obsidian JSON Canvas board. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromCanvas } from '../canvas-import.js';
import { stem } from '../format-kit.js';

export const format = {
  order: 240,
  id: 'canvas',
  name: 'Obsidian JSON Canvas',
  ends: ['canvas'],
  text: true,
  browser: true,
  read: (text, { name, limits } = {}) => fromCanvas(text, limits, { title: stem(name) }),
};
