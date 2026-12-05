// SPDX-License-Identifier: Apache-2.0
// Containers and composed blocks: sections, columns, tabs, steps, cards,
// notes, pipelines, tables of contents, file trees, diffs, embeds.

import { stringOf } from './number-text.js';
import { asList, codeSpan, fence, isMap, listIndent, maxOf, nonblank, paras, parasOf, safeUrl, str, tableOut } from './util.js';
import { body, bodyOf, codeSource, linked } from './blocks-prose.js';
import { fileOfDiff } from './fence-types-import.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { slug } from './heading-anchors.js';
import { flavorOf, flavoredTabs, tabWidth } from './callout-flavors.js';
import { gitlabDetails, gitlabOf } from './gitlab-flavor.js';
import { notionOf, notionToggle } from './notion-flavor.js';
import { hugoOf, hugoVideo } from './hugo-flavor.js';
import { obsidianFootnotes, obsidianOf } from './obsidian-flavor.js';

/** A bold title line (plain: the title alone). */
export const titled = (ctx, raw) => {
  const t = ctx.text(raw, { oneLine: true });
  return t === '' ? '' : ctx.bold(t);
};

function section(b, ctx) {
  return paras(b.title != null ? titled(ctx, str(b.title)) : '', ctx.blocks(asList(b.blocks)));
}

const columns = (b, ctx) => ctx.blocks(asList(b.columns).flatMap((col) => asList(col)));

function terminal(b, ctx) {
  const session = ctx.md ? sessionFence(b) : '';
  if (session) return session;
  const live = b.live === true || b.live === 'true' || b.live === 'live';
  const title = [ctx.text(str(b.title), { oneLine: true }), live ? '(live)' : ''].filter(Boolean).join(' ');
  return paras(title && ctx.bold(title), ctx.blocks(asList(fieldOf(b, 'children'))), ctx.text(str(b.footer)));
}

function tabs(b, ctx) {
  const list = asList(b.tabs).filter(isMap);
  // callouts: 'mkdocs' or 'docusaurus': that site's content tabs (callout-flavors.js).
  if (flavorOf(ctx)) return flavoredTabs(ctx, list.map((t) => ({ label: str(t.label), body: tabWidth(ctx).blocks(asList(t.blocks)) })));
  return parasOf(list.map((t) => paras(titled(ctx, str(t.label)), ctx.blocks(asList(t.blocks)))));
}

function codeTabs(b, ctx) {
  if (flavorOf(ctx)) {
    const list = asList(b.tabs).filter(isMap);
    return flavoredTabs(ctx, list.map((t) => {
      const source = str(itemOf(t, 'code-tabs.tabs[]', 'value'));
      return { label: str(t.label), body: source.trim() === '' ? '' : fence(source, str(t.language)) };
    }));
  }
  return parasOf(
    asList(b.tabs)
      .filter(isMap)
      .map((t) => {
        const source = str(itemOf(t, 'code-tabs.tabs[]', 'value'));
        const src = source.trim() === '' ? '' : ctx.md ? fence(source, str(t.language)) : source.replace(/\n+$/, '');
        return paras(titled(ctx, str(t.label)), src);
      }),
  );
}

function apiEndpoint(b, ctx) {
  const head = [str(b.method).toUpperCase(), str(b.path)].filter(Boolean).join(' ');
  if (head === '') return '';
  const rows = asList(b.params)
    .filter(isMap)
    .map((p) => {
      const required = p.required === true || stringOf(p.required).trim().toLowerCase() === 'true';
      return [...['name', 'in', 'type'].map((k) => ctx.text(str(p[k]), { oneLine: true })), required ? 'Yes' : 'No'];
    });
  const table = rows.length ? tableOut(['Name', 'In', 'Type', 'Required'], rows, ctx.md) : '';
  return paras(ctx.md ? codeSpan(head) : head, table);
}

// flavor: 'gitlab': a <details> around its body (gitlab-flavor.js); 'notion': a - ▸ toggle, its body indented under it.
const expandable = (b, ctx) => {
  if (notionOf(ctx)) return notionToggle(b, ctx, ctx.narrow(2).blocks(asList(fieldOf(b, 'blocks'))));
  const body = ctx.blocks(asList(fieldOf(b, 'blocks')));
  return gitlabOf(ctx) ? gitlabDetails(b, body) : paras(titled(ctx, str(b.summary)), body);
};

/** Set by round-trip mode on the doc's last footnote, written as the `[^n]: text` lines import reads. */
export const FOOTNOTES = Symbol('a footnote written as [^n]: definition lines');

function footnote(b, ctx) {
  // flavor: 'obsidian': [^n]: definition lines, as the vault wrote them.
  if (obsidianOf(ctx) && asList(b.notes).length) return obsidianFootnotes(b);
  if (ctx.md && b[FOOTNOTES] === true) return asList(b.notes).map((n, i) => `[^${i + 1}]: ${isMap(n) ? str(n.text) : ''}`).join('\n');
  const items = asList(b.notes)
    .filter((n) => isMap(n) && str(n.text) !== '')
    .map((n) => ({ head: ctx.text(str(n.text)) }));
  return ctx.list(items, { ordered: true });
}

function steps(b, ctx) {
  const kept = asList(b.steps)
    .filter(isMap)
    .map((s) => ({ title: str(s.title), blocks: asList(itemOf(s, 'steps.steps[]', 'blocks')) }))
    .filter((s) => s.title !== '' || s.blocks.length);
  const inner = ctx.narrow(listIndent(kept.length, { ordered: true }));
  const items = kept.map((s) => ({ head: titled(ctx, s.title), body: inner.blocks(s.blocks), loose: s.title !== '' }));
  return ctx.list(items, { ordered: true });
}

/** A heading level is a positive whole number or an all-digit string; anything else (1.5, '0x2', 0) is 1, as in React. */
function tocLevel(raw) {
  const n = typeof raw === 'string' && /^[0-9]+$/.test(raw) ? Number(raw) : raw;
  return Number.isSafeInteger(n) && n > 0 ? n : 1;
}

/** A static outline: `depth` relative levels from the shallowest, optional 1 / 1.1 numbering. */
function toc(b, ctx) {
  // flavor: 'gitlab': GitLab's own contents marker, filled from the page's headings.
  if (gitlabOf(ctx)) return '[[_TOC_]]';
  const items = asList(b.items)
    .filter((it) => isMap(it) && str(it.text) !== '')
    .map((it) => ({ text: str(it.text), level: tocLevel(it.level), anchor: str(it.anchor) }));
  if (!items.length) return '';
  const depth = Number.isInteger(b.depth) && b.depth > 0 ? Math.min(b.depth, 6) : 2;
  const min = -maxOf(items.map((i) => -i.level));
  const counters = new Array(depth + 1).fill(0);
  const lines = [];
  let prev = 0;
  for (const item of items) {
    const rel = item.level - min + 1;
    if (rel > depth) continue;
    counters[rel] += 1;
    for (let l = rel + 1; l <= depth; l++) counters[l] = 0;
    const label = (b.numbered === true ? `${counters.slice(1, rel + 1).join('.')}. ` : '') + item.text;
    // With headingIds, an item without an anchor links to the slug its text's heading gets.
    const href = item.anchor || (ctx.state.anchors ? slug(item.text) : '');
    const text = href !== '' && ctx.md ? linked(ctx, ctx.text(label, { oneLine: true }), `#${href}`) : ctx.text(label, { oneLine: true });
    const nest = Math.min(rel - 1, prev);
    prev = nest + 1;
    lines.push(`${'  '.repeat(nest)}- ${ctx.start(text)}`);
  }
  return lines.join('\n');
}

/* ── notes and cards ── */

function noteLine(m, ctx, owner) {
  const label = ctx.text(str(m.label), { oneLine: true });
  const lead = ctx.text(nonblank(m.lead), { oneLine: true });
  const text = ctx.inline(owner ? bodyOf(m, owner) : body(m));
  const head = label && (ctx.md ? `**${label}:**` : `${label}:`);
  return [head, lead && ctx.bold(lead), lead && text ? `— ${text}` : text].filter(Boolean).join(' ');
}

const note = (b, ctx) => noteLine(b, ctx);
/** List items with a head to show; an item that renders to nothing writes no bare bullet. */
const shown = (heads) => heads.filter((head) => head !== '').map((head) => ({ head }));

const notes = (b, ctx) => ctx.list(shown(asList(b.items).map((it) => noteLine(isMap(it) ? it : {}, ctx, 'notes.items[]'))));

function cards(b, ctx) {
  const heads = asList(b.items).map((it) => {
    const m = isMap(it) ? it : {};
    const title = titled(ctx, str(m.title));
    const text = ctx.text(str(m.text));
    return [title, text].filter(Boolean).join(' — ');
  });
  return ctx.list(shown(heads));
}

function card(b, ctx) {
  const slot = (name) => (isMap(b.slots) ? asList(b.slots[name]) : []);
  const media = slot('media').map((el) => (isMap(el) && !('type' in el) ? { ...el, type: 'image' } : el));
  return ctx.blocks([...media, ...slot('title'), ...slot('body'), ...slot('action')]);
}

/* ── pipeline and stage ── */

/** A pipeline node's words: its title, its kind, and the notes after them (detail, files, source text). */
export function nodeParts(n) {
  const notes = [str(n.detail), str(n.files), typeof n.source === 'string' ? n.source : ''].filter(Boolean);
  return { title: str(n.title), kind: str(n.kind), notes };
}

/** A pipeline's nodes in order as nodeParts, without a node that has nothing to show (the React pipeline's rule). Email reads it too. */
export const pipelineNodes = (b) =>
  asList(b.nodes)
    .map((n) => nodeParts(isMap(n) ? n : {}))
    .filter((p) => p.title !== '' || p.kind !== '' || p.notes.length > 0);

function partsLine({ title, kind, notes }, ctx) {
  const kindText = ctx.text(kind, { oneLine: true });
  const head = [titled(ctx, title), kindText && `(${kindText})`].filter(Boolean).join(' ');
  return [head, notes.map((s) => ctx.text(s, { oneLine: true })).join(' · ')].filter(Boolean).join(' — ');
}

const nodeLine = (n, ctx) => partsLine(nodeParts(n), ctx);

// An ordered list: its numbers are the arrows between the stages the page draws.
const pipeline = (b, ctx) => ctx.list(shown(pipelineNodes(b).map((p) => partsLine(p, ctx))), { ordered: true });

function stage(b, ctx) {
  const field = (name) => {
    const els = isMap(b.slots) ? asList(b.slots[name]) : [];
    return els.length ? els.map((e) => (isMap(e) ? str(e.text) : str(e))).join('') : b[name];
  };
  return nodeLine({ kind: field('kind'), title: field('title'), detail: field('detail'), files: b.files, source: b.source }, ctx);
}

/* ── paper links ── */

function paperLinks(b, ctx) {
  const resolved = isMap(b._paper_links) ? b._paper_links : {};
  const reasons = isMap(b.reasons) ? b.reasons : {};
  const items = asList(b.refs)
    .map((raw) => (typeof raw === 'string' ? { slug: raw } : isMap(raw) ? raw : null))
    .filter((ref) => ref && nonblank(ref.slug) !== '')
    .map((ref) => {
      const slug = nonblank(ref.slug);
      const live = isMap(resolved[slug]) ? resolved[slug] : {};
      const title = nonblank(live.title) || nonblank(ref.title) || slug;
      const description = nonblank(live.description) || nonblank(ref.description);
      const reason = nonblank(ref.reason) || nonblank(reasons[slug]);
      const same = (a, c) => a.replace(/\.+$/, '').toLowerCase() === c.replace(/\.+$/, '').toLowerCase();
      const head = linked(ctx, ctx.text(title, { oneLine: true }), `/papers/${slug}`);
      const why = reason && !same(reason, description) ? `Why it matters: ${reason}` : '';
      return { head: [head, [description, why].filter(Boolean).map((s) => ctx.text(s, { oneLine: true })).join(' ')].filter(Boolean).join(' — ') };
    });
  if (!items.length) return '';
  return paras(titled(ctx, nonblank(b.title) || 'Explore the work'), ctx.text(nonblank(b.description)), ctx.list(items));
}

/* ── verbatim: file trees and diffs ── */

const verbatim = (ctx, source, lang) => (source.trim() === '' ? '' : ctx.md ? fence(source, lang) : source.replace(/\n+$/, ''));

/** A title a fence's title="…" can hold: no quote, backtick or line break. */
const fenceTitle = (title) => !/["`\r\n]/.test(title);

/** A fence of `lang` with a title="…" attribute when `title` is not '' and a fence can hold it. */
const titledFence = (source, lang, title) => {
  const out = fence(source, lang);
  return title === '' || !fenceTitle(title) ? out : out.replace(/^`+\S*/, (open) => `${open} title="${title}"`);
};

/**
 * A terminal of console code blocks alone, no footer and not live, as one ```console fence its commands
 * in it one after another, as import reads a shell session back (fence-types-import.js); else ''.
 */
function sessionFence(b) {
  const children = asList(fieldOf(b, 'children'));
  if (!children.length || nonblank(b.footer) || (b.live != null && b.live !== false)) return '';
  if (!children.every((c) => isMap(c) && c.type === 'code' && str(fieldOf(c, 'lang')) === 'console' && codeSource(c).trim() !== '')) return '';
  const title = str(b.title);
  if (!fenceTitle(title)) return '';
  return titledFence(children.map((c) => codeSource(c).replace(/\n+$/, '')).join('\n'), 'console', title);
}

const filetree = (b, ctx) => paras(verbatim(ctx, str(b.text), ''), ctx.text(str(b.legend)));

// A row's op by the renderer's rule (react blocks/core.ts diffLineRow): git
// header lines ('+++ ', '--- ', 'diff --git ', 'index ') are never counted.
const diffOp = (line) => (/^(\+\+\+ |--- |diff --git |index )/.test(line) ? '' : line[0] === '+' || line[0] === '-' ? line[0] : '');

function diff(b, ctx) {
  const file = str(b.file).trim();
  const lang = str(b.lang).trim();
  const source = str(b.diff);
  // Markdown: a ```diff fence, as import reads one back (fence-types-import.js), the file in its
  // title when the diff's own header does not name it.
  if (ctx.md && source.trim() !== '') return titledFence(source, 'diff', file === fileOfDiff(source) ? '' : file);
  const ops = source === '' ? [] : source.replace(/\n$/, '').split('\n').map(diffOp);
  const tally = source.trim() === '' ? '' : `+${ops.filter((o) => o === '+').length} −${ops.filter((o) => o === '-').length}`;
  const head = [file && (ctx.md ? codeSpan(file) : file), lang, tally].filter(Boolean).join(' · ');
  return paras(head, verbatim(ctx, source, 'diff'));
}

/* ── references to other documents ── */

/** At most this many embeds expand in one render; the rest show their target. */
const MAX_EMBEDS = 100;
// An embed's target that is a web address, written as a link.
const WEB_TARGET = /^https?:\/\/[^/\s]/i;

function embed(b, ctx) {
  const target = str(b.target);
  // flavor: 'hugo': a YouTube or Vimeo player as its shortcode (hugo-flavor.js).
  const player = hugoOf(ctx) ? hugoVideo(target) : null;
  if (player) return player;
  const embeds = isMap(ctx.options.embeds) ? ctx.options.embeds : {};
  const doc = Object.hasOwn(embeds, target) ? embeds[target] : undefined;
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : null;
  const { state } = ctx;
  if (!blocks || state.open.includes(target) || state.expanded >= MAX_EMBEDS) {
    // A web address (a video, a map, a form) is a link a reader can follow; a doc's name, or any
    // other address (javascript:, data:, file:), is its words alone.
    const url = WEB_TARGET.test(target) ? safeUrl(target) : null;
    return url ? ctx.start(`↪ ${ctx.link('', url)}`) : ctx.line(`↪ ${target}`);
  }
  state.expanded++;
  state.open.push(target);
  try {
    return ctx.blocks(blocks);
  } finally {
    state.open.pop();
  }
}

function masterRef(b, ctx) {
  const master = str(b.master);
  const version = str(b.version);
  return ctx.line(`↪ ${master || 'master'}${version ? ` (version ${version})` : ''}`);
}

export const layoutHandlers = {
  section,
  columns,
  terminal,
  tabs,
  'code-tabs': codeTabs,
  'api-endpoint': apiEndpoint,
  expandable,
  footnote,
  steps,
  toc,
  note,
  notes,
  cards,
  card,
  pipeline,
  stage,
  'paper-links': paperLinks,
  filetree,
  diff,
  embed,
  'master-ref': masterRef,
};
