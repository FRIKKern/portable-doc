// SPDX-License-Identifier: Apache-2.0
// The shaped starters `portable-doc new --template` writes: a guide, a changelog and meeting notes.
// Each is a function of the title and returns a doc that passes validate.

const text = (value) => [{ type: 'text', value }];
const heading = (level, value) => ({ type: 'heading', level, content: text(value) });
const paragraph = (value) => ({ type: 'paragraph', content: text(value) });
const list = (values, ordered = false) => ({ type: 'list', ordered, items: values.map(text) });
const checklist = (values) => ({ type: 'list', ordered: false, task: true, items: values.map((value) => ({ checked: false, content: text(value) })) });

function guide(title) {
  return {
    title,
    blocks: [
      heading(1, title),
      paragraph('What this guide helps you do, who it is for, and what you need before you start.'),
      {
        type: 'callout',
        tone: 'info',
        title: 'Contents',
        slots: { body: [list(['Set it up', 'Use it'], true)] },
      },
      heading(2, 'Set it up'),
      paragraph('What the reader does first, and why.'),
      list(['Install what you need', 'Open the project', 'Check that it runs'], true),
      { type: 'code', lang: 'sh', value: 'npx portable-doc validate my-doc.json' },
      heading(2, 'Use it'),
      paragraph('The everyday task, one step at a time.'),
      list(['Make the change', 'Preview it', 'Share it'], true),
    ],
  };
}

function changelog(title) {
  return {
    title,
    blocks: [
      heading(1, title),
      paragraph('Every change worth knowing about, newest version first.'),
      heading(2, '1.1.0'),
      heading(3, 'Added'),
      list(['A new thing people can do']),
      heading(3, 'Fixed'),
      list(['A thing that did not work and now does']),
      heading(2, '1.0.0'),
      heading(3, 'Added'),
      list(['The first release']),
      heading(3, 'Fixed'),
      list(['Nothing yet']),
    ],
  };
}

function meeting(title) {
  return {
    title,
    blocks: [
      heading(1, title),
      paragraph('Date: YYYY-MM-DD'),
      heading(2, 'Attendees'),
      list(['Name, role', 'Name, role']),
      heading(2, 'Agenda'),
      list(['First topic', 'Second topic'], true),
      heading(2, 'Decisions'),
      list(['What was decided, and why']),
      heading(2, 'Actions'),
      checklist(['Who does what, by when', 'Who does what, by when']),
    ],
  };
}

/** Each template's name, its one line, and the function that makes it from a title. */
export const TEMPLATES = {
  guide: { about: 'a how-to: intro, contents, two sections with steps and a code block', make: guide },
  changelog: { about: 'a heading per version, each with added and fixed lists', make: changelog },
  meeting: { about: 'meeting notes: date, attendees, agenda, decisions and actions to check off', make: meeting },
};


/** A {{name}} a template may hold: a letter or _, then letters, digits, _ or -. */
export const PLACEHOLDER = /\{\{([A-Za-z_][\w-]*)\}\}/g;
export const PLACEHOLDER_NAME = /^[A-Za-z_][\w-]*$/;

/** Every {{name}} in the string values of `value` (keys left alone), each once, in the order met. */
export function placeholders(value, names = new Set()) {
  if (typeof value === 'string') for (const m of value.matchAll(PLACEHOLDER)) names.add(m[1]);
  else if (Array.isArray(value)) for (const item of value) placeholders(item, names);
  else if (typeof value === 'object' && value !== null) for (const item of Object.values(value)) placeholders(item, names);
  return names;
}

const filled = (value, values) => {
  if (typeof value === 'string') return value.replace(PLACEHOLDER, (all, name) => (Object.hasOwn(values, name) ? values[name] : all));
  if (Array.isArray(value)) return value.map((item) => filled(item, values));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, filled(item, values)]));
};

/**
 * `doc` with each {{name}} that `values` holds replaced by its value, as plain text in one pass (a value
 * holding {{x}} or JSON stays as written): { doc, missing }, missing the names it holds that `values` has not.
 */
export function fillTemplate(doc, values) {
  const missing = [...placeholders(doc)].filter((name) => !Object.hasOwn(values, name));
  return { doc: filled(doc, values), missing };
}
