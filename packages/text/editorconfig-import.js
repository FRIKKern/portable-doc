// SPDX-License-Identifier: Apache-2.0
// fromEditorconfig: an .editorconfig file as a code style doc, read as text only: no file is matched or read.
// Read: root = true before the first section, [glob] section headers (the glob kept as written), key = value
// lines (known property names and values read in any case, other keys such as ij_* kept as written; a key set
// twice in a section keeps its last value), # and ; comment lines (the ones right above a section or key are its
// note). Written: the file name as the title and a line saying whether it is the root; per section a heading of
// its glob as code, its note, a table of each known property with its value and what it means in plain words,
// and a second table of the tool-specific keys. An unknown value of a known property gets a notice; lines that
// are no section, key or comment, and keys before the first section other than root, are counted in one notice.
// Every line is drawn from the import's work meter (import-work.js) before it is read, every table's cells
// before it is built; where the budget runs out the rest is left out, said in a last paragraph and the budget
// notice. No link is made and nothing is fetched or read.

import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';

/** The work of one source line over its length. */
export const LINE_WORK = 8;
/** The notice for a known property set to a value editors do not know. */
export const BAD_VALUE = 'editorconfig_value';
/** The notice counting lines left out. */
export const SKIPPED = 'editorconfig_lines_skipped';
const CUT = "The rest of this file was not read: the import's work budget ran out.";

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
// A value's words from `table` only when the table names it itself, so constructor or __proto__ is no known value.
const wordsOf = (table, v) => (Object.hasOwn(table, v) ? table[v] : '');
const count = (s) => (/^[1-9]\d{0,3}$/.test(s) ? Number(s) : 0);

const ENDINGS = { lf: 'LF line endings', crlf: 'CRLF line endings', cr: 'CR line endings' };
const CHARSETS = { 'utf-8': 'UTF-8', 'utf-8-bom': 'UTF-8 with a byte order mark', latin1: 'Latin-1', 'utf-16be': 'UTF-16, big-endian', 'utf-16le': 'UTF-16, little-endian' };

// Each known property: what its value means in words, given the section's other values, or '' when editors do not know it.
const KNOWN = {
  indent_style: (v, s) => (v === 'space' ? (count(s.indent_size) ? `indent with ${count(s.indent_size)} space${count(s.indent_size) === 1 ? '' : 's'}` : 'indent with spaces') : v === 'tab' ? 'indent with tabs' : ''),
  indent_size: (v, s) => {
    if (v === 'tab') return 'one indent is as wide as a tab';
    if (!count(v)) return '';
    return s.indent_style === 'tab' ? `tabs, shown ${v} wide` : `indent levels are ${v} columns`;
  },
  tab_width: (v) => (count(v) ? `tabs, shown ${v} wide` : ''),
  end_of_line: (v) => wordsOf(ENDINGS, v),
  charset: (v) => wordsOf(CHARSETS, v),
  trim_trailing_whitespace: (v) => (v === 'true' ? 'trim trailing spaces' : v === 'false' ? 'keep trailing spaces' : ''),
  insert_final_newline: (v) => (v === 'true' ? 'end with a newline' : v === 'false' ? 'no newline added at the end' : ''),
  max_line_length: (v) => (v === 'off' ? 'no line length limit' : count(v) ? `lines up to ${v} characters` : ''),
};
const EXPECTED = {
  indent_style: 'space or tab',
  indent_size: 'a whole number or tab',
  tab_width: 'a whole number',
  end_of_line: 'lf, crlf or cr',
  charset: 'utf-8, utf-8-bom, latin1, utf-16be or utf-16le',
  trim_trailing_whitespace: 'true or false',
  insert_final_newline: 'true or false',
  max_line_length: 'a whole number or off',
};

/**
 * An .editorconfig file as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromEditorconfig(text, limits, options) {
  return maskedDoc(read, text, limits, options, { linesFirst: true });
}

function read(text, limits, { title = '.editorconfig' } = {}) {
  const meter = meterFor(limits);
  const lines = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const sections = [];
  let root = false;
  let above = [];
  let skipped = 0;
  let firstSkipped = 0;
  let cutAt = -1;
  const skip = (n) => {
    if (!skipped++) firstSkipped = n + 1;
  };

  for (let n = 0; n < lines.length; n++) {
    if (!meter.spend(LINE_WORK + lines[n].length)) {
      cutAt = n;
      break;
    }
    const s = lines[n].trim();
    if (!s) above = [];
    else if (s[0] === '#' || s[0] === ';') above.push(s.replace(/^[#;]+\s*/, ''));
    else if (s[0] === '[' && s.at(-1) === ']') {
      sections.push({ glob: s.slice(1, -1), note: above.join(' '), props: new Map(), tools: new Map() });
      above = [];
    } else {
      const eq = s.indexOf('=');
      const key = eq > 0 ? s.slice(0, eq).trim() : '';
      if (!key) skip(n);
      else {
        const value = s.slice(eq + 1).trim();
        const lower = key.toLowerCase();
        const section = sections.at(-1);
        if (!section) {
          if (lower === 'root') root = value.toLowerCase() === 'true';
          else skip(n);
        } else if (Object.hasOwn(KNOWN, lower)) section.props.set(lower, { value, line: n + 1, note: above.join(' ') });
        else section.tools.set(key, { value, note: above.join(' ') });
      }
      above = [];
    }
  }

  const blocks = [
    {
      type: 'paragraph',
      content: t(root ? 'This is the root .editorconfig: editors stop looking in the folders above it.' : 'Not marked as the root: editors also read .editorconfig files in the folders above this one.'),
    },
  ];
  const notices = [];
  for (const section of sections) {
    if (meter.over) break;
    blocks.push({ type: 'heading', level: 1, content: section.glob ? code(section.glob) : t('(empty glob)') });
    if (section.note) blocks.push({ type: 'paragraph', content: t(section.note) });
    if (!section.props.size && !section.tools.size) blocks.push({ type: 'paragraph', content: t('No properties in this section.') });
    if (section.props.size && meter.spend((section.props.size + 1) * 4 * CELL_WORK)) {
      const values = Object.fromEntries([...section.props].map(([k, p]) => [k, p.value.toLowerCase()]));
      const rows = [];
      for (const [key, p] of section.props) {
        const value = values[key];
        let said = value === 'unset' ? "the editor's default" : KNOWN[key](value, values);
        if (!said) {
          said = 'not a known value: editors ignore it';
          notices.push({ code: BAD_VALUE, path: `/blocks/${blocks.length}`, line: p.line, fix: `${key} is ${EXPECTED[key]} (or unset), not "${p.value}"; editors ignore this value` });
        }
        rows.push([code(key), code(p.value), t(said), t(p.note)]);
      }
      blocks.push({ type: 'table', head: [t('Property'), t('Value'), t('In words'), t('Note')], rows });
    }
    if (section.tools.size && !meter.over && meter.spend((section.tools.size + 1) * 3 * CELL_WORK)) {
      blocks.push({ type: 'paragraph', content: t('Tool-specific settings, read only by the tools that know them:') });
      blocks.push({ type: 'table', head: [t('Key'), t('Value'), t('Note')], rows: [...section.tools].map(([key, p]) => [code(key), code(p.value), t(p.note)]) });
    }
  }
  if (skipped) notices.push({ code: SKIPPED, path: '', line: firstSkipped, count: skipped, fix: `${skipped} line${skipped === 1 ? ' is' : 's are'} no section, property or comment (or a property before the first section), so left out` });
  if (cutAt !== -1 || meter.over) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    const line = cutAt === -1 ? lines.length : cutAt + 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, line, lines.length - line + 1));
  } else if (!sections.length) blocks.push({ type: 'paragraph', content: t('This file has no sections.') });
  return { doc: importMeta({ title, blocks }), notices };
}
