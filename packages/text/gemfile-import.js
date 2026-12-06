// SPDX-License-Identifier: Apache-2.0
// fromGemfile: a Ruby Gemfile as a dependency doc, read as text: no line is evaluated, Bundler never runs and no
// git or path source is read or fetched. Read: source "url", ruby "x.y" (or ruby file: …), gemspec, gem lines (a
// name, version constraints, then key: value options: require:, platforms:, group:, git:, branch:, tag:, ref:,
// path:, github:, source:; others go in the note), group …, platforms …, source …, git … and path … do … end
// blocks nested to any depth, a call carried on over lines ending in a comma or an open bracket, and # comments
// (the lines right above a gem, or after it on its line: its note). A line with other Ruby (if/unless/case blocks
// and what is inside them, a trailing `if`, variables, method calls, "#{…}") is kept as written in an "Evaluated
// at runtime" list, one notice. Written: the file name as the title; a facts table (sources, Ruby version,
// gemspec); a table per group, the default group first. A URL's user, password or token is left out. Every line
// is charged to the import's work meter (import-work.js) before it is read, each block's groups as they are
// joined, every table before it is written. The Ruby words are read by brewfile-import.js's tokenizer.

import { call, hidden, tokens } from './brewfile-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The work of one line over its length. */
export const LINE_WORK = 8;
/** The notice for lines kept as runtime code (one per file). */
export const RUNTIME = 'gemfile_runtime';
const CUT = "The rest of this Gemfile was not read: the import's work budget ran out.";
const OPENS = /^\s*(?:if|unless|case|while|until|begin|def|class|module|for)\b|\bdo\s*(?:\|[^|]*\|)?\s*(?:#[^"']*)?$/;
const DO = /^(.*?)\s+do\s*(?:#.*)?$/;
const BLOCKS = new Set(['group', 'platforms', 'platform', 'source', 'git', 'path']);
const LINES = new Set(['gem', 'source', 'ruby', 'gemspec']);
const WHERE = ['git', 'github', 'path', 'source'];
const REFS = ['branch', 'tag', 'ref'];
const KNOWN = new Set(['require', 'platforms', 'platform', 'group', 'groups', ...WHERE, ...REFS]);
const HEAD = ['Gem', 'Constraint', 'Platforms', 'Require', 'Source', 'Note'];

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const is = (tk, kind, value) => tk?.[0] === kind && (value === undefined || tk[1] === value);
const optsText = (opts) => opts.map(([k, v]) => `${k}: ${v.text}`).join('; ');
// tokens() of `s`, a %i[ ] or %w[ ] word list read as an array of strings first (Rails writes platforms so).
const PCT = /%[iw]\[([\w\s.-]*)\]/g;
const read = (s) => tokens(s.replace(PCT, (_, list) => `[${list.trim().split(/\s+/).filter(Boolean).map((w) => `"${w}"`).join(', ')}]`));
// A call with no leading string: its words as `more` (symbols, strings) and its options.
const bare = (tk) => call([['s', ''], ['p', ','], ...tk]);

// A URL as text, a link when it is http(s) and safe, its user, password or token left out.
function urlNodes(raw) {
  const [url, gone] = hidden(raw);
  const href = /^https?:\/\//i.test(url) ? safeUrl(url) : null;
  return [...(href ? [{ type: 'link', href, children: t(url) }] : t(flat(url))), ...(gone ? t(' (credentials hidden)') : [])];
}

/**
 * A Gemfile as { doc, notices }, by the rules above; `title` the doc's title (the file name, else "Gemfile").
 * `limits` are the import's limits or its meter. Never throws, runs nothing, reads no file and fetches nothing.
 */
export function fromGemfile(source, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '');
  const sources = [];
  const groups = new Map([['', []]]);
  const runtime = [];
  const notices = [];
  const frames = [{ groups: [], platforms: [], where: null }];
  let ruby = '';
  let gemspec = null;
  let note = [];
  let block = 0;
  let open = null;
  let stop = null;
  let runtimeAt = 0;

  const keep = (lines, line) => {
    runtimeAt ||= line;
    for (const l of lines) runtime.push(l);
  };
  // `base` with each of `names` added once; its work charged first (past the budget, `base` as it is).
  const join = (base, names) => {
    if (!meter.spend(base.length * (names.length + 1))) return base;
    const out = [...base];
    for (const n of names) if (!out.includes(n)) out.push(n);
    return out;
  };
  const names = (...texts) => texts.filter(Boolean).join(', ').split(', ');
  const where = (key, value, opts) => ({ key, value, ref: opts.filter(([k]) => REFS.includes(k)).map(([k, v]) => `${k}: ${v.text}`).join(', ') });

  function finish(o) {
    const got = o.kind === 'ruby' || o.kind === 'gemspec' ? (call(o.tk) ?? bare(o.tk)) : call(o.tk);
    if (!got || got.more.some((v) => v.kind === '{') || (o.kind !== 'gem' && got.more.length) || (o.kind === 'source' && got.opts.length)) return keep(o.lines, o.line);
    if (o.kind === 'source') return void sources.push(got.name);
    if (o.kind === 'ruby') return void (ruby = [got.name, optsText(got.opts)].filter(Boolean).join('; '));
    if (o.kind === 'gemspec') return void (gemspec = [got.name, optsText(got.opts)].filter(Boolean).join('; '));
    const opt = new Map(got.opts.map(([k, v]) => [k, v.text]));
    const frame = frames.at(-1);
    const own = names(opt.get('group'), opt.get('groups'));
    const plats = names(opt.get('platforms'), opt.get('platform'));
    const key = WHERE.find((k) => opt.has(k));
    const gs = own[0] ? join(frame.groups, own) : frame.groups;
    const row = {
      name: got.name,
      constraint: got.more.map((v) => v.text).join(', '),
      platforms: (plats[0] ? join(frame.platforms, plats) : frame.platforms).join(', '),
      require: opt.get('require') ?? '',
      where: key ? where(key, opt.get(key), got.opts) : frame.where,
      note: [optsText(got.opts.filter(([k]) => !KNOWN.has(k))), o.trail.join(' ') || o.note].filter(Boolean).join('; '),
    };
    const group = gs.join(', ');
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(row);
  }

  // A `… do` line this reads as a block: the frame it opens, or null.
  function frameOf(word, head) {
    const tk = read(head.slice(word.length));
    if (!tk || tk.some((k) => k[0] === '#')) return null;
    const frame = frames.at(-1);
    if (word === 'group' || word.startsWith('platform')) {
      const got = bare(tk);
      if (!got?.more.length || got.more.some((v) => !'sy'.includes(v.kind))) return null;
      const list = got.more.map((v) => v.text);
      return word === 'group' ? { ...frame, groups: join(frame.groups, list) } : { ...frame, platforms: join(frame.platforms, list) };
    }
    const got = call(tk);
    if (!got || got.more.length) return null;
    if (word === 'source') sources.push(got.name);
    return { ...frame, where: where(word, got.name, got.opts) };
  }

  let lineNo = 0;
  for (let at = 0; at <= src.length; ) {
    const nl = src.indexOf('\n', at);
    const end = nl === -1 ? src.length : nl;
    lineNo++;
    if (!meter.spend(LINE_WORK + end - at)) {
      stop = lineNo;
      break;
    }
    const line = src.slice(at, end).replace(/\r$/, '');
    at = end + 1;
    const text = line.trim();
    if (open) {
      const tk = read(line);
      if (!tk) {
        keep([...open.lines, line], open.line);
        open = null;
        note = [];
      } else {
        open.lines.push(line);
        if (is(tk.at(-1), '#')) open.trail.push(tk.pop()[1]);
        for (const k of tk) open.tk.push(k);
        for (const [k, v] of tk) if (k === 'p') open.depth += '[{'.includes(v) ? 1 : ']}'.includes(v) ? -1 : 0;
        if (open.depth <= 0 && !is(open.tk.at(-1), 'p', ',') && !is(open.tk.at(-1), 'p', '=>')) finish(open), (open = null), (note = []);
      }
      continue;
    }
    if (!text) {
      note = [];
      continue;
    }
    if (block) {
      if (OPENS.test(line)) block++;
      else if (/^end\b/.test(text)) block--;
      keep([line], lineNo);
      continue;
    }
    if (text.startsWith('#')) {
      note.push(text.replace(/^#+\s?/, '').trim());
      continue;
    }
    const above = note.join(' ');
    note = [];
    if (/^end\s*(?:#.*)?$/.test(text) && frames.length > 1) {
      frames.pop();
      continue;
    }
    const word = /^([a-z_]+)(?=[\s"']|$)/.exec(text)?.[1];
    const head = BLOCKS.has(word) ? DO.exec(text)?.[1] : undefined;
    const frame = head === undefined ? null : frameOf(word, head);
    if (frame) {
      frames.push(frame);
      continue;
    }
    // A line tokens() reads has no `do` or `if` outside its strings and comment.
    const tk = LINES.has(word) && read(text.slice(word.length));
    if (!tk) {
      if (OPENS.test(line)) block = 1;
      keep([line], lineNo);
      continue;
    }
    const o = { kind: word, tk, lines: [line], trail: [], note: above, line: lineNo, depth: 0 };
    if (is(tk.at(-1), '#')) o.trail.push(tk.pop()[1]);
    for (const [k, v] of tk) if (k === 'p') o.depth += '[{'.includes(v) ? 1 : ']}'.includes(v) ? -1 : 0;
    if (o.depth > 0 || is(tk.at(-1), 'p', ',') || is(tk.at(-1), 'p', '=>')) open = o;
    else finish(o);
  }
  if (open && stop === null) keep(open.lines, open.line);

  // Written. What was read before a cut is kept: its lines are charged already.
  const readOver = meter.over;
  const pay = (n) => readOver || meter.spend(n);
  const blocks = [];
  let cut = false;
  const facts = [];
  if (sources.length) facts.push(['Sources', sources.flatMap((s, i) => [...(i ? t(', ') : []), ...urlNodes(s)])]);
  if (ruby) facts.push(['Ruby version', t(flat(ruby))]);
  if (gemspec !== null) facts.push(['Gemspec', t(gemspec ? `yes (${flat(gemspec)})` : 'yes')]);
  if (facts.length) {
    if (!pay(sources.reduce((n, s) => n + s.length + CELL_WORK, ruby.length + (gemspec?.length ?? 0) + CELL_WORK * 8))) cut = true;
    else blocks.push({ type: 'table', head: [t('Fact'), t('Value')], rows: facts.map(([k, v]) => [t(k), v]) });
  }
  const cell = (s) => t(flat(s));
  const whereCell = (w) => (w ? [...t(`${w.key}: `), ...(w.key === 'git' || w.key === 'source' ? urlNodes(w.value) : cell(w.value)), ...t(w.ref ? ` (${w.ref})` : '')] : []);
  for (const [group, rows] of groups) {
    if (cut || !rows.length) continue;
    const size = rows.reduce((n, r) => n + r.name.length + r.constraint.length + r.platforms.length + r.note.length + (r.where?.value.length ?? 0), group.length);
    if (!pay(size + CELL_WORK * (1 + rows.length) * HEAD.length)) {
      cut = true;
      continue;
    }
    blocks.push({ type: 'heading', level: 2, content: t(group ? `Group: ${flat(group)}` : 'Gems') });
    const row = (r) => [code(r.name), cell(r.constraint), cell(r.platforms), cell(r.require), whereCell(r.where), cell(r.note)];
    blocks.push({ type: 'table', head: HEAD.map((h) => t(h)), rows: rows.map(row) });
  }
  if (runtime.length && !cut) {
    if (!pay(CELL_WORK * runtime.length + runtime.reduce((n, l) => n + l.length, 0))) cut = true;
    else {
      blocks.push(
        { type: 'heading', level: 2, content: t('Evaluated at runtime') },
        para('These lines use Ruby beyond the Gemfile words. They were not run, so the gems they would add are not in the tables above.'),
        { type: 'list', ordered: false, items: runtime.map((l) => ({ content: code(l.trim()) })) },
      );
      notices.push({ code: RUNTIME, path: `/blocks/${blocks.length - 1}`, line: runtimeAt, fix: `${runtime.length === 1 ? 'One line uses' : `${runtime.length} lines use`} Ruby beyond the Gemfile words; listed under "Evaluated at runtime", never run` });
    }
  }
  if (stop !== null || cut) {
    blocks.push(para(CUT));
    const total = src.split('\n').length;
    const from = stop ?? 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, from, total - from + 1));
  }
  return { doc: importMeta({ title: title || 'Gemfile', blocks }), notices };
}
