// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// `table` block emitter — the JS twin of walk.ex table/3 at style=:article.
// Bare `bp-table` chrome: an opt-in `<thead>` band (`bp-table__th`) plus body
// cells (`bp-table__td`); cells render their inline content through the shared
// inline renderer.
//
// TYPED COLUMNS (opt-in, CONTENT ONLY) — the third leg of the `cols` contract
// already rendered by internal/pdrender/richblocks.go (TUI) and compose.ex +
// walk.ex (Elixir :article). An optional `cols` attr, an index-aligned array of
// {type} maps, tags each column text | num | delta | spark: num/delta get a
// right-align CLASS (`--num`), delta replaces the body with a sign GLYPH plus
// the magnitude, spark replaces it with the ONE sparkline primitive. `cols`
// ABSENT (or an unknown/out-of-range type) ⇒ every column is text ⇒ the emitted
// bytes are identical to a table carrying no spec. Head cells keep the legacy
// body in every column type and inherit alignment only — same as both twins.
// The type set and the delta glyphs are recorded once, for all three engines, in
// api/test/support/fixtures/table-col-types.json; a Barkpark test reads that
// file rather than re-typing it (the guard lives in Barkpark, not here).

import type { RenderCtx } from './chrome'
import { type Block, asList, escapeHtml, isMap, renderCell } from '../inline'
import { sparkSvg } from './dataviz'
import { fieldOf, itemOf, readField } from '../../../text/read-aliases.js'
import { coverSpans, spanAttr, type Span } from './spans'
import { numberText, stringOf } from '../../../text/number-text.js'

type Emit = (block: Block, ctx: RenderCtx) => string

// num and delta share the right-align modifier; spark takes its own.
const COL_MOD: Record<string, string> = { num: '--num', delta: '--num', spark: '--spark' }
// [down, flat, up], indexed by Math.sign(n) + 1.
const DELTA_GLYPHS = ['\u25bc', '-', '\u25b2']

const TABLE_CELL_CAP = 10_000

// More columns than this and a table scrolls sideways in a region of its own: role region, named by
// its caption (else "Table"), focusable so a keyboard can scroll it. Its head row stays at the top
// and, for a head-column table (headCol), its first column stays at the left; CSS only. A narrower
// table is written as before: five, as the synced goldens pin a five-column table's bytes.
const WIDE_COLUMNS = 5
const SCROLL = ' style="overflow:auto;max-height:80vh"'
const PIN_TOP = ' style="position:sticky;top:0;z-index:1;background:var(--paper-bg,Canvas)"'
const PIN_CORNER = ' style="position:sticky;top:0;left:0;z-index:2;background:var(--paper-bg,Canvas)"'
const PIN_LEFT = ' style="position:sticky;left:0;background:var(--paper-bg,Canvas)"'

function recordKeyCount(columns: unknown[]): number {
  if (!columns.length || !columns.every(isMap)) return 0
  const maps = columns as Array<Record<string, unknown>>
  if (maps.every((column) => typeof column.text === 'string')) return 0
  return maps.every((column) => typeof column.key === 'string' && column.key !== '') ? maps.length : 0
}

function spanInt(v: unknown, min: number): number | null {
  const n = typeof v === 'string' && /^[+-]?\d+$/.test(v) ? Number(v) : v
  return Number.isInteger(n) && (n as number) >= min ? (n as number) : null
}

function tableSpans(spans: unknown, nRows: number, nCols: number): Span[] {
  if (!Array.isArray(spans)) return []
  return spans.filter(isMap).flatMap((s): Span[] => {
    const r = spanInt(s.row, 0)
    const c = spanInt(s.col, 0)
    const cs = spanInt(s.colspan, 1) ?? 1
    const rs = spanInt(s.rowspan, 1) ?? 1
    if (r === null || c === null || r >= nRows || c >= nCols || (cs <= 1 && rs <= 1)) return []
    const clipped: Span = [r, c, Math.min(rs, nRows - r), Math.min(cs, nCols - c)]
    return clipped[2] > 1 || clipped[3] > 1 ? [clipped] : []
  })
}

const rowCount = (rows: unknown) => (Array.isArray(rows) ? rows.length : rows == null ? 0 : 1)

const table: Emit = (b, ctx) => {
  // A real `columns` builds the head; `cols`, read in its place, gives only each column's
  // type (columns-from-cols: a column's own type, else the type cols gives at its place).
  const read = readField(b, 'columns')
  const columns = read.name === 'columns' ? asList(read.value) : []
  if (rowCount(b.rows) * recordKeyCount(columns) > TABLE_CELL_CAP)
    return `<span>${escapeHtml(ctx.t('Table too large to show'))}</span>`
  const cols = asList(b.cols)
  const typeAt = (c: unknown) => (isMap(c) && c.type != null ? stringOf(c.type) : undefined)
  const types = Array.from({ length: Math.max(columns.length, cols.length) }, (_, j) => typeAt(columns[j]) ?? typeAt(cols[j]) ?? '')
  const cls = (base: string, i: number) => {
    // Own keys only: a type like 'constructor' is a text column, not Object.prototype's.
    const t = types[i] ?? ''
    const m = Object.hasOwn(COL_MOD, t) ? COL_MOD[t] : undefined
    return m ? `${base} ${base}${m}` : base
  }
  // head is opt-in (`head`, or its old name `header`, through the alias table).
  let head = asList(fieldOf(b, 'head'))
  let body = asList(b.rows)
  if (!head.length && columns.length && columns.every(isMap)) {
    const maps = columns as Array<Record<string, unknown>>
    const keys = maps.map((column) => (typeof column.key === 'string' ? column.key : ''))
    head = maps.map((column, index) => itemOf(column, 'table.columns[]', 'text') ?? keys[index])
    if (keys.every(Boolean)) {
      body = body.map((row) =>
        isMap(row) ? keys.map((key) => row[key] ?? '') : row,
      )
    }
  } else if (
    !head.length &&
    body.length &&
    isMap(body[0]) &&
    (body[0].header || allHeaderCells(rowCells(body[0])))
  ) {
    head = rowCells(body[0])
    body = body.slice(1)
  }

  const rows = body.map(rowCells)
  const wide = rows.reduce((n, row) => Math.max(n, row.length), head.length) > WIDE_COLUMNS
  const pinLeft = wide && b.headCol === true
  const headPin = (i: number) => (!wide ? '' : pinLeft && i === 0 ? PIN_CORNER : PIN_TOP)

  const thead =
    head.length === 0
      ? ''
      : `<thead><tr>${head
          .map(
            (cell, i) =>
              `<th class="${cls('bp-table__th', i)}"${headPin(i)}>${renderCell(cellContent(cell))}</th>`,
          )
          .join('')}</tr></thead>`

  const { anchors, covered } = coverSpans(
    tableSpans(b.spans, rows.length, rows[0]?.length ?? 0),
    rows.map((row) => row.length),
    true,
  )
  const tbody = rows
    .map((cells, r) => {
      const tds = cells
        .map((cell, i) =>
          covered.has(`${numberText(r)},${numberText(i)}`)
            ? ''
            : `<td class="${cls('bp-table__td', i)}"${spanAttr(anchors, r, i)}${pinLeft && i === 0 ? PIN_LEFT : ''}>${typedCell(cell, types[i] ?? '')}</td>`,
        )
        .join('')
      return `<tr>${tds}</tr>`
    })
    .join('')

  const html = `<table role="presentation" class="bp-table">${thead}<tbody>${tbody}</tbody></table>`
  if (!wide) return html
  const caption = typeof b.caption === 'string' ? b.caption.trim() : ''
  const name = escapeHtml(caption || ctx.t('Table'))
  return `<div class="bp-table-scroll" role="region" aria-label="${name}" tabindex="0"${SCROLL}>${html}</div>`
}

// One body cell rendered per its column type. num shares the text BODY (only
// its alignment differs), so a num column stays content-identical to legacy
// text; delta and spark transform the body, and each falls back to the legacy
// body when the cell does not carry the value its type needs.
function typedCell(cell: unknown, type: string): string {
  if (type === 'delta') {
    const n = cellNum(cell)
    // Glyph FIRST, then the magnitude — the direction survives with zero colour.
    if (n !== null) return renderCell(`${DELTA_GLYPHS[Math.sign(n) + 1]} ${numberText(Math.abs(n))}`)
  } else if (type === 'spark' && Array.isArray(cell)) {
    const vals = cell.map(cellNum).filter((n): n is number => n !== null)
    if (vals.length) return sparkSvg(vals, 'bp-table__spark')
  }
  return renderCell(cellContent(cell))
}

// Only a SCALAR cell coerces to a number (mirrors compose.ex table_cell_number/1
// and Go's toFloat, both of which see the raw cell); a {content:…} / node-array
// cell is prose and stays prose. A string must parse WHOLE — a partial parse is
// not a number.
function cellNum(cell: unknown): number | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null
  if (typeof cell !== 'string') return null
  const t = cell.trim()
  const n = Number(t)
  return t !== '' && Number.isFinite(n) ? n : null
}

function rowCells(row: unknown): unknown[] {
  return isMap(row) && Array.isArray(row.cells) ? row.cells : asList(row)
}

function cellContent(cell: unknown): unknown {
  if (!isMap(cell)) return cell
  if (typeof cell.text === 'string') return cell.text
  if (!Array.isArray(cell.content)) return cell
  return cell.content.flatMap((node) =>
    isMap(node) && Array.isArray(node.content) ? node.content : [node],
  )
}

function allHeaderCells(cells: unknown[]): boolean {
  return cells.every((cell) => isMap(cell) && !!cell.header)
}

export const tableEmitters: Record<string, Emit> = { table }
