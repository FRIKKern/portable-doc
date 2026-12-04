// SPDX-License-Identifier: Apache-2.0
// A Marp or Slidev slide deck: a .md file only when its front matter says it is one (marp: true, or Slidev's theme or layout with --- slide breaks), so plain Markdown is never taken. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMarp, isDeck } from '../marp-import.js';

export const format = {
  order: 155,
  id: 'marp',
  name: 'Marp or Slidev deck',
  // Its own ending first, which convert --from marp names its input by; a .md file only by its front matter.
  ends: ['marp', 'md'],
  root: (text, end) => end === 'marp' || isDeck(text),
  browser: true,
  read: (text, { limits } = {}) => fromMarp(text, limits),
  help: `A Marp or Slidev slide deck (a .md whose front matter has marp: true, or Slidev's theme or layout, with ---
slide breaks; convert --from marp) imports as one section per slide: its opening heading, else Slide n; the front
matter's title, author and date as the doc's; comments as an expandable titled Notes. Marp directives, Slidev slide
front matter and the deck's styling keys are left out with one notice each; bg background images are kept as images,
noticed.`,
  sample: '---\nmarp: true\ntitle: Trail day\n---\n\n# Trail day\n\n---\n\n## Pack\n\n- Water\n- A map\n\n<!-- Ask who has a map. -->\n',
};
