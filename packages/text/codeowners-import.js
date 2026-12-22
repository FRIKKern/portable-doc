// SPDX-License-Identifier: Apache-2.0
// fromCodeowners: a CODEOWNERS file (GitHub or GitLab) as an ownership doc, read as text only: no host is
// contacted and no owner looked up. Read: # comments (the lines right above a rule are its note), blank lines,
// rules of a path pattern (\  and \# escaped) and its owners (@user, @org/team, an email), and GitLab sections
// `^[Name][N] @default owners`, ^ marking an optional section and [N] the approvals it needs; a rule in a
// section with no owners of its own takes the section's default owners.
// Written: the file name as the title; one line saying the last matching pattern wins; per section a heading
// and a table of pattern, owners and note in file order; then an Owners index of each owner's patterns, sorted.
// Every line is charged to the import's work meter (import-work.js) before it is read, and every cell before
// its table is built; where the budget runs out the rest is left out, said in a last paragraph and the budget
// notice. No link is made and nothing is fetched or read.

import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';

/** The work of one source line over its length. */
export const LINE_WORK = 8;
const CUT = "The rest of this file was not read: the import's work budget ran out.";
const UNOWNED = 'no owner (unowned)';
const SECTION = /^(\^)?\[([^\]]*)\](?:\[(\d+)\])?\s*(.*)$/;

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);

// A rule line as [pattern, rest]: the pattern ends at the first space not escaped by \; `\ ` and `\#` unescape.
function splitRule(s) {
  let pattern = '';
  let i = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && (s[i + 1] === ' ' || s[i + 1] === '#')) pattern += s[++i];
    else if (c === ' ' || c === '\t') break;
    else pattern += c;
  }
  return [pattern, s.slice(i)];
}

// Owners up to an inline # comment, and that comment.
function ownersOf(rest) {
  const owners = [];
  const words = rest.split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    if (words[i][0] === '#') return [owners, words.slice(i).join(' ').replace(/^#+\s*/, '')];
    if (words[i]) owners.push(words[i]);
  }
  return [owners, ''];
}

/**
 * A CODEOWNERS file as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromCodeowners(text, limits, options) {
  return maskedDoc(read, text, limits, options, { linesFirst: true });
}

function read(text, limits, { title = 'CODEOWNERS' } = {}) {
  const meter = meterFor(limits);
  const lines = (typeof text === 'string' ? text : '').replace(/^﻿/, '').split(/\r\n?|\n/);
  const sections = [{ name: '', rows: [], defaults: [] }];
  let above = [];
  let cutAt = -1;

  for (let n = 0; n < lines.length; n++) {
    if (!meter.spend(LINE_WORK + lines[n].length)) {
      cutAt = n;
      break;
    }
    const s = lines[n].trim();
    if (!s) above = [];
    else if (s[0] === '#') above.push(s.replace(/^#+\s*/, ''));
    else {
      const sec = SECTION.exec(s);
      if (sec) {
        const [defaults] = ownersOf(sec[4]);
        sections.push({ name: sec[2].trim(), optional: !!sec[1], approvals: sec[3] ? Number(sec[3]) : 0, rows: [], defaults });
      } else {
        const [pattern, rest] = splitRule(s);
        const [own, inline] = ownersOf(rest);
        const section = sections.at(-1);
        const note = [...above, inline].filter(Boolean).join(' ');
        section.rows.push({ pattern, owners: own.length ? own : section.defaults, note });
      }
      above = [];
    }
  }

  const blocks = [];
  const anySection = sections.length > 1;
  blocks.push({
    type: 'paragraph',
    content: t(anySection ? 'The last matching pattern wins within each section, and every section with a match applies.' : 'The last matching pattern wins: a path belongs to the owners of the last pattern below that matches it.'),
  });
  const index = new Map();
  let rules = 0;
  for (const section of sections) {
    if (meter.over) break;
    if (section !== sections[0]) {
      const marks = [section.optional ? 'optional' : '', section.approvals ? `${section.approvals} approval${section.approvals === 1 ? '' : 's'}` : ''].filter(Boolean);
      blocks.push({ type: 'heading', level: 1, content: t(`${section.name || 'Section'}${marks.length ? ` (${marks.join(', ')})` : ''}`) });
      if (!section.rows.length) blocks.push({ type: 'paragraph', content: t('No patterns in this section.') });
    }
    if (!section.rows.length || !meter.spend((section.rows.length + 1) * 3 * CELL_WORK)) continue;
    rules += section.rows.length;
    blocks.push({
      type: 'table',
      head: [t('Pattern'), t('Owners'), t('Note')],
      rows: section.rows.map((r) => [code(r.pattern), t(r.owners.length ? r.owners.join(', ') : UNOWNED), t(r.note)]),
    });
    for (const r of section.rows) {
      if (!meter.spend(r.owners.length * CELL_WORK)) break;
      for (const owner of r.owners) {
        if (!index.has(owner)) index.set(owner, new Set());
        index.get(owner).add(r.pattern);
      }
    }
  }
  if (index.size && !meter.over && meter.spend(index.size * CELL_WORK * 2)) {
    const owners = [...index.keys()].sort((a, b) => {
      const x = a.toLowerCase();
      const y = b.toLowerCase();
      return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0;
    });
    blocks.push({ type: 'heading', level: 1, content: t('Owners') });
    blocks.push({
      type: 'table',
      head: [t('Owner'), t('Patterns')],
      rows: owners.map((o) => [t(o), [...index.get(o)].flatMap((p, i) => (i ? [...t(', '), ...code(p)] : code(p)))]),
    });
  }
  const notices = [];
  if (cutAt !== -1 || meter.over) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    const line = cutAt === -1 ? lines.length : cutAt + 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, line, lines.length - line + 1));
  } else if (!rules) blocks.push({ type: 'paragraph', content: t('This file names no patterns.') });
  return { doc: importMeta({ title, blocks }), notices };
}
