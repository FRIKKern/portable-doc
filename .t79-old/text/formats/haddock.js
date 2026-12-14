// SPDX-License-Identifier: Apache-2.0
// Haddock markup, the docs of Haskell packages (a .haddock file). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromHaddock } from '../haddock-import.js';

export const format = {
  order: 254,
  id: 'haddock',
  name: 'Haddock markup',
  ends: ['haddock'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromHaddock(text, limits),
  help: `Haddock markup (.haddock; convert --from haddock), the docs of Haskell packages, imports too: = headings,
/emphasis/, __strong__ and @mono@ marks, 'identifier' and "Module.Name" or "Module#anchor" references as code (a
notice per kind), <https://… words> and [words](url) links, <<image.png alt>> and ![alt](src) images (never read),
* - (1) and 1. lists nested by indent, [term]: definitions, > bird-track and @ … @ code in haskell, >>> examples
with their results in haskell-repl, prop> lines, \\( \\) and \\[ \\] maths and #anchor# ids; \\ escapes a character.`,
  sample: "= Packing\n\nPack /water/ before __noon__; see 'foldr' in \"Data.List\".\n\n* tent\n\n> main = pure ()\n",
};
