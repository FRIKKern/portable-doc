// SPDX-License-Identifier: Apache-2.0
// A Fountain screenplay. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromFountain } from '../fountain-import.js';

export const format = {
  order: 253,
  id: 'fountain',
  name: 'Fountain screenplay',
  ends: ['fountain', 'spmd'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromFountain(text, limits),
  help: `A Fountain screenplay (.fountain or .spmd; convert --from fountain) imports as a structured script: the title
page's Title as the doc's title and Credit, Author and Draft date as its meta, # sections as headings, = synopses as
note callouts, scene headings (INT., EXT., EST., INT./EXT., I/E or a forced .) as headings one level below the
deepest section, each character cue (V.O. and CONT'D kept) and its dialogue as a quote led by the name with
parentheticals in italics, transitions and action as paragraphs, *italic*, **bold** and _underline_ marks and ===
page breaks as dividers; [[notes]] and /* boneyard */ are left out with one notice each.`,
  sample: 'Title: The Trip\nAuthor: Sam Lee\n\nINT. KITCHEN - DAY\n\nSam packs *water*.\n\nSAM (V.O.)\n(quietly)\nWe leave at noon.\n\nCUT TO:\n',
};
