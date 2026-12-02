// SPDX-License-Identifier: Apache-2.0
// The import_html MCP tool. tools.js lists this file as the tool import_html, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { importHtml } from '../import-html.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { LOCAL, bad, result } from '../tool-kit.js';

export const order = 250;
export const help = 'turn HTML already held into a doc, with notices; fetches nothing';
export const flow = 'import-html.js ─► @portable-doc/text readHtml, never a fetch ─► { doc: { title?, meta?, blocks }, notices }';
export const readme = '| `import_html` | `html` (a string, at most 16 MiB), optional `base_url` (an absolute `http` or `https` address), optional `whole_page` (a boolean) | `{ doc: { title?, meta?, blocks }, notices }`, the blocks `portable-doc import page.html` gives (`readHtml`): a doc `validate` accepts, its `title` the page\'s `<title>` or else its first `h1`, `meta.lang` its `<html lang>`, and with `base_url` each relative link and image address made full against it, in the result only; only the page\'s article unless `whole_page: true` (as `portable-doc import --whole-page`), which keeps its header, navigation, footer and sidebars too; the import\'s notices, plus one `element_dropped` notice `{ code, path, line, element, count, hosts?, fix }` per kind it left out (`script`, `style`, `form`, `iframe`, with each iframe\'s host); nothing is fetched, not any address in the HTML nor `base_url`; an `html` that is not a string, a `base_url` that is not such an address, or a `whole_page` that is not a boolean, is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'Turn HTML you already hold (a page you were given, a rendered email, a CMS export) into a PortableDoc, as portable-doc import page.html does, with @portable-doc/text readHtml. ' +
    'Gives { doc: { title?, meta?, blocks }, notices }: a doc that validate accepts, its title from <title> or the first h1, meta.lang from <html lang>, and notices for what the import kept or changed, ' +
    'plus one element_dropped notice per kind of element it left out (script, style, form, iframe). This tool never fetches anything: no address in the HTML, and not base_url, is requested. ' +
    'base_url only makes relative link and image addresses in the result full. Only the page\'s article is read, what it left out counted in one page_parts_left_out notice; ' +
    'whole_page: true reads all of it, its header, navigation, footer and sidebars too, as portable-doc import --whole-page does. Then validate, apply_ops and render the doc.',
  inputSchema: {
    type: 'object',
    properties: {
      html: { type: 'string', description: 'The HTML text, at most 16 MiB' },
      base_url: { type: 'string', description: 'An absolute http or https address that relative links and images in the result are made full against; never fetched' },
      whole_page: { type: 'boolean', default: false, description: 'true reads all of the page, its header, navigation, footer and sidebars too, as portable-doc import --whole-page' },
    },
    required: ['html'],
    additionalProperties: false,
  },
};

function baseOf(args) {
  if (!Object.hasOwn(args, 'base_url')) return null;
  const v = args.base_url;
  const url = typeof v === 'string' && URL.canParse(v) ? new URL(v) : null;
  if (url === null || (url.protocol !== 'http:' && url.protocol !== 'https:')) throw bad('base_url must be an absolute http or https address');
  return url.href;
}

export function handler(args) {
  if (typeof args.html !== 'string') throw bad('html must be a string');
  if (Buffer.byteLength(args.html) > MAX_MESSAGE_BYTES) throw bad(`html is over ${MAX_MESSAGE_BYTES} bytes`);
  if (Object.hasOwn(args, 'whole_page') && typeof args.whole_page !== 'boolean') throw bad('whole_page must be true or false');
  return result(importHtml(args.html, baseOf(args), args.whole_page === true), false, 'import_html');
}
