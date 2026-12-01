// SPDX-License-Identifier: Apache-2.0
// render's --links, --images and --front-matter: the options @portable-doc/text's writers take.

import { shown } from './words.js';

const LINKS = { markdown: ['inline', 'reference'], text: ['inline', 'notes'] };
const IMAGES = ['inline', 'alt', 'none'];

/**
 * The writer options for --links, --images and --front-matter in `format` (with --round-trip
 * none apply), as { options }, or { error } naming the flag that does not apply or its bad value.
 */
export function textOptions(opts, format) {
  const options = {};
  const writer = opts.roundTrip ? 'round-trip' : format;
  if (opts.links !== undefined) {
    if (!LINKS[writer]) return { error: '--links is for --format markdown or text, without --round-trip' };
    if (!LINKS[writer].includes(opts.links)) return { error: `--links with --format ${format} must be ${LINKS[writer].join(' or ')}, not "${shown(opts.links)}"` };
    options.links = opts.links;
  }
  if (opts.images !== undefined) {
    if (!LINKS[writer]) return { error: '--images is for --format markdown or text, without --round-trip' };
    if (!IMAGES.includes(opts.images)) return { error: `--images must be inline, alt or none, not "${shown(opts.images)}"` };
    options.images = opts.images;
  }
  if (opts.frontMatter) {
    if (writer !== 'markdown') return { error: '--front-matter is for --format markdown, without --round-trip (which always writes it)' };
    options.frontMatter = true;
  }
  return { options };
}
