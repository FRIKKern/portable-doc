// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor: 'hugo': the shortcodes shortcode-import.js reads back, so a doc publishes
// on a Hugo site with its figures, videos and notices:
//   a figure of an image             {{< figure src="…" alt="…" caption="…" width="…" >}}
//   a YouTube or Vimeo video/embed   {{< youtube id >}}  {{< vimeo id >}}  (a figure's caption as title="…")
//   a callout                        {{< notice warning "Title" >}} … {{< /notice >}} (hugoNotice names it)
//   code with a filename             {{< highlight lang "title=a.js" >}} … {{< /highlight >}} (hugoHighlight)
//   a link to a relative .json doc   [words]({{< ref "other.md" >}})

import { isMap, nonblank, paras, safeImageUrl, safeUrl, str } from './util.js';

/** The paired shortcodes hugoNotice may name: each one import reads back as a callout. */
export const HUGO_NOTICES = Object.freeze(['notice', 'alert', 'hint', 'admonition', 'callout']);

/** Whether toMarkdown writes for Hugo. */
export const hugoOf = (ctx) => ctx.md && isMap(ctx.options) && ctx.options.flavor === 'hugo';

// A shortcode argument in double quotes, on one line.
const arg = (v) => `"${str(v).replace(/\s+/g, ' ').trim().replace(/[\\"]/g, '\\$&')}"`;

// Each tone's notice type, as Hugo themes name them; neutral and peace are note, loss is danger.
const TYPES = { info: 'info', success: 'tip', warning: 'warning', danger: 'danger', loss: 'danger' };

/** A YouTube or Vimeo address as { name, id } for its shortcode, else null. */
export function playerOf(address) {
  const url = safeUrl(str(address).trim());
  if (url === null || !URL.canParse(url)) return null;
  const u = new URL(url);
  const host = u.hostname.replace(/^(?:www|m)\./, '');
  const path = u.pathname.replace(/\/$/, '');
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = /^(?:\/video)?\/(\d{1,20})$/.exec(path)?.[1];
    return id ? { name: 'vimeo', id } : null;
  }
  let id = null;
  if (host === 'youtu.be') id = path.slice(1);
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') id = path === '/watch' ? u.searchParams.get('v') : /^\/(?:embed|shorts|live)\/([^/]+)$/.exec(path)?.[1];
  return /^[\w-]{1,64}$/.test(id ?? '') ? { name: 'youtube', id } : null;
}

const player = ({ name, id }, title = '') => `{{< ${name} ${id}${nonblank(title) ? ` title=${arg(title)}` : ''} >}}`;

/** A video or embed block as its player shortcode, else null. */
export const hugoVideo = (address) => {
  const p = playerOf(address);
  return p && player(p);
};

/** A figure of an image as the figure shortcode, of a YouTube or Vimeo video or embed as its player titled with the caption; else null. */
export function hugoFigure(b) {
  const child = isMap(b.child) ? b.child : null;
  if (child === null) return null;
  if (child.type === 'video' || child.type === 'embed') {
    const p = playerOf(child.type === 'video' ? child.src : child.target);
    return p && player(p, b.caption);
  }
  if (child.type !== 'image') return null;
  const src = safeImageUrl(str(child.src).trim());
  if (!src) return null;
  const parts = [`src=${arg(src)}`];
  if (nonblank(child.alt)) parts.push(`alt=${arg(child.alt)}`);
  if (nonblank(b.caption)) parts.push(`caption=${arg(b.caption)}`);
  for (const k of ['width', 'height']) if (Number.isInteger(child[k]) && child[k] > 0) parts.push(`${k}="${child[k]}"`);
  return `{{< figure ${parts.join(' ')} >}}`;
}

/** A callout as a paired notice: `content` its rendered text, `rest` its body's rendered blocks. */
export function hugoCallout(b, ctx, tone, content, rest) {
  const name = HUGO_NOTICES.includes(ctx.options.hugoNotice) ? ctx.options.hugoNotice : 'notice';
  const title = nonblank(b.title);
  const open = `{{< ${name} ${TYPES[tone] ?? 'note'}${title ? ` ${arg(title)}` : ''} >}}`;
  return paras(open, content, rest, `{{< /${name} >}}`);
}

/** A code block with a filename as a highlight shortcode titled with it, when hugoHighlight asks; else null. */
export function hugoHighlight(b, ctx, source, lang) {
  const file = nonblank(b.filename);
  if (ctx.options.hugoHighlight !== true || file === '' || /\{\{[<%]\s*\/\s*highlight\b/i.test(source)) return null;
  const word = /^[\w+#.-]+$/.test(lang) ? lang : 'text';
  return `{{< highlight ${word} ${arg(`title=${file}`)} >}}\n${source.replace(/\n+$/, '')}\n{{< /highlight >}}`;
}

/** A relative link to a .json doc as Hugo's {{< ref "x.md" >}}, its #anchor kept; else null. */
export function hugoRef(href) {
  const m = /^((?:\.{1,2}\/)*[\w-][^:?#"\s]*)\.json(#[^"\s]*)?$/.exec(str(href));
  return m ? `{{< ref "${m[1].replace(/^\.\//, '')}.md${m[2] ?? ''}" >}}` : null;
}
