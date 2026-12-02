// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor 'hugo': a doc as a Hugo site's content page, in the shortcodes import reads
// back (shortcode-import.js).
//   figure with a caption           {{< figure src="…" alt="…" caption="…" width="…" height="…" >}}
//   YouTube or Vimeo embed or video {{< youtube id >}}, {{< vimeo id >}} (in a captioned figure: title="…")
//   callout                         {{< notice type "Title" >}} text, body {{< /notice >}}
//   code with a filename            {{< highlight lang "title=…" >}} … {{< /highlight >}}, when asked
//   relative link to x.json         {{< ref "x.md" >}} (hugo-ref.js, inline.js)
// The page opens with the doc's title and meta as +++ TOML front matter, or --- YAML.

import { playerOf } from './liquid-import.js';
import { body, codeSource } from './blocks-prose.js';
import { FORM } from './front-matter-forms.js';
import { frontMatterOf } from './round-trip.js';
import { asList, isMap, safeImageUrl, str } from './util.js';
import { fieldOf } from './read-aliases.js';

/** The callout shortcodes `hugo.callouts` may name: themes differ in which they ship. */
export const HUGO_CALLOUTS = ['notice', 'alert', 'hint', 'admonition'];
// Each shortcode's type word for a tone, the words its themes know and import reads back (toneOf);
// a tone not listed is `info`.
const TYPES = {
  notice: { success: 'tip', warning: 'warning', danger: 'warning', loss: 'warning', neutral: 'note', peace: 'note' },
  alert: { success: 'success', warning: 'warning', danger: 'danger', loss: 'danger' },
  hint: { warning: 'warning', danger: 'danger', loss: 'danger' },
  admonition: { success: 'tip', warning: 'warning', danger: 'danger', loss: 'danger', neutral: 'note', peace: 'note' },
};

/**
 * toMarkdown's `flavor` and `hugo` options as null (no flavor) or { callouts, frontMatter, highlight }:
 * `hugo.callouts` one of HUGO_CALLOUTS ('notice' the default), `hugo.frontMatter` 'toml' (the
 * default) or 'yaml', `hugo.highlight` a boolean. Anything else is a TypeError.
 */
export function hugoOf(options) {
  const { flavor, hugo } = isMap(options) ? options : {};
  if (flavor === undefined) {
    if (hugo !== undefined) throw new TypeError("toMarkdown: hugo is for flavor: 'hugo'");
    return null;
  }
  if (flavor !== 'hugo') throw new TypeError("toMarkdown: flavor must be 'hugo'");
  if (hugo !== undefined && !isMap(hugo)) throw new TypeError('toMarkdown: hugo must be an object');
  const { callouts = 'notice', frontMatter = 'toml', highlight = false } = hugo ?? {};
  if (!HUGO_CALLOUTS.includes(callouts)) throw new TypeError("toMarkdown: hugo.callouts must be 'notice', 'alert', 'hint' or 'admonition'");
  if (frontMatter !== 'toml' && frontMatter !== 'yaml') throw new TypeError("toMarkdown: hugo.frontMatter must be 'toml' or 'yaml'");
  if (typeof highlight !== 'boolean') throw new TypeError('toMarkdown: hugo.highlight must be true or false');
  return { callouts, frontMatter, highlight };
}

/** The doc's title and meta as Hugo front matter, `form` 'toml' (+++) or 'yaml' (---); '' when it has neither. A value the form cannot hold is left out. */
export function hugoFrontMatter(doc, form) {
  if (!isMap(doc)) return '';
  const meta = isMap(doc.meta) ? Object.fromEntries(Object.entries(doc.meta).filter(([k]) => k !== FORM)) : {};
  if (!Object.hasOwn(doc, 'title') && !Object.keys(meta).length) return '';
  const title = Object.hasOwn(doc, 'title') ? { title: doc.title } : {};
  return frontMatterOf({ ...title, meta: form === 'toml' ? { ...meta, [FORM]: 'toml' } : meta }).text;
}

// A shortcode argument on one line, in double quotes, a quote or backslash in it escaped.
const oneLine = (v) => str(v).replace(/\s+/g, ' ').trim();
const quoted = (v) => `"${v.replace(/[\\"]/g, '\\$&')}"`;
const size = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : oneLine(v));
const named = (pairs) => pairs.filter(([, v]) => v !== '').map(([k, v]) => ` ${k}=${quoted(v)}`).join('');

// A YouTube or Vimeo address as its shortcode, `caption` its title=; else undefined.
function player(url, caption = '') {
  const p = playerOf(str(url).trim());
  return p ? `{{< ${p.name} ${p.id}${named([['title', caption]])} >}}` : undefined;
}

// A captioned figure of an image or a player; any other is written as readable Markdown does.
function figure(b) {
  const child = isMap(b.child) ? b.child : null;
  const caption = oneLine(b.caption);
  if (!child || caption === '') return undefined;
  if (child.type === 'embed') return player(child.target, caption);
  if (child.type === 'video') return player(child.src, caption);
  const src = child.type === 'image' ? str(child.src).trim() : '';
  if (src === '' || safeImageUrl(src) === null) return undefined;
  return `{{< figure${named([['src', src], ['alt', oneLine(child.alt)], ['caption', caption], ['width', size(child.width)], ['height', size(child.height)]])} >}}`;
}

// A callout as the paired shortcode: its type and title, then its text, its body's blocks, and the closer.
function callout(b, ctx, hugo) {
  const name = hugo.callouts;
  const type = TYPES[name][str(b.tone)] ?? 'info';
  const title = oneLine(b.title);
  const head = `{{< ${name} ${type}${title ? ` ${quoted(title)}` : ''} >}}`;
  const content = ctx.wrap(ctx.inline(body(b)));
  const rest = ctx.blocks(isMap(b.slots) ? asList(b.slots.body) : []);
  return [content ? `${head}\n${content}` : head, rest, `{{< /${name} >}}`].filter(Boolean).join('\n\n');
}

// A code block with a filename as {{< highlight >}} when `hugo.highlight` asks, else a fence.
function code(b, hugo) {
  const filename = oneLine(fieldOf(b, 'filename'));
  const source = codeSource(b).replace(/\n+$/, '');
  if (!hugo.highlight || filename === '' || /^\s*\{\{[<%]\s*\/\s*highlight\b/im.test(source)) return undefined;
  const lang = /^[\w+#.-]+$/.test(str(fieldOf(b, 'lang'))) ? str(fieldOf(b, 'lang')) : 'text';
  return `{{< highlight ${lang} ${quoted(`title=${filename}`)} >}}\n${source}\n{{< /highlight >}}`;
}

/** A block as Hugo writes it, or undefined for one readable Markdown writes as it is. */
export function hugoBlock(b, ctx, hugo) {
  switch (b.type) {
    case 'figure':
      return figure(b);
    case 'embed':
      return player(b.target);
    case 'video':
      return player(b.src);
    case 'callout':
      return callout(b, ctx, hugo);
    case 'code':
      return code(b, hugo);
    default:
      return undefined;
  }
}
