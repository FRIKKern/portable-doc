// SPDX-License-Identifier: Apache-2.0
// `portable-doc new --daily`: the day's note in a journal folder, <folder>/YYYY-MM-DD.json, from the team's
// daily template or the built-in one below, with a link to the latest earlier note and that note's open
// checklist items (as `tasks` reads them) copied under its Tasks heading.

import { toPlainText } from '@portable-doc/text';
import { isHeading } from './block-walk.js';
import { tasks } from './commands/tasks.js';

const text = (value) => [{ type: 'text', value }];
const linked = (day) => ({ type: 'text', value: day, marks: [{ type: 'link', href: `./${day}.json` }] });
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** A journal note's file name for `day`: 2026-12-03.json. */
export const NOTE = /^(\d{4}-\d{2}-\d{2})\.json$/;

/** The title `format` gives for `day` (YYYY-MM-DD): its {{date}} the day, its {{weekday}} the day's name. */
export const dailyTitle = (format, day) => format.replaceAll('{{date}}', day).replaceAll('{{weekday}}', WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]);

/** The built-in daily note, titled `title`: a heading, then Notes and Tasks sections to fill in. */
export function dailyStarter(title) {
  return {
    title,
    blocks: [
      { type: 'heading', level: 1, content: text(title) },
      { type: 'heading', level: 2, content: text('Notes') },
      { type: 'paragraph', content: text('Write today\'s notes.') },
      { type: 'heading', level: 2, content: text('Tasks') },
      { type: 'list', ordered: false, task: true, items: [{ checked: false, content: text('Write today\'s first task.') }] },
    ],
  };
}

/** The latest of `names` (a folder's file names) that is a note for a day before `day`, as YYYY-MM-DD; undefined when none is. */
export function previousDay(names, day) {
  return names.map((name) => NOTE.exec(name)?.[1]).filter((d) => d !== undefined && d < day).sort().at(-1);
}

/** The open checklist items of a note's doc, each as its words. */
export const openItems = (doc) => tasks(Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : []).filter((r) => !r.checked).map((r) => r.text);

const headingText = (b) => toPlainText([b]).trim().toLowerCase();

/**
 * `doc` (a filled daily template) with a "Previous:" link to `previous`'s note after its first top-level heading,
 * and each of `carried` (words) as an open checklist item, after a "Carried from" line, under its top-level Tasks
 * heading (one added at the end when it has none). With no `previous` the doc is as it was.
 */
export function withPrevious(doc, previous, carried = []) {
  if (previous === undefined) return doc;
  const list = Array.isArray(doc) ? doc : doc.blocks;
  const first = list.findIndex(isHeading) + 1;
  let blocks = [...list.slice(0, first), { type: 'paragraph', content: [...text('Previous: '), linked(previous)] }, ...list.slice(first)];
  if (carried.length) {
    const copied = [
      { type: 'paragraph', content: [...text('Carried from '), linked(previous), ...text(':')] },
      { type: 'list', ordered: false, task: true, items: carried.map((words) => ({ checked: false, content: text(words) })) },
    ];
    const under = blocks.findIndex((b) => isHeading(b) && headingText(b) === 'tasks') + 1;
    blocks = under === 0 ? [...blocks, { type: 'heading', level: 2, content: text('Tasks') }, ...copied] : [...blocks.slice(0, under), ...copied, ...blocks.slice(under)];
  }
  return Array.isArray(doc) ? blocks : { ...doc, blocks };
}
