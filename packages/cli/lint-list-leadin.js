// SPDX-License-Identifier: Apache-2.0
// lint's list-lead-in rule: a list, checklist or table with no sentence before it to say what it is. Style
// guides ask for a lead-in ("You need the following:"), as a heading followed straight by bullets gives no
// context, and screen-reader users hear the list with nothing before it. No file or process access.

import { isHeading } from './block-walk.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const LISTS = new Set(['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'numbered_list', 'ordered-list', 'task-list']);
// A list or table inside these is part of their shape (a callout's body, a step, a cell, a sub-list), not a lead-in's.
const HOLDERS = new Set(['callout', 'table', 'steps', 'toc', ...LISTS]);
// The fields that hold a run of blocks one after another: the only places where one block comes before the next.
const RUNS = /\/(blocks|children|body)\/(\d+)$/;
// Reference and glossary docs are lists and tables by design.
const EXEMPT_KINDS = new Set(['reference', 'glossary']);

// What a list or table block is called in a message; null for any other block.
function nameOf(b) {
  if (b.type === 'table') return 'table';
  if (!LISTS.has(b.type)) return null;
  if (b.task === true || b.type === 'task-list') return 'checklist';
  return b.ordered === true || b.type === 'numbered_list' || b.type === 'ordered-list' ? 'numbered list' : 'bullet list';
}

// Is the block at `path` inside a holder: a callout, a table, a steps block or a list.
function held(path, byPath) {
  for (let p = path.slice(0, path.lastIndexOf('/')); p.includes('/'); p = p.slice(0, p.lastIndexOf('/'))) {
    const b = byPath.get(p);
    if (b && HOLDERS.has(b.type)) return true;
  }
  return false;
}

/**
 * list-lead-in, when `on` (portable-doc.json lint.listLeadIn): each list, checklist or table that comes straight
 * after a heading, or straight after another list or table, with no sentence between. The first block of a run
 * (a doc with no heading, an expandable's first block) is left alone, as are steps and contents blocks, lists and
 * tables in a callout, table, step or list, and a doc whose `meta`.kind is reference or glossary.
 * `byPath` maps each block's pointer to the block, nested ones too, in document order.
 */
export function listLeadInProblems(byPath, on, meta) {
  if (on !== true || (isMap(meta) && EXEMPT_KINDS.has(meta.kind))) return [];
  const out = [];
  for (const [path, b] of byPath) {
    const name = nameOf(b);
    const run = RUNS.exec(path);
    if (!name || !run || run[2] === '0' || held(path, byPath)) continue;
    const before = byPath.get(`${path.slice(0, run.index)}/${run[1]}/${Number(run[2]) - 1}`);
    if (!before) continue;
    if (isHeading(before)) {
      out.push({ rule: 'list-lead-in', path, message: `the ${name} comes straight after its heading, so readers and screen readers meet it with nothing to say what it is; write a sentence before it, such as "You need the following:"` });
    } else if (nameOf(before)) {
      out.push({ rule: 'list-lead-in', path, message: `the ${name} comes straight after a ${nameOf(before)}, with no sentence between, so readers cannot tell where one ends or what the next is; write a sentence before it` });
    }
  }
  return out;
}
