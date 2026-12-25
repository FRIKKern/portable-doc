// SPDX-License-Identifier: Apache-2.0
// The unit an Excel number format shows beside a number (0.00" kg", $0.00, [$kr-414] 0), for xlsx-import.js, and
// only when it is on the list below and nothing else is in the format; any other format has none here. The unit
// goes in a column's name when all its cells share it, else beside each number. The number is never changed.

// Money, before or after the number.
const CURRENCIES = ['$', '€', '£', '¥', 'kr', 'kr.', 'NOK', 'SEK', 'DKK', 'EUR', 'USD', 'GBP', 'CHF', 'JPY'];
// Length, weight, volume, area and pieces, only after the number. Not m, also minutes and millions, nor t, also hours: no time is a unit here.
const MEASURES = ['mm', 'cm', 'km', 'ft', 'mg', 'g', 'kg', 'lb', 'ml', 'cl', 'dl', 'l', 'm2', 'm²', 'm3', 'm³', 'stk', 'pcs'];

// A format's pieces: "words", \x or [$kr-414]; room (_x, * ); red; the number; a sign that may stand bare; anything else, which refuses the format.
const PIECE = /"([^"]*)"|\\(.)|\[\$([^[\]-]+)(?:-(?:[\dA-F]{1,4}|[a-z]{2}-[A-Z]{2}|x-euro\d?))?\]|(_[-() ]|\* )|(\[Red\])|([0#?](?:,?[0#?])*(?:\.[0#?]+)?)|([-() $€£¥])|(;)|./gsu;
// What stands for each in a format's shape; a format with a control character of its own is refused.
const [ROOM, RED, NUMBER, PART, OTHER] = '\x01\x02\x03\x04\x05';
const anyOf = (words) => words.map((w) => w.replace(/[.$]/g, '\\$&')).join('|');
const GAP = String.raw`(${ROOM}*[ \u00a0\u202f]?${ROOM}*)`;
const BEFORE = new RegExp(`^${ROOM}*(${anyOf(CURRENCIES)})${GAP}${NUMBER}${ROOM}*$`, 'u');
const AFTER = new RegExp(`^${ROOM}*${NUMBER}${GAP}(${anyOf([...CURRENCIES, ...MEASURES])})${ROOM}*$`, 'u');

// One part's unit, { name, before, after }, or null.
function partUnit(shape) {
  const gap = (s) => (s ? ' ' : '');
  const b = BEFORE.exec(shape);
  if (b) return { name: b[1], before: b[1] + gap(b[2]), after: '' };
  const a = AFTER.exec(shape);
  return a && { name: a[2], before: '', after: gap(a[1]) + a[2] };
}

// The part for numbers below zero without its red and its minus or brackets, and the one for zero with its dash as the number.
const MINUS = new RegExp(`^(${ROOM}*)-|-(?=${ROOM}*${NUMBER})`, 'u');
const BRACKETS = new RegExp(String.raw`\((${NUMBER})\)|^(${ROOM}*)\((.+)\)(?=${ROOM}*$)`, 'u');
const below = (shape) => {
  const bare = shape.replace(RED, '');
  return bare.includes('-') ? bare.replace(MINUS, '$1') : bare.replace(BRACKETS, '$1$2$3');
};
const atZero = (shape) => shape.replace(new RegExp(`-${NUMBER}?`, 'u'), NUMBER);

/** The unit number format `code` shows beside every number, { name, before, after }; null for none, one not listed, or a format with anything else in it. */
export function unitOf(code) {
  if (typeof code !== 'string' || code.length > 255 || /\p{Cc}/u.test(code)) return null; // 255: Excel's own cap
  const shape = code.replace(PIECE, (_, quoted, escaped, money, room, red, number, sign, part) => quoted ?? escaped ?? money ?? sign ?? ((room && ROOM) || (red && RED) || (number && NUMBER) || (part && PART) || OTHER));
  // A fourth part is for text.
  const [above, minus, zero, ...text] = shape.split(PART);
  const unit = partUnit(above);
  const same = (u) => u && u.before === unit.before && u.after === unit.after;
  const all = unit && text.length < 2 && (minus === undefined || same(partUnit(below(minus)))) && (zero === undefined || same(partUnit(atZero(zero))));
  return all ? unit : null;
}

// Whether column name `head` has `unit` as a word of its own, kg and its like also as KG or Kg; one letter only in brackets, after a comma or after "in".
function names(head, unit) {
  const word = anyOf([unit.replace(/\.$/, '')]);
  const spelled = unit.startsWith('k') ? `${word}|${word.toUpperCase()}|K${word.slice(1)}` : word;
  const before = /^\p{L}$/u.test(unit) ? String.raw`(?:[(（\[,;]\s*|\s(?:in|i)\s+)` : String.raw`(?:^|[\s(（\[,;:：])`;
  return new RegExp(String.raw`${before}(?:${spelled})(?=\.?(?:$|[\s)）\],;:]))`, 'u').test(head);
}

// A cell's number with its unit beside it as the sheet has it, a minus first: -$12.5, 12.50 kg.
const beside = ({ text, unit }) => text.replace(/^(-?)(.*)$/s, (_, minus, number) => `${minus}${unit.before}${number}${unit.after}`);

/**
 * `grid`, of cells { text, unit } (unit as unitOf gives it), as a grid of texts, { texts, named }: with `head`, a unit
 * that every filled cell of a column has is added to the column's name, "Weight (kg)", unless the name has it, and
 * `named` holds the new names; every other unit is written beside its number.
 */
export function placeUnits(grid, head) {
  const texts = grid.map((row) => row.map((c) => (c.unit ? beside(c) : c.text)));
  const named = [];
  const [top = [], ...rows] = head ? grid : [];
  for (let j = 0; j < top.length; j++) {
    const unit = rows.find((r) => r[j].text !== '')?.[j].unit?.name;
    if (!unit || !rows.every(({ [j]: c }) => c.text === '' || c.unit?.name === unit)) continue;
    for (let i = 0; i < rows.length; i++) texts[i + 1][j] = rows[i][j].text;
    const name = texts[0][j].trimEnd();
    if (names(name, unit)) continue;
    texts[0][j] = `${name && `${name} `}(${unit})`;
    named.push(texts[0][j]);
  }
  return { texts, named };
}
