// SPDX-License-Identifier: Apache-2.0
// toEmailHtml: a PortableDoc document as HTML a mail app shows as written. Every element carries
// its style inline (no stylesheet, no class), in a 600px column, with the style strings Barkpark's
// email reader writes (goldens/email.html). A link or image only keeps an http, https or mailto address.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { BLOCK_TYPES, toPlainText } from './index.js';
import { MAX_DEPTH, asList, isMap, nonblank, str } from './util.js';
import { badgeHead, badgeWords, body, bodyOf, codeSource, LIST_TYPES } from './blocks-prose.js';
import { calloutLabel, calloutTone } from './callout-tone.js';
import { fieldOf } from './read-aliases.js';
import { paperLinkRefs, paperLinksTitle } from './paper-links.js';
import { docLang, routeCaption, routeStats } from './route-stats.js';
import { texText } from './tex-text.js';
import {
  approvalTitle, chatStatusLabel, chatStatusOf, groupedTaskWords, planTitle, questionRows, taskChecked, taskGroups, taskMomentum, thinkingLabel, todoRows, toolDiffOf,
} from './blocks-apps.js';
import { HEAT_TURNED, heatmapTable } from './blocks-data.js';

const FONT = "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,serif";
const INK = '#15211d';
const RULE = '#e2e6e5';
const MUTED = '#55635e';
const ACCENT = '#1e5347';
const TINT = '#eaf1ee';

const S = {
  column: `max-width:600px;margin:0 auto;padding:24px;font-family:${FONT};color:${INK};background:#ffffff`,
  h1: `font-family:${FONT};color:${INK};letter-spacing:-0.02em;line-height:1.15;margin:0 0 12px;font-weight:600;font-size:32px`,
  h2: `font-family:${FONT};color:${INK};line-height:1.25;margin:30px 0 10px;font-weight:600;font-size:24px`,
  h3: `font-family:${FONT};color:${INK};line-height:1.3;margin:24px 0 8px;font-weight:600;font-size:20px`,
  p: `margin:0 0 16px;font-family:${FONT};font-size:17px;line-height:1.55;color:${INK}`,
  list: `margin:0 0 24px;padding-left:24px;font-family:${FONT};color:${INK};line-height:1.7`,
  li: 'margin:4pt 0 0',
  tasks: `margin:0 0 24px;padding-left:0;list-style:none;font-family:${FONT};color:${INK};line-height:1.7`,
  quote: `margin:22px 0;padding:2px 0 2px 16px;border-left:3px solid ${ACCENT};color:${INK};font-size:19px;font-style:italic`,
  link: `color:${ACCENT};text-decoration:underline`,
  // An action's button: a link a mail app shows as one, filled for a primary action, outlined for any other.
  button: `display:inline-block;padding:10px 20px;border:1px solid ${ACCENT};border-radius:4px;font-family:${FONT};font-size:16px;font-weight:600;line-height:1.2;text-decoration:none`,
  primary: `background:${ACCENT};color:#ffffff`,
  secondary: `background:#ffffff;color:${ACCENT}`,
  code: `background:${TINT};padding:1px 5px;border-radius:4px;font-family:ui-monospace,Menlo,monospace;font-size:0.88em`,
  pre: `margin:0 0 16px;padding:12px 16px;background:${TINT};border-radius:4px;font-family:ui-monospace,Menlo,monospace;font-size:14px;line-height:1.5;white-space:pre-wrap;color:${INK}`,
  hr: `border:none;border-top:1px solid ${RULE};margin:30px 0 26px`,
  img: 'max-width:100%;height:auto',
  table: 'border-collapse:collapse;width:100%;margin:18px 0',
  th: `border-bottom:2px solid ${INK};padding:8px 12px;vertical-align:bottom;font-size:13px;letter-spacing:0.02em;color:${MUTED};text-transform:uppercase;font-weight:600`,
  td: `border-bottom:1px solid ${RULE};padding:10px 12px;vertical-align:top`,
  callout: `border:1px solid ${RULE};border-radius:12px;padding:18px 22px 20px;color:${INK};margin:20px 0`,
  eyebrow: `margin:0 0 6px;font-family:${FONT};font-size:12px;font-weight:600;letter-spacing:0.09em;text-transform:uppercase;color:${MUTED}`,
  calloutHead: `font-size:11px;font-weight:600;letter-spacing:0.09em;text-transform:uppercase;color:${MUTED};margin:0 0 6px`,
  details: `border-left:4px solid ${RULE};padding:16px;margin:0 0 16px;color:${INK}`,
  summary: 'cursor:pointer;font-weight:bold',
  detailsBody: 'margin-top:8px',
  card: `border:1px solid ${RULE};border-radius:12px;padding:14px 18px 2px;margin:0 0 16px;color:${INK}`,
  checks: `margin:0 0 16px;padding-left:4px;list-style:none;font-family:${FONT};color:${INK};line-height:1.7`,
};
const TONES = { info: '#2d5e8f', success: '#1e6b52', warning: '#8a6420', danger: '#a63a2e', loss: '#a63a2e', neutral: '#4a544f', peace: '#4a544f' };
// A diff row's colour by its first character, as the renderer's: added green, removed red.
const DIFF_INK = { '+': TONES.success, '-': TONES.danger };

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s) => str(s).replace(/[&<>"']/g, (c) => ESC[c]);

/** `href` cleaned when it is an http, https or mailto address, else null (its words are kept, unlinked). */
export function emailHref(href, schemes = /^(?:https?|mailto):/i) {
  if (typeof href !== 'string') return null;
  const t = href.replace(/[\x00-\x1f\x7f]/g, '').trim();
  return schemes.test(t) ? t : null;
}

/* ── inline ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const COLOR = /^#[0-9a-f]{3,8}$/i;

/** The span style of a set of marks, in the golden's order: weight, style, decoration, colour. */
function markStyle({ bold, italic, underline, strike, color }) {
  const deco = [underline && 'underline', strike && 'line-through'].filter(Boolean).join(' ');
  return [bold && 'font-weight:bold', italic && 'font-style:italic', deco && `text-decoration:${deco}`, color && `color:${color}`].filter(Boolean).join(';');
}

function wrapText(text, m) {
  let out = escapeHtml(text).replace(/\r\n?|\n/g, '<br>');
  if (m.code) out = `<code style="${S.code}">${out}</code>`;
  const style = markStyle(m);
  if (style) out = `<span style="${style}">${out}</span>`;
  if (m.href) out = `<a href="${escapeHtml(m.href)}" style="${S.link}">${out}</a>`;
  return out;
}

// An inline tree counts a level for each list and each node, as validate counts a value's against
// MAX_VALUE_DEPTH, so no valid doc reaches the cap: the blocks' MAX_DEPTH cut a deep link's words.
function inline(nodes, m = {}, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return '';
  if (typeof nodes === 'string' || typeof nodes === 'number') return wrapText(str(nodes), m);
  if (Array.isArray(nodes)) return nodes.map((n) => inline(n, m, depth + 1)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (extra) => inline(asList(n.children).length ? n.children : asList(n.content), { ...m, ...extra }, depth + 1);
  switch (str(n.type)) {
    case 'text': {
      const own = { ...m };
      let text = str(n.value ?? n.text);
      for (const mark of asList(n.marks)) {
        const name = markName(mark);
        if (name === 'bold' || name === 'strong') own.bold = true;
        else if (name === 'italic' || name === 'em') own.italic = true;
        else if (name === 'underline') own.underline = true;
        else if (name === 'strike' || name === 's' || name === 'strikethrough') own.strike = true;
        else if (name === 'code') own.code = true;
        else if (name === 'link' && !own.href) own.href = emailHref(markAttr(mark, 'href'));
        else if (name === 'color' || name === 'textColor') {
          const c = markAttr(mark, 'color') || markAttr(mark, 'value');
          if (COLOR.test(c)) own.color = c;
        } else if (name === 'tag') text = `#${markAttr(mark, 'name')}`;
        else if (name === 'wikilink') text = markAttr(mark, 'alias') || text;
      }
      return wrapText(text, own);
    }
    case 'strong': case 'bold': return kids({ bold: true });
    case 'em': case 'italic': return kids({ italic: true });
    case 'underline': return kids({ underline: true });
    case 'strike': case 's': case 'strikethrough': return kids({ strike: true });
    case 'code': return wrapText(str(n.value ?? n.text), { ...m, code: true });
    case 'link': return kids(m.href ? {} : { href: emailHref(str(n.href)) });
    case 'tag': return wrapText(`#${str(n.name)}`, m);
    case 'hardBreak': case 'break': return '<br>';
    default: return asList(n.children).length || Array.isArray(n.content) ? kids({}) : wrapText(str(n.text ?? n.value), m);
  }
}

/* ── blocks ── */

const tag = (name, style, inner, attrs = '') => `<${name}${attrs} style="${style}">${inner}</${name}>`;

function heading(b, level) {
  const text = inline(body(b));
  if (text === '') return '';
  const n = typeof level === 'string' && /^\d+$/.test(level) ? Number(level) : level;
  const at = Number.isInteger(n) && n >= 1 && n <= 6 ? n : 2;
  return tag(`h${at}`, S[`h${Math.min(at, 3)}`], text);
}

const paragraph = (b) => {
  const text = inline(body(b));
  return text === '' ? '' : tag('p', S.p, text);
};

// A kicker as small uppercase text directly above the heading it introduces.
const eyebrow = (b) => {
  const text = inline(body(b));
  return text === '' ? '' : tag('p', S.eyebrow, text);
};

// A pre-gate badge as "[label: tone]" in its tone's colour, the tone word written too, then its title.
function badge(b) {
  const { label, tone, title } = badgeWords(b);
  if (label === '' && title === '') return '';
  const head = `<strong style="color:${TONES[tone]}">${badgeHead(escapeHtml(label), tone)}</strong>`;
  return tag('p', S.p, title === '' ? head : `${head} ${escapeHtml(title)}`);
}

function listItem(item, depth) {
  const head = inline(isMap(item) ? bodyOf(item, 'list.items[]') : item);
  const kids = isMap(item) ? asList(item.children).filter((c) => isMap(c) && typeof c.type === 'string') : [];
  return tag('li', S.li, `<span>${head}</span>${blocks(kids, depth + 1)}`);
}

function list(b, depth, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!items.length) return '';
  const start = ordered && Number.isInteger(b.start) && b.start !== 1 ? ` start="${b.start}"` : '';
  return tag(ordered ? 'ol' : 'ul', S.list, items.map((i) => listItem(i, depth)).join(''), start);
}

function quote(b) {
  const text = inline(body(b));
  const cite = nonblank(fieldOf(b, 'cite'));
  if (text === '' && cite === '') return '';
  return tag('blockquote', S.quote, text + (cite ? `<br>— ${escapeHtml(cite)}` : ''));
}

function callout(b, depth) {
  const tone = calloutTone(b.tone);
  const label = escapeHtml(calloutLabel(b));
  const text = inline(body(b));
  const rest = blocks(isMap(b.slots) ? asList(b.slots.body) : [], depth + 1);
  const head = tag('div', S.calloutHead, `<span style="color:${TONES[tone]}">&#9679;</span>&nbsp; ${label}`);
  return tag('div', S.callout, head + (text ? tag('p', S.p, text) : '') + rest);
}

// A fold as goldens/email.html writes it: a mail app with no <details> shows the summary, then the body.
function expandable(b, depth) {
  const summary = escapeHtml(nonblank(b.summary).replace(/\s+/g, ' '));
  const rest = blocks(asList(fieldOf(b, 'blocks')), depth + 1);
  if (summary === '' && rest === '') return '';
  return tag('details', S.details, tag('summary', S.summary, summary) + tag('div', S.detailsBody, rest), b.open === true ? ' open' : '');
}

// Its last newlines are cut in one pass from the end: /\n+$/ tried each newline of a run as a start,
// so a long run of blank lines took quadratic time.
function code(b) {
  const all = codeSource(b);
  let end = all.length;
  while (end > 0 && all[end - 1] === '\n') end--;
  const source = all.slice(0, end);
  return source.trim() === '' ? '' : tag('pre', S.pre, `<code>${escapeHtml(source)}</code>`);
}

function image(b) {
  const src = emailHref(str(b.src), /^https?:/i);
  // A mail reader loads only a web address: any other (a path, javascript:, data:, //host) is the alt alone.
  if (src === null) return nonblank(b.alt) ? tag('p', S.p, escapeHtml(str(b.alt).trim())) : '';
  const size = ['width', 'height'].map((k) => (Number.isInteger(b[k]) && b[k] > 0 ? ` ${k}="${b[k]}"` : '')).join('');
  return `<img src="${escapeHtml(src)}" alt="${escapeHtml(str(b.alt))}" style="${S.img}"${size}>`;
}

// An action: a link of its label styled as the page's button, filled when its priority is primary, else
// outlined; its label alone when the address is not http, https or mailto, never a button with nowhere to go.
function action(b) {
  const label = escapeHtml(str(b.label).trim());
  if (label === '') return '';
  const href = emailHref(str(b.href));
  const style = `${S.button};${b.priority === 'primary' ? S.primary : S.secondary}`;
  return tag('p', S.p, href === null ? label : `<a href="${escapeHtml(href)}" style="${style}">${label}</a>`);
}

// Paper links as the page's list of them: its title as a heading, its description, then each paper's
// title, a link when its address is http, https or mailto, with its description and why it matters.
function paperLinks(b) {
  const items = paperLinkRefs(b).map(({ href, title, description, reason }) => {
    const to = emailHref(href);
    const head = to === null ? escapeHtml(title) : `<a href="${escapeHtml(to)}" style="${S.link}">${escapeHtml(title)}</a>`;
    const rest = [description, reason && `Why it matters: ${reason}`].filter(Boolean).map(escapeHtml).join(' ');
    return tag('li', S.li, `<span>${head}${rest ? ` — ${rest}` : ''}</span>`);
  });
  if (!items.length) return '';
  const intro = nonblank(b.description) ? tag('p', S.p, escapeHtml(nonblank(b.description))) : '';
  return tag('h2', S.h2, escapeHtml(paperLinksTitle(b))) + intro + tag('ul', S.list, items.join(''));
}

const rowCells = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : []);
const cellInline = (c) => (isMap(c) && typeof c.text === 'string' ? c.text : isMap(c) && Array.isArray(c.content) ? c.content : c);
const cell = (name, style, c, attrs = '') => tag(name, style, `<span>${inline(cellInline(c))}</span>`, attrs);

function table(b) {
  let head = asList(fieldOf(b, 'head'));
  let rows = asList(b.rows);
  if (!head.length && rows.length && isMap(rows[0]) && rows[0].header === true) [head, rows] = [rowCells(rows[0]), rows.slice(1)];
  if (!head.length && !rows.length) return '';
  const thead = head.length ? `<thead><tr>${head.map((c) => cell('th', S.th, c, ' align="left"')).join('')}</tr></thead>` : '';
  const tbody = `<tbody>${rows.map((r) => `<tr>${rowCells(r).map((c) => cell('td', S.td, c)).join('')}</tr>`).join('')}</tbody>`;
  return tag('table', S.table, thead + tbody, ' role="presentation"');
}

/**
 * A heatmap as its numbers, never its colours: a table with the column labels over the values, each
 * row's label first, and with marginals each row's total and a Σ row of column totals (heatmapTable).
 */
function heatmap(b) {
  const t = heatmapTable(b);
  if (!t) return '';
  const label = (i) => i === 0 && t.gutter;
  const th = (s, i) => tag('th', S.th, escapeHtml(s), label(i) ? ' align="left"' : ' align="right"');
  const td = (s, i) => (label(i) ? tag('th', `${S.td};font-weight:600`, escapeHtml(s), ' align="left" scope="row"') : tag('td', S.td, escapeHtml(s), ' align="right"'));
  const rows = t.body.map((r) => `<tr>${r.map(td).join('')}</tr>`).join('');
  const note = t.turned ? tag('p', S.p, escapeHtml(HEAT_TURNED)) : '';
  return note + tag('table', S.table, `<thead><tr>${t.head.map(th).join('')}</tr></thead><tbody>${rows}</tbody>`);
}

/**
 * A task board or list's stored snapshot (never a query): the list's title and counts, then each
 * status as a bold label and count over its tasks, each ticked (☑) when done, else a box (☐).
 */
function taskBlock(b) {
  const list = b.type !== 'task-board';
  const groups = taskGroups(b.snapshot);
  const title = list ? nonblank(b.title) : '';
  const head = title === '' ? '' : tag('p', S.p, `<strong>${escapeHtml(title)}</strong>`);
  if (!groups.length) return head + tag('p', S.p, 'No tasks yet.');
  const counts = list ? tag('p', S.p, escapeHtml(taskMomentum(groups.flatMap((g) => g.rows)))) : '';
  const items = (rows) => rows.map((r) => tag('li', S.li, `${taskChecked(r) ? '☑' : '☐'} ${escapeHtml(groupedTaskWords(r, { phase: list }))}`)).join('');
  return head + counts + groups.map(({ label, rows }) => tag('p', S.p, `<strong>${escapeHtml(label)}</strong> (${rows.length})`) + tag('ul', S.tasks, items(rows))).join('');
}

// A route as plain text has it (route-stats.js): its caption, then its stats as a two-column table.
// The map is dropped: a mail app draws no track, and the polyline is never written nor made a link.
let lang = 'en';
function route(b) {
  const caption = routeCaption(b);
  const rows = routeStats(b, lang).map(([k, v]) => `<tr>${tag('td', S.td, escapeHtml(k))}${tag('td', S.td, escapeHtml(v))}</tr>`);
  return (caption ? tag('p', S.p, escapeHtml(caption)) : '') + (rows.length ? tag('table', S.table, `<tbody>${rows.join('')}</tbody>`, ' role="presentation"') : '');
}

/* ── chat: the readers plain text and Markdown use (blocks-apps.js), as inline-styled HTML ── */

const strong = (s) => `<span style="font-weight:bold">${escapeHtml(s)}</span>`;
const muted = (s) => `<span style="color:${MUTED}">${escapeHtml(s)}</span>`;
const p = (inner) => tag('p', S.p, inner);
// A card's head: its bold title, then its status as a label (Approved, Rejected, Pending).
const chatHead = (title, b) => p(`${strong(title)} — ${muted(chatStatusLabel(chatStatusOf(b)))}`);
const card = (inner) => tag('div', S.card, inner);

const chatPlan = (b) => card(chatHead(planTitle(b), b) + (nonblank(b.preview) ? p(escapeHtml(nonblank(b.preview))) : ''));

function chatTodo(b) {
  const todos = todoRows(b);
  const done = todos.filter((t) => t.status === 'completed').length;
  const head = p(strong('Update todos') + (todos.length ? muted(` · ${done}/${todos.length} done`) : ''));
  if (!todos.length) return head + p(muted('no items'));
  const item = (t) =>
    tag('li', S.li, `${t.status === 'completed' ? '&#9745;' : '&#9744;'} ${escapeHtml(t.content)}${t.status === 'in_progress' ? muted(' (in progress)') : ''}${t.active ? `<br>${muted(`→ ${t.active}`)}` : ''}`);
  return head + tag('ul', S.checks, todos.map(item).join(''));
}

// One line: the tool, the summary, the outcome.
function chatApproval(b) {
  const summary = nonblank(b.summary);
  return p(`${strong(approvalTitle(b))}${summary ? ` · ${escapeHtml(summary)}` : ''} — ${muted(chatStatusLabel(chatStatusOf(b)))}`);
}

function chatQuestion(b) {
  const options = (o) => (o.length ? tag('ul', S.list, o.map((x) => tag('li', S.li, escapeHtml(x))).join('')) : '');
  const rows = questionRows(b).map((q) => tag('li', S.li, escapeHtml(q.question) + options(q.options)));
  return card(chatHead('Question', b) + (rows.length ? tag('ul', S.list, rows.join('')) : p(muted('no question'))));
}

function chatToolDiff(b) {
  const d = toolDiffOf(b);
  if (!d) return '';
  const file = d.file ? `<code style="${S.code}">${escapeHtml(d.file)}</code> ` : '';
  const row = (r) => (DIFF_INK[r[0]] ? `<span style="color:${DIFF_INK[r[0]]}">${escapeHtml(r)}</span>` : escapeHtml(r));
  return p(`${escapeHtml(d.verb)} ${file}${muted(d.counts)}`) + tag('pre', S.pre, `<code>${d.rows.map(row).join('\n')}</code>`);
}

const CHAT = {
  'chat-plan': chatPlan,
  'chat-todo': chatTodo,
  'chat-approval': chatApproval,
  'chat-question': chatQuestion,
  'chat-thinking': (b) => p(muted(thinkingLabel(b))),
  'chat-tool-diff': chatToolDiff,
};

const HEADINGS = { h1: 1, h2: 2, h3: 3 };

function block(b, depth) {
  if (!isMap(b) || depth >= MAX_DEPTH) return '';
  const type = str(b.type);
  if (type === 'heading') return heading(b, b.level);
  if (Object.hasOwn(HEADINGS, type)) return heading(b, HEADINGS[type]);
  if (Object.hasOwn(CHAT, type)) return CHAT[type](b);
  if (LIST_TYPES.includes(type)) return list(b, depth, b.ordered === true || type === 'ordered-list' || type === 'numbered_list');
  switch (type) {
    case 'quote': case 'blockquote': case 'pullquote': return quote(b);
    case 'callout': return callout(b, depth);
    case 'expandable': return expandable(b, depth);
    case 'code': return code(b);
    // A mail app shows no math: an equation is its own paragraph, as plain text writes it (E = mc²).
    case 'equation': return str(b.tex).trim() === '' ? '' : tag('p', S.p, escapeHtml(texText(str(b.tex).trim())));
    case 'divider': return `<hr style="${S.hr}">`;
    case 'image': return image(b);
    case 'figure': return block(b.child, depth + 1) + (str(b.caption) ? tag('p', S.p, escapeHtml(b.caption)) : '');
    case 'table': return table(b);
    case 'heatmap': return heatmap(b);
    case 'action': return action(b);
    case 'eyebrow': return eyebrow(b);
    case 'pre-gate-badge': return badge(b);
    case 'task-board': case 'task-list': case 'tasks': return taskBlock(b);
    case 'paper-links': return paperLinks(b);
    case 'route': return route(b);
    case 'paragraph': case 'ingress': return paragraph(b);
    default: {
      // Keep inline marks where possible. Blocks such as fields and columns have no inline
      // body, so use the plain-text writer's words, escaped for the mail reader.
      const prose = paragraph(b);
      if (prose || !BLOCK_TYPES.includes(type)) return prose;
      const words = toPlainText({ meta: { lang }, blocks: [b] }).trimEnd();
      return words ? p(wrapText(words, {})) : '';
    }
  }
}

const blocks = (list, depth) => asList(list).map((b) => block(b, depth)).join('');

/** A doc (an array of blocks, or `{ blocks }`) as one inline-styled HTML column for an email body. */
export function toEmailHtml(doc) {
  const list = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  // The doc's meta.lang, for the separators of a route's numbers, at any depth.
  lang = docLang(doc);
  return `<div style="${S.column}">${blocks(list, 0)}</div>`;
}
