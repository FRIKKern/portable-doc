// SPDX-License-Identifier: Apache-2.0
// A Marp or Slidev slide deck: a .md file only when its front matter has marp: true, or Slidev's theme or a Slidev layout with --- slide breaks after it, so plain Markdown is never taken. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { deckKind, fromMarp } from '../marp-import.js';

export const format = {
  order: 155,
  id: 'marp',
  name: 'Marp or Slidev deck',
  // Its own ending first, which convert --from marp names its input by; a .md file only by its root.
  ends: ['marp', 'md'],
  root: (text, end) => end === 'marp' || deckKind(text) !== null,
  browser: true,
  read: (text, { limits } = {}) => fromMarp(text, limits),
  help: `A Marp or Slidev slide deck (a .md whose front matter has marp: true, or Slidev's theme or layout with --- slide
breaks; convert --from marp) imports as one section per slide: front matter title, author and date as the doc's,
a slide's first heading as its section's heading (Slide n when it has none), its note comments as an expandable
Notes; Marp directives and Slidev slide front matter are left out and background images read as images, each with
one notice. Nothing is fetched.`,
  sample: '---\nmarp: true\ntitle: Trip plan\n---\n\n# Trip plan\n\n---\n\n## Packing\n\n- water\n- map\n\n<!-- Ask who has a stove. -->\n\n---\n\n<!-- _class: lead -->\n\nLeave at *noon*.\n',
};
