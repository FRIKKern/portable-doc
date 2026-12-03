// SPDX-License-Identifier: Apache-2.0
// render's --links, --images, --front-matter, --callouts and --flavor: the options @portable-doc/text's writers take.

import { shown } from './words.js';

const LINKS = { markdown: ['inline', 'reference'], text: ['inline', 'notes'] };
const IMAGES = ['inline', 'alt', 'none'];
const CALLOUTS = ['github', 'mkdocs', 'docusaurus'];
const FLAVORS = ['hugo', 'obsidian', 'myst', 'jekyll', 'gitlab', 'notion'];

/**
 * The writer options for --links, --images, --front-matter, --callouts and --flavor in `format` (with --round-trip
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
    // --flavor hugo writes its own +++ front matter.
    if (opts.flavor !== 'hugo') options.frontMatter = true;
  }
  if (opts.callouts !== undefined) {
    if (writer !== 'markdown') return { error: '--callouts is for --format markdown, without --round-trip' };
    if (!CALLOUTS.includes(opts.callouts)) return { error: `--callouts must be github, mkdocs or docusaurus, not "${shown(opts.callouts)}"` };
    options.callouts = opts.callouts;
  }
  if (opts.flavor !== undefined) {
    if (writer !== 'markdown') return { error: '--flavor is for --format markdown, without --round-trip' };
    if (!FLAVORS.includes(opts.flavor)) return { error: `--flavor must be hugo, obsidian, myst, notion, jekyll or gitlab, not "${shown(opts.flavor)}"` };
    if (opts.callouts !== undefined) return { error: `--flavor ${opts.flavor} writes its own callouts; give --callouts or --flavor, not both` };
    options.flavor = opts.flavor;
  }
  return { options };
}
