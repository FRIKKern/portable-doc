// SPDX-License-Identifier: Apache-2.0
// The import_html MCP tool. tools.js lists this file as the tool import_html, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.
// HTML the agent already holds becomes a doc with readHtml, as portable-doc import reads a page. Nothing
// is fetched: base_url only rewrites the doc's relative addresses, as text.

import { readHtml } from '@portable-doc/text';
import { outline } from '../../cli/commands/outline.js';
import { fullAddresses } from '../../cli/import-url.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { LOCAL, bad, result } from '../tool-kit.js';

export const order = 105;
export const help = 'turn HTML into a doc, with notices; fetches nothing';
export const flow = '@portable-doc/text readHtml, base_url on the result ─► { doc: { title?, meta?, blocks }, notices }';
export const readme = '| `import_html` | `html` (a string, at most 16 MiB), optional `base_url` (an absolute http or https address) | `{ doc: { title?, meta?, blocks }, notices }`, the page as `portable-doc import page.html` reads it: the blocks `readHtml` gives, a doc `validate` accepts, its title the `<title>` or else the first level-1 heading, `meta.lang` from `<html lang>`; `readHtml`\'s notices and one `html_dropped` notice `{ code, path, line, element, count, hosts? }` for each kind of element left out (`script`, `style`, `form`, `iframe`, with the iframes\' hosts); `base_url` makes each relative link and image address full, on the result only; nothing in the HTML or `base_url` is fetched; an `html` that is not a string, or a `base_url` that is not an absolute http or https address, is `InvalidParams` |';

export const HTML_DROPPED = 'html_dropped';
export const MAX_HTML_BYTES = MAX_MESSAGE_BYTES;

export const schema = {
  annotations: LOCAL,
  description:
    'Turn HTML the agent already holds (a page it was given, a rendered email, a CMS export) into a PortableDoc, as portable-doc import reads an .html file, with @portable-doc/text readHtml. ' +
    'Gives { doc: { title?, meta?, blocks }, notices }: a doc that validate accepts, its title the <title> or else the first level-1 heading, meta.lang from <html lang>; ' +
    "readHtml's notices, and one html_dropped notice { code, path, line, element, count, hosts? } for each kind of element the import left out: script, style, form (its fields), iframe (with the iframes' hosts). " +
    'base_url, an absolute http or https address, makes each relative link and image address in the doc full. ' +
    'This tool never fetches anything: no address in the HTML or in base_url is requested. Then validate, apply_ops and render the doc.',
  inputSchema: {
    type: 'object',
    properties: {
      html: { type: 'string', description: 'The HTML text, at most 16 MiB' },
      base_url: { type: 'string', description: 'An absolute http or https address the relative links and images are made full against; never fetched' },
    },
    required: ['html'],
    additionalProperties: false,
  },
};

// Comments and raw-text elements are skipped whole, so a "<form" inside a script is not a form;
// script and style are counted, and form, iframe and html tags are read.
const SCAN = /<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title|template)(?=[\s/>])[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|<(form|iframe|html)(?=[\s/>])[^>]*>/gi;
const DROPPED = ['script', 'style', 'form', 'iframe'];
const attr = (tag, name) => {
  const m = new RegExp(String.raw`\s${name}\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))`, 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3]).trim() : null;
};
const LANG = /^[a-z]{1,8}(?:-[a-z0-9]{1,8})*$/i;

/** What the page holds that readHtml leaves out, and its <html lang>: { dropped: [notice], lang }. */
function scan(s) {
  const seen = new Map();
  let lang = null;
  let htmlSeen = false;
  for (const m of s.matchAll(SCAN)) {
    const name = (m[1] ?? m[2])?.toLowerCase();
    if (name === 'html') {
      if (!htmlSeen) lang = attr(m[0], 'lang');
      htmlSeen = true;
      continue;
    }
    if (!DROPPED.includes(name)) continue;
    let kind = seen.get(name);
    if (!kind) seen.set(name, (kind = { at: m.index, count: 0, hosts: new Set() }));
    kind.count += 1;
    if (name === 'iframe') {
      const src = attr(m[0], 'src') ?? '';
      if (URL.canParse(src)) {
        const url = new URL(src);
        if (url.protocol === 'http:' || url.protocol === 'https:') kind.hosts.add(url.hostname.toLowerCase());
      }
    }
  }
  const dropped = DROPPED.filter((name) => seen.has(name)).map((name) => {
    const { at, count, hosts } = seen.get(name);
    const line = s.slice(0, at).split('\n').length;
    return { code: HTML_DROPPED, path: '/blocks', line, element: name, count, ...(hosts.size ? { hosts: [...hosts].sort() } : {}) };
  });
  return { dropped, lang: lang && LANG.test(lang) ? lang : null };
}

function baseOf(args) {
  if (!Object.hasOwn(args, 'base_url')) return null;
  const v = args.base_url;
  const u = typeof v === 'string' && URL.canParse(v) ? new URL(v) : null;
  if (u === null || (u.protocol !== 'http:' && u.protocol !== 'https:')) throw bad('base_url must be an absolute http or https address');
  return u.href;
}

export function handler(args) {
  if (typeof args.html !== 'string') throw bad('html must be a string');
  if (Buffer.byteLength(args.html) > MAX_HTML_BYTES) throw bad(`html is over ${MAX_HTML_BYTES} bytes`);
  const base = baseOf(args);
  const { blocks, notices, title: pageTitle } = readHtml(args.html);
  const { dropped, lang } = scan(args.html);
  const title = pageTitle ?? outline(blocks).find((h) => h.level === 1)?.text;
  const doc = { ...(title ? { title } : {}), ...(lang ? { meta: { lang } } : {}), blocks };
  if (base) fullAddresses(doc, base);
  const all = [...notices, ...dropped].sort((a, b) => a.line - b.line);
  return result({ doc, notices: all }, false, 'import_html');
}
