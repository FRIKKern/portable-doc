// SPDX-License-Identifier: Apache-2.0
// fromCsproj: a .NET project file (.csproj, .fsproj, .vbproj) as a project reference doc. Text only:
// dotnet and MSBuild never run, no import, project or package is read or fetched, and $(Properties)
// stay as written. docbook-import.js's xmlTree reads the XML: the DOCTYPE is never read and only the
// five XML entities are decoded. Written, under the file name and its Sdk:
//   # Properties          every PropertyGroup element in file order: property, value, condition
//                         (the group's and its own, joined with "and")
//   # Package references  Include (or Update), Version, PrivateAssets and condition
//   # Project references  their paths as text, never read
//   # Items               other ItemGroup items (Compile, Content, None, EmbeddedResource, …) by kind
//   # Imports, # Targets  named, never read or run
// A value whose name holds KEY, TOKEN, SECRET or PASSWORD, and any user or password in a URL, are
// "(hidden)". The parse and every row are drawn from the import's work meter (import-work.js); where it
// runs out the rest is left out, said in a last paragraph and the notice. Nodes are built as text and
// code, never read as Markdown, so { } < > in the file stay text.

import { xmlTree } from './docbook-import.js';
import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

export const HIDDEN = '(hidden)';
const CUT = "The rest of this project file was not read: the import's work budget ran out.";
const ROOTS = new Set(['project']);
const SECRET = /key|token|secret|password/i;
const LINKED = /url$/i;

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const textOf = (n) => (typeof n === 'string' ? n : n.kids.map(textOf).join(''));
const els = (n) => n.kids.filter((k) => typeof k !== 'string');
/** `text` with the user and password before each URL's host shown as (hidden). */
// A scheme starts only at the first letter of a run of scheme characters: the run's end, where :// must be, is
// the same from every letter in it, so a later start could not match where the first did not. Trying each letter
// again read a long run with no :// to its end once per letter, a square on a long word.
export const hideCredentials = (text) => text.replace(/(?=[a-z])(?<![a-z][\w+.-]*?)([a-z][\w+.-]*:\/\/)[^/@?#\s;]*@/gi, `$1${HIDDEN}@`);

/** `text` with each connection-string Password= or Pwd= part's value (to its ;, or quoted) shown as (hidden). */
export const hideConnection = (text) => text.replace(/((?:^|;)\s*(?:password|pwd)\s*=\s*)("[^"]*"|'[^']*'|[^;]*)/gi, (all, head, value) => (value.trim() ? `${head}${HIDDEN}` : all));
const nameOf = (n) => n.as ?? n.name;
/** An attribute, or a child element of that name (PackageReference's <Version>), as written. */
const field = (n, key) => n.attrs.get(key) ?? squash(textOf(els(n).find((k) => k.name === key) ?? ''));
const when = (...conds) => conds.filter(Boolean).join(' and ');

/**
 * A project file's text as { doc, notices } by the rules above, or { doc: null, notices: [], failure }
 * when its root element is not <Project>. `title` is the file name; `limits` the import's limits or its
 * meter. Never throws, reads no file and fetches nothing.
 */
export function fromCsproj(text, limits, options) {
  return maskedDoc(read, text, limits, options, { units: 'xml' });
}

function read(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  let file;
  try {
    file = xmlTree(typeof text === 'string' ? text : '', meter, ROOTS);
  } catch {
    file = { root: null };
  }
  if (file.root !== 'project') {
    const message = file.root ? `not a .NET project file: its root element is <${file.root}>, not <Project>` : 'not a .NET project file: it has no <Project> element';
    return { doc: null, notices: [], failure: { kind: 'csproj', message } };
  }
  const project = file.top.kids.find((k) => typeof k !== 'string');
  const sdk = project.attrs.get('sdk') || els(project).find((k) => k.name === 'sdk')?.attrs.get('name') || '';
  const props = [];
  const packages = [];
  const refs = [];
  const items = [];
  const imports = [];
  const targets = [];
  let cutLine = 0;
  // Each row is charged its cells and its bytes on the same meter as the parse; the first one past the
  // budget ends the doc there.
  const take = (list, n, row) => {
    if (cutLine) return;
    const size = row.flat().reduce((sum, x) => sum + (x.value ?? '').length, 0);
    if (meter.spend(row.length * CELL_WORK + size)) list.push(row);
    else cutLine = n.line;
  };
  for (const n of els(project)) {
    const cond = n.attrs.get('condition') ?? '';
    if (n.name === 'propertygroup') {
      for (const p of els(n)) {
        const value = squash(textOf(p));
        const shown = SECRET.test(nameOf(p)) && value ? HIDDEN : hideConnection(hideCredentials(value));
        // A URL property is a link when safeUrl takes it and no credential was hidden from it.
        const href = LINKED.test(nameOf(p)) && shown === value && !shown.includes(HIDDEN) && /^https?:\/\//i.test(value) ? safeUrl(value) : null;
        take(props, p, [code(nameOf(p)), href ? [{ type: 'link', href, children: t(shown) }] : t(shown), code(when(cond, p.attrs.get('condition')))]);
      }
    } else if (n.name === 'itemgroup') {
      for (const i of els(n)) {
        const iCond = code(when(cond, i.attrs.get('condition')));
        const include = hideCredentials(i.attrs.get('include') || i.attrs.get('update') || '');
        if (i.name === 'packagereference') take(packages, i, [code(include), t(field(i, 'version')), t(field(i, 'privateassets')), iCond]);
        else if (i.name === 'projectreference') take(refs, i, [...code(include), ...t(' (not read)'), ...(iCond.length ? [...t(' when '), ...iCond] : [])]);
        else take(items, i, [t(nameOf(i)), code(include || hideCredentials(i.attrs.get('remove') ?? '')), iCond]);
      }
    } else if (n.name === 'import') take(imports, n, [...code(n.attrs.get('project') ?? ''), ...t(' (not read)'), ...(cond ? [...t(' when '), ...code(cond)] : [])]);
    else if (n.name === 'target') {
      const order = ['beforetargets', 'aftertargets', 'dependsontargets'].map((k) => (n.attrs.get(k) ? `${k.replace(/targets$/, '')}: ${n.attrs.get(k)}` : '')).filter(Boolean);
      take(targets, n, [...code(n.attrs.get('name') ?? ''), ...t(` (${[...order, `${els(n).length} ${els(n).length === 1 ? 'task' : 'tasks'}`, 'never run'].join('; ')})`)]);
    }
  }

  const blocks = [];
  const table = (heading, head, rows) => rows.length && blocks.push({ type: 'heading', level: 1, content: t(heading) }, { type: 'table', head: head.map((h) => t(h)), rows });
  const list = (heading, rows) => rows.length && blocks.push({ type: 'heading', level: 1, content: t(heading) }, { type: 'list', ordered: false, items: rows.map((content) => ({ content })) });
  table('Properties', ['Property', 'Value', 'Condition'], props);
  table('Package references', ['Package', 'Version', 'Private assets', 'Condition'], packages);
  list('Project references', refs);
  table('Items', ['Kind', 'Include', 'Condition'], items);
  list('Imports', imports);
  list('Targets', targets);
  const notices = [];
  cutLine ||= file.cut?.line ?? 0;
  if (cutLine) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, cutLine, 1));
  }
  const name = typeof title === 'string' ? title : '';
  return { doc: importMeta({ title: name && sdk ? `${name} (${sdk})` : name || sdk || 'Project', blocks }), notices };
}
