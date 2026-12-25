// SPDX-License-Identifier: Apache-2.0
// `import book.xlsx -o book.json`: an Excel workbook's sheet as a doc with one table, built by
// csv-read.js's gridTable as a CSV import's is. zip.js unzips it with its inflate caps; every scan of
// its XML and every cell of the table draws from the import's work meter (meterFor), and stops when it
// is spent. A cell is its cached value: a formula is never evaluated, and nothing but the file is read.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor } from '@portable-doc/text';
import { gridTable } from './csv-read.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, sameFile, writeWords } from './shared.js';
import { clip, shown } from './words.js';
import { placeUnits, unitOf } from './xlsx-units.js';
import { unzip } from './zip.js';

export const isXlsx = (file) => typeof file === 'string' && /\.xlsx$/i.test(file);

// What a cell costs the meter beyond its bytes (import-work.js CELL_WORK), and what any tag does.
const CELL = 64;
const TAG_WORK = 16;
const MAX_ROW = 1_048_576;
const MAX_COL = 16_384;
// How many sheets or columns one notice names, each name clipped (Excel's own cap for a sheet's is 31 characters); the rest are counted.
const MAX_NAMED = 500;
// The tags read, prefix dropped. [^<>]* never scans past the next <, so one pass over a part is linear.
const TAG = /<(\/?)(?:[\w.-]+:)?(sheet|Relationship|workbookPr|numFmt|cellXfs|xf|si|row|c|v|t|is|rPh|mergeCell)\b([^<>]*?)(\/?)>/g;
const ATTR = /(?<![\w:.-])([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = (n) => (n <= 0x10ffff ? String.fromCodePoint(n) : '�');
const decode = (s) =>
  s.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g, (_, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name])).replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
// A tag's attributes by name without prefix (r:id as id).
const attrsOf = (s) => Object.fromEntries([...s.matchAll(ATTR)].map(([, k, d, q]) => [k.slice(k.indexOf(':') + 1), decode(d ?? q)]));

/** Each tag of `text` as { close, name, a, self, at, end }, its bytes since the last tag, TAG_WORK and CELL for a cell spent on `meter` first; none once the meter is over. */
function* tags(text, meter) {
  let last = 0;
  for (const m of text.matchAll(TAG)) {
    if (!meter.spend(m.index + m[0].length - last + TAG_WORK + (m[2] === 'c' ? CELL : 0))) return;
    last = m.index + m[0].length;
    yield { close: m[1] === '/', name: m[2], a: m[3], self: m[4] === '/', at: m.index, end: last };
  }
}

// A reader of the tags `tags` yields from part `text`: the words inside each <v>, and each <t> not under <rPh> (a reading aid), go to `take(name, words)`.
function texts(text, take) {
  let open = null;
  let aside = false;
  return (t) => {
    if (t.name === 'rPh') aside = !t.close && !t.self;
    else if ((t.name === 't' || t.name === 'v') && !t.close) open = t.self ? null : t.end;
    else if ((t.name === 't' || t.name === 'v') && open !== null) {
      if (!aside || t.name === 'v') take(t.name, decode(text.slice(open, t.at)));
      open = null;
    }
  };
}

const BUILT_IN = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 14: 'yyyy-mm-dd', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy-mm-dd h:mm', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0' };
// A time format with its separators taken out: hours (in all when in brackets), minutes, seconds; or minutes and seconds.
const TIME = /^(?:(\[h+\]|hh?)(?:mm?)?(ss?)?|(\[m+\]|mm?)(ss?))$/i;

// Whether number format `code` picks its section by a condition ([<1]); one in quotes is only words.
const conditional = (code) => /\[\s*[<>=]/.test(code.replace(/"[^"]*"|\\./g, ''));
const AM_PM = /am\/pm|a\/p/i;
// The places of a format's seconds, at most the three Excel has.
const secondPlaces = (bare) => Math.min(3, /s\.(0+)/i.exec(bare)?.[1].length ?? 0);

/** How number format `code` writes a value, { kind, places } with kind fixed, percent, date, datetime (whose hours and minutes are always written, its seconds when `seconds`) or time (timeKind); null for the raw number. */
function formatKind(code) {
  if (typeof code !== 'string' || code.length > 255) return null; // Excel's own cap
  const bare = code.split(';')[0].replace(/"[^"]*"|\\.|\[(?!(?:h+|m+|s+)\])[^[\]]*\]|_.|\*./gi, '').trim();
  const fixed = /^(?:#,##)?0+(?:\.(0+))?(%?)$/.exec(bare);
  if (fixed) return { kind: fixed[2] ? 'percent' : 'fixed', places: Math.min(20, fixed[1]?.length ?? 0) };
  // A condition is not followed: such a format is read without AM/PM, [h], seconds or their places.
  const picks = conditional(code);
  const date = picks ? bare.replace(/\[[^\]]*\]/g, '') : bare.replace(AM_PM, '').replace(/(s)\.0+/i, '$1');
  if (/[dy]/i.test(date) && /^[dmyhs[\]\s\-/.,:]+$/i.test(date)) {
    if (!(picks ? /h/i : /[hs[]|am\/pm|a\/p/i).test(picks ? date : bare)) return { kind: 'date' };
    return { kind: 'datetime', seconds: !picks && /s/i.test(date), places: picks ? 0 : secondPlaces(bare) };
  }
  return timeKind(code);
}

/** Time format `code` as { kind: 'time', hours, seconds, total, places }: whether it writes hours and seconds, whether its first unit counts on past a day or an hour ([h], [mm]), and the places of its seconds; null for no time, and for a format that picks its section by a condition ([<1]), which this does not follow. */
function timeKind(code) {
  if (conditional(code)) return null;
  const bare = code.split(';')[0].replace(/"[^"]*"|\\.|\[(?!(?:h+|m+)\])[^[\]]*\]|_.|\*./gi, '').replace(AM_PM, '');
  const places = secondPlaces(bare);
  const m = TIME.exec(bare.replace(/(s)\.0+/i, '$1').replace(/[\s\-/.,:]/g, ''));
  return m && { kind: 'time', hours: m[1] !== undefined, seconds: (m[2] ?? m[4]) !== undefined, total: (m[1] ?? m[3]).startsWith('['), places };
}

/** Days `n` as time format `f` writes them: 13:30 or 13:30:15 on a 24-hour clock, 36:00 in all, 05:30 for minutes and seconds. What is smaller than the last unit written is cut, not rounded up, so nothing reaches 24:00 or 23:60. */
function timeText(n, f) {
  const two = (x) => String(x).padStart(2, '0');
  const ms = Math.round(n * 86_400_000);
  const s = Math.floor(ms / 1000);
  const minutes = Math.floor(s / 60);
  const first = f.hours ? Math.floor(minutes / 60) : minutes;
  const lead = f.total ? `${first}` : two(first % (f.hours ? 24 : 60));
  const fraction = f.places ? `.${String(ms % 1000).padStart(3, '0').slice(0, f.places)}` : '';
  return `${lead}${f.hours ? `:${two(minutes % 60)}` : ''}${f.seconds ? `:${two(s % 60)}${fraction}` : ''}`;
}

/** A cached number `v` as its format writes it: fixed places, a percent, an ISO date (and time), a time; else, or for a date or time out of range, the raw number. */
function numberText(v, format, date1904) {
  const n = Number(v);
  if (v.trim() === '' || !Number.isFinite(n)) return v.trim();
  if (!format) return `${n}`;
  if (format.kind === 'fixed') return n.toFixed(format.places);
  if (format.kind === 'percent') return `${(n * 100).toFixed(format.places)}%`;
  if (format.kind === 'time') return n < 0 || n > 2_958_465 ? `${n}` : timeText(n, format);
  // Serials before 1 March 1900 carry Excel's leap-day slip; past 9999 is no ISO year.
  if (n < (date1904 ? 0 : 61) || n > 2_958_465) return `${n}`;
  const iso = new Date(Math.round((n - 25_569 + (date1904 ? 1462 : 0)) * 86_400_000)).toISOString();
  if (format.kind === 'date') return iso.slice(0, 10);
  const end = !format.seconds ? 16 : format.places ? 20 + format.places : 19; // of 2026-12-25T13:30:15.250Z
  return `${iso.slice(0, 10)} ${iso.slice(11, end)}`;
}

// A cell reference such as B12 as { row, col }, or null.
function cellRef(ref) {
  const m = /^\$?([A-Z]{1,3})\$?(\d{1,7})$/.exec(ref ?? '');
  const col = m ? [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) : 0;
  return m && col <= MAX_COL && Number(m[2]) >= 1 && Number(m[2]) <= MAX_ROW ? { row: Number(m[2]), col } : null;
}

/** A sheet part's filled cells [{ row, col, text, unit }] (unit as unitOf gives it, for a number) and its merged ranges [[top, left, bottom, right]]; cached values only, a formula's <f> never read. */
function readSheet(xml, ctx, meter) {
  const cells = [];
  const merges = [];
  let row = 0;
  let col = 0;
  let cell = null;
  const take = texts(xml, (name, s) => {
    if (cell && name === 'v') cell.v = s;
    else if (cell) cell.inline += s;
  });
  for (const t of tags(xml, meter)) {
    if (t.name === 'row' && !t.close) {
      const r = Number(attrsOf(t.a).r);
      row = Number.isInteger(r) && r >= 1 && r <= MAX_ROW ? r : Math.min(row + 1, MAX_ROW);
      col = 0;
    } else if (t.name === 'c' && !t.close) {
      const a = attrsOf(t.a);
      const at = cellRef(a.r) ?? { row: Math.max(row, 1), col: Math.min(col + 1, MAX_COL) };
      ({ row, col } = at);
      cell = t.self ? null : { ...at, type: a.t ?? 'n', style: Number(a.s ?? 0), v: undefined, inline: '' };
    } else if (t.name === 'c' && cell) {
      const text = cellText(cell, ctx);
      if (text !== '') cells.push({ row: cell.row, col: cell.col, text, unit: isNumber(cell) ? ctx.units[cell.style] : null });
      cell = null;
    } else if (t.name === 'mergeCell' && !t.close) {
      const [from, to] = (attrsOf(t.a).ref ?? '').split(':').map(cellRef);
      if (from && to) merges.push([Math.min(from.row, to.row), Math.min(from.col, to.col), Math.max(from.row, to.row), Math.max(from.col, to.col)]);
    } else take(t);
  }
  return { cells, merges };
}

// A cell's text: a shared or inline string, a boolean as TRUE or FALSE, a number as its format writes it, else (a formula's cached text, an error, an ISO date) its value as written.
function cellText(c, ctx) {
  if (c.type === 's') return ctx.strings[Number(c.v)] ?? '';
  if (c.type === 'inlineStr') return c.inline;
  if (c.v === undefined) return '';
  if (c.type === 'b') return c.v.trim() === '1' ? 'TRUE' : 'FALSE';
  if (c.type === 'n') return numberText(c.v, ctx.formats[c.style] ?? null, ctx.date1904);
  return c.v;
}

const isNumber = (c) => c.type === 'n' && c.v.trim() !== '' && Number.isFinite(Number(c.v));
const EMPTY = { text: '', unit: null };

/** `cells` as a grid of their used range, its rows charged to `meter` first (rows past it cut), each merged range spread from its first cell: { grid, spread, cut }. */
function sheetGrid({ cells, merges }, meter) {
  if (!cells.length) return { grid: [], spread: 0, cut: false };
  const [top, left, bottom, right] = cells.reduce(([t, l, b, r], c) => [Math.min(t, c.row), Math.min(l, c.col), Math.max(b, c.row), Math.max(r, c.col)], [MAX_ROW, MAX_COL, 1, 1]);
  const width = right - left + 1;
  const rows = Math.min(bottom - top + 1, Math.max(0, Math.floor((meter.limits.budget - meter.spent) / (width * CELL))));
  meter.spend(rows * width * CELL);
  const grid = Array.from({ length: rows }, () => Array(width).fill(EMPTY));
  for (const c of cells) if (c.row - top < rows) grid[c.row - top][c.col - left] = c;
  let spread = 0;
  for (const [t, l, b, r] of merges) {
    const [y0, x0, y1, x1] = [Math.max(t - top, 0), Math.max(l - left, 0), Math.min(b - top, rows - 1), Math.min(r - left, width - 1)];
    const value = grid[t - top]?.[l - left];
    if (!value?.text || y1 < y0 || x1 < x0 || !meter.spend((y1 - y0 + 1) * (x1 - x0 + 1))) continue;
    spread++;
    for (const line of grid.slice(y0, y1 + 1)) line.fill(value, x0, x1 + 1);
  }
  return { grid, spread, cut: rows < bottom - top + 1 };
}

// `names` as a notice lists them: each clipped and in quotes, up to MAX_NAMED, the rest counted.
function listed(names) {
  const named = names.slice(0, MAX_NAMED).map((name) => `"${clip(shown(name))}"`);
  return [...named, ...(names.length > MAX_NAMED ? [`and ${names.length - MAX_NAMED} more`] : [])].join(', ');
}

// The notice that sheets `names` did not come in, each named, and `why` or the way to get them.
function leftOut(names, why) {
  return { code: 'xlsx_sheets_left_out', path: '/blocks', count: names.length, fix: `${names.length} sheet${names.length === 1 ? '' : 's'} left out: ${listed(names)}; ${why}` };
}

/**
 * Workbook `bytes` as { doc, notices } or { error }, or { sheets } (their names) when `sheet` names none:
 * the first sheet, the one named `sheet`, or with `all` every sheet under an h2 of its name, each one table
 * whose first row is its head (none with `head` false). Unless `sheet` chose one, every sheet that did not come in
 * is named in an xlsx_sheets_left_out notice; a chart sheet, which has no cells, is named even when chosen.
 * The doc's title is `stem`, and the sheet's name with one.
 */
export function readXlsx(bytes, { stem = 'book', sheet, all = false, head = true, limits } = {}) {
  let files;
  try {
    files = new Map(unzip(bytes).map((e) => [e.name, e.data]));
  } catch (error) {
    return { error: error.message };
  }
  if (!files.has('xl/workbook.xml')) return { error: 'not an Excel workbook: it has no xl/workbook.xml' };
  const meter = meterFor(limits);
  const part = (name) => files.get(name)?.toString('utf8') ?? '';
  const rels = new Map();
  const sheets = [];
  const unread = []; // The names of sheets with no cells to read: a chart or dialog sheet, or one the workbook gives no part.
  const ctx = { strings: [], formats: [], units: [], date1904: false };
  const codes = { ...BUILT_IN };
  let xfs = false;
  for (const t of tags(part('xl/_rels/workbook.xml.rels'), meter)) if (t.name === 'Relationship') rels.set(attrsOf(t.a).Id, attrsOf(t.a));
  for (const t of tags(part('xl/workbook.xml'), meter)) {
    const a = attrsOf(t.a);
    const { Target: target, Type: type = '' } = rels.get(a.id) ?? {};
    if (t.name === 'workbookPr') ctx.date1904 = a.date1904 === '1' || a.date1904 === 'true';
    else if (t.name === 'sheet' && !t.close && target) sheets.push({ name: a.name ?? '', file: path.posix.normalize(target.startsWith('/') ? target.slice(1) : `xl/${target}`), noCells: /\/(?:chart|dialog)sheet$/.test(type) });
    else if (t.name === 'sheet' && !t.close && sheet === undefined) unread.push(a.name ?? '');
  }
  if (sheet !== undefined && !sheets.some((s) => s.name === sheet)) return { sheets: sheets.map((s) => s.name) };
  const chosen = all ? sheets : sheets.filter((s) => (sheet === undefined ? s === sheets[0] : s.name === sheet));
  if (!chosen.length) return { error: 'the workbook has no sheet' };
  for (const t of tags(part('xl/styles.xml'), meter)) {
    if (t.name === 'cellXfs') xfs = !t.close && !t.self;
    else if (t.name === 'numFmt' && !t.close) codes[attrsOf(t.a).numFmtId] = attrsOf(t.a).formatCode;
    else if (t.name === 'xf' && xfs && !t.close) {
      const code = codes[attrsOf(t.a).numFmtId ?? '0'];
      ctx.formats.push(formatKind(code));
      ctx.units.push(unitOf(code));
    }
  }
  const sst = part('xl/sharedStrings.xml');
  let string = '';
  const take = texts(sst, (_, s) => (string += s));
  for (const t of tags(sst, meter)) {
    if (t.name === 'si' && !t.close) string = '';
    if (t.name === 'si' && (t.close || t.self)) ctx.strings.push(string);
    else take(t);
  }
  const blocks = [];
  const notices = [];
  let taken = 0;
  for (const s of chosen) {
    if (!files.has(s.file)) return { error: 'a sheet the workbook lists is not in the file' };
    const { grid, spread, cut } = sheetGrid(readSheet(part(s.file), ctx, meter), meter);
    if (all) blocks.push({ type: 'heading', level: 2, content: [{ type: 'text', value: s.name }] });
    const at = `/blocks/${blocks.length}`;
    const { texts, named } = placeUnits(grid, head);
    blocks.push(gridTable(texts, head));
    taken++;
    if (s.noCells) unread.push(s.name);
    if (spread) notices.push({ code: 'xlsx_merged_spread', path: at, count: spread, fix: `${spread} merged range${spread === 1 ? '' : 's'} in ${s.name}: each cell of a range holds its first cell's value` });
    if (named.length) notices.push({ code: 'xlsx_units_in_head', path: at, count: named.length, fix: `${named.length} column${named.length === 1 ? ' has its' : 's have their'} unit in the name in ${clip(shown(s.name))}: ${listed(named)}` });
    if (cut || meter.over) notices.push({ code: meter.limits.notice, rule: 'budget', path: at, fix: `${s.name} passed the import's work budget: the rest of the workbook was left out; split it` });
    if (cut || meter.over) break;
  }
  const readable = []; // The names of the other sheets that did not come in: --sheet can.
  if (sheet === undefined) for (const s of sheets.slice(taken)) (s.noCells || !files.has(s.file) ? unread : readable).push(s.name);
  if (readable.length) notices.push(leftOut(readable, `portable-doc import --sheet <name> brings one in${all ? '' : ', --all-sheets every one'}`));
  if (unread.length) notices.push(leftOut(unread, 'no cells to read there'));
  const doc = importMeta({ title: all ? stem : `${stem}: ${chosen[0].name}`, blocks });
  return { doc, notices };
}

/** `import book.xlsx [-o doc.json]`: the doc on stdout or to -o; 0, 2 for a file that cannot be read or written, a usage error for an unknown --sheet. */
export function runXlsx(file, output, opts, io) {
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read an Excel file`);
  if (opts.sheet !== undefined && opts.allSheets) throw new UsageError('--sheet and --all-sheets do not go together');
  if (output !== undefined && sameFile(file, output)) throw new UsageError('-o would overwrite the input file');
  const fail = (said, error, extra = {}) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...extra, error }));
    else io.stderr(`${said}: ${error.message}\n`);
    return 2;
  };
  let got;
  try {
    got = readXlsx(fs.readFileSync(file), { stem: path.basename(file, path.extname(file)), sheet: opts.sheet, all: opts.allSheets, head: !opts.noHead });
  } catch (error) {
    return fail(shown(file), { kind: 'read', message: readWords(error) });
  }
  if (got.sheets) throw new UsageError(`no sheet named ${shown(opts.sheet)}; the workbook's sheets: ${got.sheets.map(shown).join(', ')}`);
  if (got.error) return fail(shown(file), { kind: 'read', message: got.error });
  const { doc, notices } = opts.ids ? withIds(got.doc, got.notices) : got;
  if (output !== undefined) {
    try {
      fs.writeFileSync(output, jsonText(doc));
    } catch (error) {
      return fail(shown(output), { kind: 'write', message: `cannot write: ${writeWords(error)}` }, { output: shown(output) });
    }
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), ...(output === undefined ? { doc } : { output: shown(output) }), notices }));
  else {
    if (notices.length) io.stderr(notices.map((n) => `${shown(file)}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`).join(''));
    if (output === undefined) io.stdout(jsonText(doc));
  }
  return 0;
}
