// SPDX-License-Identifier: Apache-2.0
// App blocks: chat transcript rows, forms, schema fields, math, and the task
// family (board, list, detail, roadmap, status legend).

import { scaleOptions } from './form-scale.js';
import { numberText } from './number-text.js';
import { STATUS_ROLES, asList, capitalize, isMap, nonblank, paras, parasOf, quote, roleOf, roleLabel, safeImageUrl, statusText, str } from './util.js';
import { titled } from './blocks-layout.js';
import { diffLines } from './diff.js';
import { itemOf } from './read-aliases.js';
import { texText } from './tex-text.js';
import { obsidianEquation, obsidianOf } from './obsidian-flavor.js';
import { mystEquation, mystOf } from './myst-flavor.js';
import { notionOf } from './notion-flavor.js';
import { gitlabOf } from './gitlab-flavor.js';

const one = (ctx, s) => ctx.text(s, { oneLine: true });
const STATUS_WORD = { allowed: '✓ allowed', denied: '⊘ denied', canceled: '— canceled' };
const chatStatus = (s) => (Object.hasOwn(STATUS_WORD, s) ? STATUS_WORD[s] : s);
const present = (b, k, dflt) => (b[k] == null ? dflt : str(b[k]));
// Markdown and email write the status as a label (Approved, Rejected, Pending, ✓ Allowed); plain text as the renderer's word.
const chatHead = (ctx, title, status) => `${ctx.bold(one(ctx, title))} — ${one(ctx, ctx.md ? chatStatusLabel(status) : chatStatus(status))}`;

/* ── chat: the readers Markdown, plain text and email share ── */

/** A chat card's approval status as written, pending when it has none. */
export const chatStatusOf = (b) => present(b, 'approval_status', 'pending');
/** A status as a label: its renderer word with a capital, Approved, Rejected, Pending, ⊘ Denied. */
export const chatStatusLabel = (s) => chatStatus(s).replace(/\p{Ll}/u, (c) => c.toUpperCase());
export const planTitle = (b) => present(b, 'title', 'Proposed plan');
/** An approval's title: the tool, asked as "Allow <tool>?" while it is pending, as the renderer writes it. */
export const approvalTitle = (b) => (chatStatusOf(b) === 'pending' ? `Allow ${present(b, 'tool_name', 'tool')}?` : present(b, 'tool_name', 'tool'));
export const thinkingLabel = (b) => (Number.isInteger(b.tokens) ? `thought for ~${b.tokens} tokens` : 'thought');

/** Each todo as { content, status, active }: status pending when it has none, active the in-progress line. */
export const todoRows = (b) =>
  asList(b.todos).map((t) => {
    const m = isMap(t) ? t : {};
    const status = str(m.status) || 'pending';
    // The renderer's "→ active_form" line under an in-progress item (react blocks/chat.ts).
    const active = status === 'in_progress' && typeof m.active_form === 'string' ? nonblank(m.active_form) : '';
    return { content: str(m.content), status, active };
  });

/** Each question with words as { question, options }, its blank options left out. */
export const questionRows = (b) =>
  asList(b.questions)
    .map((q) => (isMap(q) ? q : {}))
    .map((m) => ({ question: str(m.question), options: asList(m.options).map(str).filter(Boolean) }))
    .filter((q) => q.question || q.options.length);

/** A tool diff as { verb, file, counts, rows }, "Edit", "a.js", "(+1 −1)" and its "+ x" rows, or null with no lines. */
export function toolDiffOf(b) {
  const input = isMap(b.input) ? b.input : {};
  const lines = diffLines(input);
  if (!lines.length) return null;
  // The verb follows the branch diffLines took: rows from edits or old/new strings are an Edit, else a Write.
  const edited = (Array.isArray(input.edits) && input.edits.length > 0) || (typeof input.old_string === 'string' && typeof input.new_string === 'string');
  const count = (op) => lines.filter((l) => l.op === op).length;
  return {
    verb: edited ? 'Edit' : 'Write',
    file: str(input.file_path).trim() ? str(input.file_path) : '',
    counts: `(+${count('+')} −${count('-')})`,
    rows: lines.map((l) => (l.op === 'gap' ? '…' : `${l.op === '=' ? ' ' : l.op} ${l.text}`)),
  };
}

/* ── chat ── */

function chatToolDiff(b, ctx) {
  const d = toolDiffOf(b);
  if (!d) return '';
  const name = d.file ? `${ctx.md ? ctx.code(d.file) : d.file} ` : '';
  const rows = d.rows.join('\n');
  return paras(`${d.verb} ${name}${d.counts}`, ctx.md ? ctx.fence(rows, 'diff') : rows);
}

function chatTodo(b, ctx) {
  const todos = todoRows(b);
  const done = todos.filter((t) => t.status === 'completed').length;
  const head = `${ctx.bold('Update todos')}${todos.length ? ` · ${done}/${todos.length} done` : ''}`;
  if (!todos.length) return paras(head, 'no items');
  const items = todos.map((t) => ({
    head: one(ctx, t.content + (t.status === 'in_progress' ? ' (in progress)' : '')),
    checked: t.status === 'completed',
    body: t.active && `→ ${one(ctx, t.active)}`,
  }));
  return paras(head, ctx.list(items, { task: true }));
}

// Markdown folds it in a <details> where the flavour shows HTML (GitLab, as its expandables), else quotes it.
function chatThinking(b, ctx) {
  const label = thinkingLabel(b);
  if (!ctx.md) return label;
  return gitlabOf(ctx) ? `<details><summary>${label}</summary>\n\n</details>` : quote(`*${label}*`);
}

// Markdown writes it on one line: the tool, the summary, the outcome.
function chatApproval(b, ctx) {
  const [title, status, summary] = [approvalTitle(b), chatStatusOf(b), nonblank(b.summary)];
  if (!ctx.md) return paras(chatHead(ctx, title, status), ctx.text(summary));
  return summary ? `${ctx.bold(one(ctx, title))} · ${one(ctx, summary)} — ${one(ctx, chatStatusLabel(status))}` : chatHead(ctx, title, status);
}

// Plain text writes each question's options after it in brackets; Markdown as a list under it.
function chatQuestion(b, ctx) {
  const questions = questionRows(b).map(({ question, options }) =>
    ctx.md && options.length
      ? { head: one(ctx, question), body: ctx.list(options.map((o) => ({ head: one(ctx, o) }))) }
      : { head: one(ctx, question + (options.length ? ` (${options.join(' / ')})` : '')) }).filter((q) => q.head || q.body);
  return paras(chatHead(ctx, 'Question', chatStatusOf(b)), questions.length ? ctx.list(questions) : 'no question');
}

const chatPlan = (b, ctx) => paras(chatHead(ctx, planTitle(b), chatStatusOf(b)), ctx.text(nonblank(b.preview)));

/* ── forms: one numbered question each, its choices as boxes ── */

function choices(q, ctx) {
  const opts = (box, labels) => ctx.list(labels.map((l) => ({ head: `${box} ${one(ctx, l)}` })));
  switch (str(q.type) || 'text') {
    case 'yesno': return opts('( )', ['Yes', 'No']);
    case 'single': return opts('( )', asList(q.options).map(str));
    case 'multi': return opts('[ ]', asList(q.options).map(str));
    case 'scale': {
      // The first and last of the options React shows (form-scale.js).
      const options = scaleOptions(q.scale);
      return options.length ? `Scale: ${numberText(options[0])} to ${numberText(options[options.length - 1])}` : '';
    }
    default: return '(free text)';
  }
}

function form(b, ctx) {
  const items = asList(b.questions)
    .filter(isMap)
    .map((q) => ({
      head: ctx.text(str(q.prompt)),
      body: paras(ctx.text(str(q.rationale)), str(q.recommendation) && `Recommendation: ${ctx.text(str(q.recommendation))}`, choices(q, ctx)),
      loose: str(q.rationale) !== '' || str(q.recommendation) !== '',
    }));
  return ctx.list(items, { ordered: true });
}

/* ── schema fields: "Label: value" ── */

const stringish = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? numberText(v) : typeof v === 'boolean' ? (v ? 'true' : 'false') : '');
const dash = (s) => (s.trim() === '' ? '—' : s);

function row(b, ctx, value) {
  const label = one(ctx, stringish(b.label));
  return label === '' ? ctx.start(value) : `${ctx.bold(`${label}:`)} ${value}`;
}

const plain = (b, ctx) => row(b, ctx, one(ctx, dash(stringish(b.value))));
const shownValue = (b, key) => (stringish(b.value) === '' ? '—' : stringish(b[key]) || stringish(b.value));

/** A sub-value as one display string; maps list their keys in order. */
function scalar(v) {
  if (v == null) return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.map(scalar).join(', ');
  if (isMap(v)) return Object.keys(v).sort().map((k) => `${k}: ${scalar(v[k])}`).join(', ');
  return stringish(v);
}

const subRows = (b, ctx, pairs) =>
  paras(row(b, ctx, '').trimEnd(), ctx.list(pairs.map(([label, key]) => ({ head: one(ctx, `${stringish(label)}: ${scalar(isMap(b.value) ? b.value[stringish(key)] : undefined)}`) }))));

function media(v) {
  const t = typeof v === 'string' ? v.trim() : stringish(v);
  if (t.startsWith('{')) {
    try {
      const u = JSON.parse(t).url;
      if (typeof u === 'string' && u) return u;
    } catch {
      /* the string itself */
    }
  }
  return t;
}

function fieldImage(b, ctx) {
  const url = safeImageUrl(media(b.value ?? ''));
  if (url === null) return row(b, ctx, 'No image');
  // images 'alt': the label alone, with no address; 'none': nothing, as for an image block.
  const images = ctx.options?.images;
  if (images === 'none') return '';
  if (images === 'alt') {
    const label = one(ctx, stringish(b.label));
    return label === '' ? '' : ctx.md ? ctx.start(label) : label;
  }
  return row(b, ctx, ctx.md ? `![${one(ctx, stringish(b.label))}](${ctx.url(url)})` : ctx.url(url));
}

function fieldNumber(b, ctx) {
  const v = b.value;
  const t = typeof v === 'string' ? v.trim() : '';
  const n = typeof v === 'number' ? v : /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(t) ? Number(t) : NaN;
  const unit = nonblank(b.unit);
  return row(b, ctx, one(ctx, Number.isFinite(n) ? numberText(n) + (unit && ` ${unit}`) : '—'));
}

function fieldSelect(b, ctx) {
  const hit = asList(b.options).find((o) => isMap(o) && o.value === b.value);
  return row(b, ctx, one(ctx, dash(isMap(hit) ? stringish('label' in hit ? hit.label : hit.value) : stringish(b.value))));
}

function arrayOf(b, ctx) {
  const els = b.value == null ? [] : Array.isArray(b.value) ? b.value : [b.value];
  if (!els.length) return row(b, ctx, '—');
  return paras(row(b, ctx, '').trimEnd(), ctx.list(els.map((e) => ({ head: one(ctx, scalar(e)) })), { ordered: true }));
}

const fieldHandlers = {
  'field-string': plain,
  'field-slug': plain,
  'field-text': (b, ctx) => row(b, ctx, ctx.text(dash(stringish(b.value)))),
  'field-boolean': (b, ctx) => row(b, ctx, b.value === true ? 'Yes' : 'No'),
  'field-select': fieldSelect,
  'field-datetime': (b, ctx) => row(b, ctx, one(ctx, dash(typeof b.value === 'string' ? b.value.replace(/T/g, ' ') : stringish(b.value)))),
  'field-color': plain,
  'field-reference': (b, ctx) => row(b, ctx, one(ctx, shownValue(b, '_ref_title'))),
  'field-image': fieldImage,
  'field-number': fieldNumber,
  composite: (b, ctx) =>
    subRows(b, ctx, asList(b.fields).map((f) => {
      const name = isMap(f) ? (f.name ?? '') : '';
      return [isMap(f) && f.title != null && f.title !== false ? f.title : name, name];
    })),
  arrayOf,
  codelist: (b, ctx) => row(b, ctx, one(ctx, shownValue(b, '_code_label'))),
  localizedText: (b, ctx) => subRows(b, ctx, asList(b.languages).map((l) => [l, l])),
};

/* ── math: the TeX source ── */

function equation(b, ctx) {
  const tex = str(b.tex).trim();
  if (tex === '') return 'equation — no tex source';
  if (!ctx.md) return texText(tex);
  // flavor: 'obsidian' or 'notion': $$ … $$ or $tex$, as Obsidian shows maths and Notion pastes it.
  const dollars = obsidianOf(ctx) || notionOf(ctx) ? obsidianEquation(b, tex) : null;
  if (dollars) return dollars;
  // flavor: 'myst': a {math} directive or role (myst-flavor.js).
  if (mystOf(ctx)) return mystEquation(b, tex);
  // A ```math fence or a $`…`$ span: the TeX can never become HTML or markup.
  return b.display === true ? ctx.fence(tex, 'math') : `$${ctx.code(tex)}$`;
}

/* ── tasks ── */

const priority = (p) => {
  const d = str(p).trim().replace(/[^0-9]/g, '');
  return str(p).trim() === '' ? '' : `P${d || '?'}`;
};
// task-detail shows no priority when it has no digits, like the renderer's priorityLabel
const priorityLabel = (p) => {
  const d = str(p).trim().replace(/[^0-9]/g, '');
  return d === '' ? '' : `P${d}`;
};
const criteria = (c) => {
  const met = isMap(c) && typeof c.met === 'number' ? numberText(c.met) : '';
  const total = isMap(c) && typeof c.total === 'number' && c.total > 0 ? numberText(c.total) : '';
  return met !== '' && total !== '' ? `${met}/${total}` : '';
};
const draft = (r) => (r.draft === true ? 'DRAFT ' : '');

/** A task row as words: its title, then its status, priority, criteria, blocker, phase and owner. */
export function taskWords(r, { status = true, phase = false } = {}) {
  const meta = [status ? statusText(r.status) : '', priority(r.priority), criteria(r.criteria), nonblank(r.blocked_by) && `! ${nonblank(r.blocked_by)}`, phase ? nonblank(r.phase) : '', nonblank(r.worker)].filter(Boolean);
  const depth = typeof r.depth === 'number' && r.depth > 0 && r.depth < 6 ? '↳ ' : '';
  return `${depth}${draft(r)}${str(r.title)}${meta.length ? ` (${meta.join(' · ')})` : ''}`;
}
const taskLine = (r, ctx, o) => one(ctx, taskWords(r, o));

const BOARD_ROLES = [...STATUS_ROLES.map(([role]) => role).filter((r) => r !== 'cancel'), 'cancel'];

/**
 * A task snapshot's rows by status, in the board's column order (react blocks/taskboard.ts): a row
 * whose status has no column goes in Open. Only the rows stored in the doc are read; nothing is queried.
 */
export function taskGroups(snapshot) {
  const by = new Map();
  for (const r of asList(snapshot)) {
    const row = isMap(r) ? r : {};
    const role = BOARD_ROLES.includes(roleOf(row.status)) ? roleOf(row.status) : 'open';
    if (!by.has(role)) by.set(role, []);
    by.get(role).push(row);
  }
  return BOARD_ROLES.filter((role) => by.has(role)).map((role) => ({ role, label: capitalize(roleLabel(role)), rows: by.get(role) }));
}

/** Whether a task row is ticked in a checklist: its status is done. */
export const taskChecked = (r) => roleOf(r.status) === 'done';
/** The words a row needs beside its group: an unknown status is not its group's label. */
export const groupedTaskWords = (r, o) => taskWords(r, { ...o, status: roleOf(r.status) === 'unknown' });
/** A task list's counts line, as the renderer's momentum bar reads. */
export function taskMomentum(rows) {
  const count = (role) => rows.filter((r) => roleOf(r.status) === role).length;
  return `${count('progress')} in flight · ${count('ready')} ready · ${count('done')} done · ${Math.round((count('done') / rows.length) * 100)}%`;
}

/** Each status group as its label and count, then its tasks as a checklist, done ones checked. */
const checklist = (groups, ctx, o) =>
  groups.map(({ label, rows }) => paras(`${ctx.bold(label)} (${rows.length})`, ctx.list(rows.map((r) => ({ head: one(ctx, groupedTaskWords(r, o)), checked: taskChecked(r) })), { task: true })));

function taskBoard(b, ctx) {
  const groups = taskGroups(b.snapshot);
  return groups.length ? parasOf(checklist(groups, ctx)) : 'No tasks yet.';
}

function tasks(b, ctx) {
  const groups = taskGroups(b.snapshot);
  const title = titled(ctx, nonblank(b.title));
  if (!groups.length) return parasOf([title, 'No tasks yet.']);
  // A row's phase follows its title: the groups are by status, as on the board.
  return parasOf([title, taskMomentum(groups.flatMap((g) => g.rows)), ...checklist(groups, ctx, { phase: true })]);
}

function taskDetail(b, ctx) {
  const t = isMap(b.task) ? b.task : b;
  const title = nonblank(t.title);
  if (title === '') return 'No matching tasks.';
  const truthy = (v) => v === true || v === 'true' || v === 1;
  const meta = [str(t.status) && statusText(t.status), priorityLabel(t.priority), str(t.kind), str(t.worker)].filter(Boolean).join(' · ');
  const stamp = [nonblank(t.created) && `created ${nonblank(t.created)}`, nonblank(t.updated) && `updated ${nonblank(t.updated)}`].filter(Boolean).join(' · ');
  const timeline = asList(t.timeline).map((s) => (isMap(s) ? `${str(s.label)} (${statusText(s.status)})` : '')).filter(Boolean).join(' → ');
  const crit = asList(t.criteria).map((c) => (isMap(c) ? c : {}));
  const critOwner = t === b ? 'task-detail.criteria[]' : 'task-detail.task.criteria[]';
  const critList = crit.length
    ? paras(`Criteria · ${crit.filter((c) => truthy(c.met)).length}/${crit.length}`, ctx.list(crit.map((c) => ({ head: one(ctx, str(itemOf(c, critOwner, 'text'))), checked: truthy(c.met), body: nonblank(c.evidence) && `↳ ${one(ctx, nonblank(c.evidence))}` })), { task: true }))
    : '';
  const nBlocks = Number.isInteger(t.blocks) ? t.blocks : 0;
  const nBlocked = Number.isInteger(t.blocked_by) ? t.blocked_by : 0;
  const deps = [nBlocks > 0 && `blocks ${numberText(nBlocks)} ${nBlocks === 1 ? 'task' : 'tasks'}`, nBlocked > 0 && `blocked by ${numberText(nBlocked)}`].filter(Boolean).join(' · ');
  const children = asList(t.children).map((r) => (isMap(r) ? r : {}));
  const childList = children.length
    ? paras(`Children · ${children.filter((r) => roleOf(r.status) === 'done').length}/${children.length} done`, ctx.list(children.map((r) => ({ head: taskLine(r, ctx) }))))
    : '';
  const papers = asList(t.papers).map(str).filter(Boolean);
  const labels = asList(t.labels).map(str).filter(Boolean);
  return paras(
    ctx.bold(one(ctx, title)),
    ctx.line(meta),
    ctx.line(stamp),
    ctx.line(timeline),
    ctx.text(nonblank(t.description)),
    critList,
    deps && `Dependencies: ${deps}`,
    childList,
    papers.length ? paras('Papers', ctx.list(papers.map((p) => ({ head: one(ctx, p) })))) : '',
    labels.length ? `Labels: ${one(ctx, labels.join(' · '))}` : '',
  );
}

/** A YYYY-MM-DD date as whole days since 1970-01-01, else null (react roadmap-span.ts roadmapDate). */
function dayOf(v) {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim()) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const back = new Date(0);
  back.setUTCFullYear(y, mo - 1, d);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return back.getTime() / 86_400_000;
}

/** The block's start–end span when both are dates and end is after start, else null. */
function spanOf(b) {
  const start = dayOf(b.start);
  const end = dayOf(b.end);
  return start !== null && end !== null && end > start ? { start, end } : null;
}

/** A dated row (the block has a span, the row's start and end are dates) as left/width percentages, as the renderer draws it. */
function datedPlace(r, span) {
  const start = dayOf(r.start);
  const end = dayOf(r.end);
  if (span === null || start === null || end === null) return null;
  const pct = (day) => ((day - span.start) / (span.end - span.start)) * 100;
  const left = Math.min(Math.max(pct(start), 0), 100);
  return { left, width: pct(end) - left };
}

/** A lane's place on the scale: the scale cells its left/width percentages cover. */
function period(r, scale) {
  if (!scale.length || (typeof r.left !== 'number' && typeof r.width !== 'number')) return '';
  const left = typeof r.left === 'number' ? Math.min(Math.max(r.left, 0), 100) : 0;
  const w = typeof r.width === 'number' ? Math.min(Math.max(r.width, 1), 100 - left) : Math.max(1, 100 - left);
  const n = scale.length;
  const from = Math.min(Math.floor((left / 100) * n), n - 1);
  const to = Math.max(from, Math.min(Math.ceil(((left + w) / 100) * n) - 1, n - 1));
  return from === to ? scale[from] : `${scale[from]}–${scale[to]}`;
}

function roadmap(b, ctx) {
  const rows = asList(b.snapshot).map((r) => (isMap(r) ? r : {}));
  if (!rows.length) return 'No roadmap items.';
  const span = spanOf(b);
  const placeable = (r) => datedPlace(r, span) !== null || typeof r.left === 'number' || typeof r.width === 'number';
  if (!rows.some(placeable)) return paras('No schedule to place these items on.', tasks({ snapshot: rows }, ctx));
  const scale = asList(b.scale).map(str);
  // A dated row's period comes from its dates: the scale cells they cover, or the dates themselves with no scale.
  const when = (r) => {
    const dated = datedPlace(r, span);
    if (dated === null) return placeable(r) ? period(r, scale) : 'not scheduled';
    return scale.length ? period(dated, scale) : `${str(r.start).trim()}–${str(r.end).trim()}`;
  };
  const items = rows.map((r) => {
    const title = one(ctx, draft(r) + str(r.title));
    return { head: [r.phase_row === true || r.phase_row === 'true' ? ctx.bold(title) : title, one(ctx, statusText(r.status)), one(ctx, when(r))].filter(Boolean).join(' — ') };
  });
  return paras(scale.length ? ctx.line(scale.join(' · ')) : '', ctx.list(items));
}

const statusLegend = (_b, ctx) => ctx.list(STATUS_ROLES.map(([, label, meaning]) => ({ head: `${label}: ${meaning}` })));

export const appHandlers = {
  'chat-tool-diff': chatToolDiff,
  'chat-todo': chatTodo,
  'chat-thinking': chatThinking,
  'chat-approval': chatApproval,
  'chat-question': chatQuestion,
  'chat-plan': chatPlan,
  form,
  questionnaire: form,
  ...fieldHandlers,
  equation,
  'task-board': taskBoard,
  tasks,
  'task-list': tasks,
  'task-detail': taskDetail,
  roadmap,
  'status-legend': statusLegend,
};
