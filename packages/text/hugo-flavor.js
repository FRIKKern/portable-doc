// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor: 'hugo': the shortcodes shortcode-import.js reads back, so a doc publishes
// on a Hugo site with its figures, videos and notices:
//   a figure of an image             {{< figure src="…" alt="…" caption="…" width="…" >}}
//   a YouTube or Vimeo video/embed   {{< youtube id >}}  {{< vimeo id >}}  (a figure's caption as title="…")
//   a callout                        {{< notice warning "Title" >}} … {{< /notice >}} (hugoNotice names it)
//   code with a filename             {{< highlight lang "title=a.js" >}} … {{< /highlight >}} (hugoHighlight)
//   a link to a relative .json doc   [words]({{< ref "other.md" >}})
// Hugo runs {{< and {{% anywhere in a page's text, fenced code too, so hugoText writes each one the
// doc's own text holds (its words, headings, cells, code, alt and addresses) as Hugo's comment form
// {{</* … */>}}, which Hugo shows as the words; only the shortcodes above stay live.

import { isMap, nonblank, paras, safeImageUrl, safeUrl, str } from './util.js';

// The writer's own {{< and >}} carry a mark until hugoText: combining marks, which add no width
// where a paragraph wraps, drawn at random on load, so no doc's text can hold them.
const MARK = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => String.fromCharCode(0x300 + (n % 0x70))).join('');
const sc = (inner) => `{${MARK}{< ${inner} >}${MARK}}`;
const OWN_OPEN = `{${MARK}{<`;
const OWN_CLOSE = `>}${MARK}}`;

// The page's text with each {{< or {{% the doc wrote as Hugo shows it: one closing on its >}} or
// %}} in Hugo's comment form ({{</* x */>}}), one that never closes with a zero-width space after
// {{; the writer's own shortcodes kept as they are, their marks gone.
export function hugoText(md) {
  let out = '';
  let i = 0;
  while (i < md.length) {
    const own = md.indexOf(OWN_OPEN, i);
    const stop = own === -1 ? md.length : own;
    out += escapeShortcodes(md.slice(i, stop));
    if (own === -1) break;
    const end = md.indexOf(OWN_CLOSE, own);
    const to = end === -1 ? md.length : end + OWN_CLOSE.length;
    out += md.slice(own, to);
    i = to;
  }
  return out.replaceAll(MARK, '');
}

// s.indexOf(needle, from) for a `from` that never goes back: a find not yet passed is kept, and a
// miss stays a miss, so all the searches for one needle read s once, not once per opener.
function finder(s, needle) {
  let hit;
  return (from) => {
    if (hit === undefined || (hit !== -1 && hit < from)) hit = s.indexOf(needle, from);
    return hit;
  };
}

// Text holding none of the writer's own shortcodes: each {{< or {{% in it as Hugo shows it.
function escapeShortcodes(s) {
  const find = { '{{<': finder(s, '{{<'), '{{%': finder(s, '{{%'), '>}}': finder(s, '>}}'), '%}}': finder(s, '%}}') };
  const nextOpen = (from) => {
    const a = find['{{<'](from);
    const b = find['{{%'](from);
    return a === -1 ? b : b === -1 ? a : Math.min(a, b);
  };
  let out = '';
  let i = 0;
  for (let at = nextOpen(0); at !== -1; at = nextOpen(i)) {
    const d = s[at + 2];
    // Its closer, before any other opener: Hugo would read one inside the words as their end.
    const close = find[`${d === '<' ? '>' : '%'}}}`](at + 3);
    const next = nextOpen(at + 3);
    if (close === -1 || (next !== -1 && next < close)) {
      out += `${s.slice(i, at)}{{\u200b${d}`;
      i = at + 3;
    } else {
      out += `${s.slice(i, at)}{{${d}/*${s.slice(at + 3, close)}*/${d === '<' ? '>' : '%'}}}`;
      i = close + 3;
    }
  }
  return out + s.slice(i);
}

/** The paired shortcodes hugoNotice may name: each one import reads back as a callout. */
export const HUGO_NOTICES = Object.freeze(['notice', 'alert', 'hint', 'admonition', 'callout']);

/** Whether toMarkdown writes for Hugo. */
export const hugoOf = (ctx) => ctx.md && isMap(ctx.options) && ctx.options.flavor === 'hugo';

// A shortcode argument in double quotes, on one line.
// A shortcode argument on one line. Hugo's lexer reads \" in "…" as a quote and knows no other
// escape, so a \ before a quote (the closing one too) would end the argument early, and a \\ is two
// backslashes (and a \ before a ` fails the build): words holding a \ are written raw as `…`, or,
// holding a ` too, in "…" with each \ before a quote, a ` or the end dropped. A zero-width space inside any {{< {{% >}} %}} in it keeps even
// a broken quote from opening or closing a shortcode.
function arg(v) {
  const t = str(v).replace(/\s+/g, ' ').trim().replace(/(?<=\{\{)(?=[<%])|(?<=[>%])(?=\}\})/g, '\u200b');
  if (!t.includes('\\')) return `"${t.replace(/"/g, '\\"')}"`;
  if (!t.includes('`')) return `\`${t}\``;
  return `"${dropQuotingSlashes(t).replace(/"/g, '\\"')}"`;
}

// t with each run of \ before a ", a ` or the end dropped, as t.replace(/\\+(?=["`]|$)/g, '') gives it, each run
// read once: that regex tried each \ of a run that something else follows as a start, a square in its length.
function dropQuotingSlashes(t) {
  return t.replace(/\\+/g, (run, at) => {
    const next = t[at + run.length];
    return next === undefined || next === '"' || next === '`' ? '' : run;
  });
}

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

// Titled, the id is named too: Hugo fails a page whose shortcode mixes positional and named arguments.
const player = ({ name, id }, title = '') => sc(nonblank(title) ? `${name} id="${id}" title=${arg(title)}` : `${name} ${id}`);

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
  return sc(`figure ${parts.join(' ')}`);
}

/** A callout as a paired notice: `content` its rendered text, `rest` its body's rendered blocks. */
export function hugoCallout(b, ctx, tone, content, rest) {
  const name = HUGO_NOTICES.includes(ctx.options.hugoNotice) ? ctx.options.hugoNotice : 'notice';
  const title = nonblank(b.title);
  const open = sc(`${name} ${TYPES[tone] ?? 'note'}${title ? ` ${arg(title)}` : ''}`);
  return paras(open, content, rest, sc(`/${name}`));
}

/** A code block with a filename as a highlight shortcode titled with it, when hugoHighlight asks; else null. */
export function hugoHighlight(b, ctx, source, lang) {
  const file = nonblank(b.filename);
  if (ctx.options.hugoHighlight !== true || file === '' || /\{\{[<%]\s*\/\s*highlight\b/i.test(source)) return null;
  const word = /^[\w+#.-]+$/.test(lang) ? lang : 'text';
  return `${sc(`highlight ${word} ${arg(`title=${file}`)}`)}\n${withoutTrailingBreaks(source)}\n${sc('/highlight')}`;
}

// source.replace(/\n+$/, ''), its replace read once as that call reads it. The built-in replace (a string, a String
// object) cuts the breaks of source's text by dropTrailingBreaks; any other is called as before, so an object's
// own replace gets the same regex and a source with none throws the same TypeError.
function withoutTrailingBreaks(source) {
  if (typeof source === 'string') return dropTrailingBreaks(source);
  const replace = source.replace;
  if (replace === String.prototype.replace) return dropTrailingBreaks(`${source}`);
  if (typeof replace !== 'function') throw new TypeError('source.replace is not a function');
  return Reflect.apply(replace, source, [/\n+$/, '']);
}

// s without its trailing line breaks, as s.replace(/\n+$/, '') gives it, by one walk back from the end: that
// regex tried again from each break of a long run something follows, a square in its length.
function dropTrailingBreaks(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
}

/** A relative link to a .json doc as Hugo's {{< ref "x.md" >}}, its #anchor kept; else null. */
export function hugoRef(href) {
  const m = /^((?:\.{1,2}\/)*[\w-][^:?#"\s]*)\.json(#[^"\s]*)?$/.exec(str(href));
  // A \ ` { or } in it stays a Markdown link: Hugo would read a \ before the quote as no end.
  return m && !/[\\`{}]/.test(m[0]) ? sc(`ref "${m[1].replace(/^\.\//, '')}.md${m[2] ?? ''}"`) : null;
}
