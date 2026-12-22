// SPDX-License-Identifier: Apache-2.0
// fromTerraform: a Terraform module's .tf file (HCL) as a module reference doc, as terraform-docs writes one,
// without the tool. Text only: terraform is never run, no expression is evaluated, nothing is fetched or read.
// A small HCL reader of its own: top-level and nested blocks with their labels, name = value attributes (the
// value kept as written, its ( [ { counted, never recursed into), "strings" with ${…} and %{…} kept as written,
// <<EOF and <<-EOF heredocs (in both, $${ and %%{ read as the literal ${ and %{), and #, // and /* */ comments. Written, under the file name as the title:
//   # Requirements   the terraform block's required_version and required_providers (name, source, version)
//   # Variables      name, type as code, default as code or "required", sensitive, nullable, description; A to Z;
//                    a text in a default that is secret by its name or by sensitive = true is shown as (hidden)
//   # Outputs        name, description, sensitive; A to Z; the value is never shown
//   # Resources      resource and data blocks as type.name (data.type.name)
//   # Modules        each module call's name and source; an https source a link when safeUrl takes it
// Every other top-level block (locals, provider, …) is left out with one notice for its kind. Every character,
// token and cell is drawn from the import's work meter (import-work.js); where it runs out the rest is left out,
// said in a last paragraph and the budget notice. Text the reader stops at gives a syntax notice. The finished doc
// and its notices then go through the shared URL masking (maskDoc), which can only hide more.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { hideInText, maskDoc } from './masked-doc.js';
import { maskedImport } from './url-secret.js';
import { safeUrl } from './util.js';

/** The work of one token over its length. */
export const TOKEN_WORK = 8;
/** The notice for text the reader stops at: what was read before it is kept. */
export const SYNTAX = 'terraform_syntax';
/** The notice for a kind of top-level block this reference leaves out (locals, provider, …). */
export const LEFT_OUT = 'terraform_left_out';
const CUT = "The rest of this module was not read: the import's work budget ran out.";
// Blanks and line comments (skipped); a line end; /*; a string; a heredoc; a name; a number; a punctuator.
const TOKEN = /([ \t\r\uFEFF]+|#[^\n]*|\/\/[^\n]*)|(\n)|(\/\*)|(")|<<(-?)([A-Za-z_][\w-]*)[ \t]*\r?\n|([A-Za-z_][\w-]*)|(\d[\d.]*(?:[eE][+-]?\d+)?)|(==|!=|<=|>=|&&|\|\||=>|\.\.\.|[-+*/%!<>=?:.,(){}[\]])/y;
// An expression that names a value (${var.token}, ${urlencode(var.token)}): no password to hide.
const EXPRESSIONS = /^(?:\$\{[\w.()[\]*-]+\})+$/;
// $${a} is the text ${a}, no reference. An address with one is masked here, while the two can be told apart.
const escaped = (s) => s.includes('$${');
const masked = (s) => (escaped(s) ? hideInText(s, EXPRESSIONS) : s);

// A variable or an object's field named so holds a secret.
const SECRET_NAME = /(?:password|passwd|pwd|secret|token|(?:api|access|secret|private)[_-]?key)$/i;
const YES = /^"?true"?$/;

const t = (value) => [{ type: 'text', value }];
const words = (s) => s.replace(/\s+/g, ' ').trim();
const code = (s) => (words(s) ? [{ type: 'code', value: words(s) }] : []);
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

// The end of the "string" opening at `at` (one past its closing "), its ${ } and %{ } kept, nested strings in them
// followed by a stack, never by recursion; -1 when it never closes, -2 when the meter runs out.
function stringEnd(src, at, meter) {
  const modes = ['s'];
  let j = at + 1;
  while (modes.length) {
    if (j >= src.length || (modes.at(-1) === 's' && src[j] === '\n')) return -1;
    if (!meter.spend(1)) return -2;
    const c = src[j];
    if (modes.at(-1) === 's') {
      if (c === '\\' || ((c === '$' || c === '%') && src[j + 1] === c && src[j + 2] === '{')) j += c === '\\' ? 2 : 3;
      else if ((c === '$' || c === '%') && src[j + 1] === '{') (modes.push(0), (j += 2));
      else (c === '"' && modes.pop(), j++);
    } else {
      if (c === '"') modes.push('s');
      else if (c === '{') modes[modes.length - 1]++;
      else if (c === '}') modes.at(-1) === 0 ? modes.pop() : modes[modes.length - 1]--;
      j++;
    }
  }
  return j;
}

// In a template, $${ and %%{ are a literal ${ and %{: Terraform shows "$${a}" as ${a}. A heredoc is a template too.
const literal = (s) => s.replace(/([$%])\1\{/g, '$1{');
// A quoted string's value: its \ escapes and its $${ and %%{ read in one pass from the left, so \$${ is $ then ${.
const unquote = (raw) =>
  raw.slice(1, -1).replace(/\\(u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|.)|([$%])\2\{/g, (_, e, sign) =>
    sign ? `${sign}{` : ({ n: '\n', t: '\t', r: '\r' })[e] ?? (e.length > 1 ? String.fromCodePoint(Math.min(parseInt(e.slice(1), 16), 0x10ffff)) : e));

// A heredoc's lines, a <<- one's common indent taken off.
function heredocValue(body, strip) {
  if (!strip) return body;
  const lines = body.split('\n');
  let indent = Infinity;
  for (const l of lines) if (l.trim()) indent = Math.min(indent, l.search(/\S/));
  return indent === Infinity ? body : lines.map((l) => l.slice(indent)).join('\n');
}

/** The tokens of `src`, each { k: 'nl' | 'str' | 'name' | 'num' | 'punct', v, at, end, line }, charged to `meter`; `stop` (with its line) set where it could not go on. */
function tokenize(src, meter) {
  const out = [];
  let at = 0;
  let line = 1;
  const stopped = (stop) => ({ out, stop: { ...stop, at, line }, line });
  while (at < src.length) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(src);
    if (!m) return stopped({ why: `a character HCL does not use: ${JSON.stringify(src[at])}` });
    let end = at + m[0].length;
    let tok = null;
    if (m[3]) {
      const close = src.indexOf('*/', at + 2);
      end = close === -1 ? src.length : close + 2;
      if (src.slice(at, end).includes('\n')) tok = { k: 'nl', v: '\n' };
    } else if (m[4]) {
      end = stringEnd(src, at, meter);
      if (end < 0) return stopped(end === -2 ? { budget: true } : { why: 'a string that is never closed' });
      tok = { k: 'str', v: unquote(masked(src.slice(at, end))) };
    } else if (m[6]) {
      const close = new RegExp(`^[ \\t]*${m[6]}[ \\t]*\\r?$`, 'gm');
      close.lastIndex = end;
      const found = close.exec(src);
      if (!meter.spend(TOKEN_WORK + (found ? found.index + found[0].length : src.length) - at)) return stopped({ budget: true });
      if (!found) return stopped({ why: `a heredoc <<${m[6]} that is never closed` });
      tok = { k: 'str', v: literal(heredocValue(masked(src.slice(end, Math.max(end, found.index - 1))), m[5] === '-')) };
      end = found.index + found[0].length;
    } else if (!m[1]) tok = { k: m[2] ? 'nl' : m[7] ? 'name' : m[8] ? 'num' : 'punct', v: m[0] };
    if (!meter.spend(TOKEN_WORK + (m[4] || m[6] ? 0 : end - at))) return stopped({ budget: true });
    if (tok) out.push({ ...tok, at, end, line });
    line += m[2] ? 1 : m[1] || m[7] || m[8] || m[9] ? 0 : src.slice(at, end).split('\n').length - 1;
    at = end;
  }
  return { out, stop: null, line };
}

/** The blocks in `tokens`, each { type, labels, attrs: Map name → { raw, str, toks }, blocks, tok: its token }, nested by a stack, never by recursion. */
function parse(tokens, src) {
  const top = { blocks: [], attrs: new Map() };
  const stack = [top];
  let i = 0;
  let why = '';
  while (i < tokens.length) {
    const tok = tokens[i];
    const body = stack.at(-1);
    if (tok.k === 'nl') i++;
    else if (tok.v === '}' && tok.k === 'punct' && stack.length > 1) (stack.pop(), i++);
    else if (tok.k === 'name' && tokens[i + 1]?.v === '=' && tokens[i + 1].k === 'punct') {
      // An attribute's value: to the line end or the body's } at depth 0, ( [ { counted.
      const from = (i += 2);
      for (let depth = 0; i < tokens.length && !(depth === 0 && (tokens[i].k === 'nl' || (tokens[i].k === 'punct' && tokens[i].v === '}'))); i++) {
        if (tokens[i].k === 'punct') depth += '([{'.includes(tokens[i].v) ? 1 : ')]}'.includes(tokens[i].v) ? -1 : 0;
      }
      const toks = tokens.slice(from, i);
      if (!toks.length) return { top, done: from, why: `${tok.v} = has no value` };
      body.attrs.set(tok.v, { raw: src.slice(toks[0].at, toks.at(-1).end), str: toks.length === 1 && toks[0].k === 'str' ? toks[0].v : null, toks });
    } else if (tok.k === 'name') {
      const block = { type: tok.v, labels: [], attrs: new Map(), blocks: [], tok: i };
      for (i++; tokens[i]?.k === 'str' || tokens[i]?.k === 'name'; i++) block.labels.push(tokens[i].v);
      if (tokens[i]?.v !== '{') return { top, done: i, why: `expected { after ${tok.v}` };
      i++;
      body.blocks.push(block);
      stack.push(block);
    } else return { top, done: i, why: 'expected a block or an attribute' };
  }
  if (stack.length > 1) why = 'a block that is never closed';
  return { top, done: i, why };
}

// An object value's direct keys with a string value ({ source = "…", version = "…" }), read at depth 1 only.
function fields(toks) {
  const out = {};
  let depth = 0;
  for (let k = 0; k < toks.length; k++) {
    if (toks[k].k === 'punct') depth += '([{'.includes(toks[k].v) ? 1 : ')]}'.includes(toks[k].v) ? -1 : 0;
    else if (depth === 1 && toks[k + 1]?.k === 'punct' && '=:'.includes(toks[k + 1].v) && toks[k + 2]?.k === 'str') out[toks[k].v] = toks[k + 2].v;
  }
  return out;
}

// A default (or a type, for the defaults in its optional()) as written, each text in it that is secret shown as
// (hidden): every one when `secret`, else those under a field with a secret name. An empty text, a reference, a
// number, a bool and null stay.
function shownDefault({ raw, toks }, secret) {
  const open = []; // for each ( [ {: what held around it
  let all = secret; // everything here is secret
  let own = secret; // this field is
  let part = 'value'; // or 'name', where a field's name can stand, or '=', between the two
  let out = '';
  let at = toks[0].at;
  const start = at;
  for (let i = 0; i < toks.length; i++) {
    const { k, v, end } = toks[i];
    const is = (signs) => k === 'punct' && signs.includes(v);
    // The sign after a name, past the line ends a comment between them holds.
    let sign = i + 1;
    if (part === 'name' && k !== 'nl') while (toks[sign]?.k === 'nl') sign++;
    if (is('([{')) (open.push([all, own]), (all = own), (part = 'name'));
    else if (is(')]}')) ([all, own] = open.pop() ?? [all, own]), (part = 'value');
    else if (is(',') || (k === 'nl' && part === 'value' && open.length)) (own = all), (part = 'name');
    else if (part === 'name' && k !== 'nl' && toks[sign]?.k === 'punct' && '=:'.includes(toks[sign].v)) (own = all || SECRET_NAME.test(v)), (part = '=');
    else if (k !== 'nl' && !(part === '=' && is('=:'))) {
      part = 'value';
      if (k === 'str' && own && v && (!EXPRESSIONS.test(v) || escaped(raw.slice(toks[i].at - start, end - start)))) (out += `${raw.slice(at - start, toks[i].at - start)}(hidden)`), (at = end);
    }
  }
  return out + raw.slice(at - start);
}

/**
 * A Terraform .tf file's text as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * `limits` are the import's limits or its meter. Never throws (URL masking that cannot finish is a usage failure,
 * decision 0022), reads no file and fetches nothing.
 */
export function fromTerraform(text, limits, options) {
  return maskedImport((source, budget, given) => maskDoc(readTerraform(source, budget, given), EXPRESSIONS), text, limits, options);
}

function readTerraform(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  const { out: tokens, stop, line: last } = tokenize(src, meter);
  const read = parse(tokens, src);
  const lineAt = (i) => tokens[i]?.line ?? last;
  // Once the read ran out, what it read is still written: rows are fewer than the tokens it was charged for.
  const readOver = meter.over;
  const spend = (n) => readOver || meter.spend(n);
  const blocks = [];
  const notices = [];
  const groups = new Map();
  for (const b of read.top.blocks) groups.has(b.type) ? groups.get(b.type).push(b) : groups.set(b.type, [b]);
  const of = (type) => groups.get(type) ?? [];
  const named = (type) => of(type).map((b) => ({ name: b.labels[0] ?? '', a: b.attrs })).sort(byName);
  const desc = (a) => (a.get('description')?.str != null && spend(a.get('description').str.length) ? t(words(a.get('description').str)) : []);
  const flag = (a, key, value, word) => (a.get(key)?.raw === value ? t(word) : []);
  function section(heading, head, rows) {
    if (!rows.length || !spend((rows.length + 1) * (head?.length ?? 1) * CELL_WORK)) return;
    blocks.push({ type: 'heading', level: 1, content: t(heading) });
    blocks.push(head ? { type: 'table', head: head.map((h) => t(h)), rows: rows.map((r) => r()) } : { type: 'list', ordered: false, items: rows.map((r) => ({ content: r() })) });
  }

  const requirements = [];
  for (const tf of of('terraform')) {
    const version = tf.attrs.get('required_version')?.str;
    if (version != null) requirements.push(() => [t('terraform'), [], code(version)]);
    for (const rp of tf.blocks.filter((b) => b.type === 'required_providers')) {
      for (const [name, v] of rp.attrs) {
        const f = v.str != null ? { version: v.str } : fields(v.toks);
        requirements.push(() => [t(name), f.source ? code(f.source) : [], f.version ? code(f.version) : []]);
      }
    }
  }
  section('Requirements', ['Name', 'Source', 'Version'], requirements);
  section('Variables', ['Name', 'Type', 'Default', 'Sensitive', 'Nullable', 'Description'], named('variable').map((v) => ({ ...v, secret: SECRET_NAME.test(v.name) || YES.test(v.a.get('sensitive')?.raw) })).map((v) => () => [
    t(v.name), v.a.has('type') ? code(shownDefault(v.a.get('type'), v.secret && v.a.get('type').toks.length > 1)) : [], v.a.has('default') ? code(shownDefault(v.a.get('default'), v.secret)) : t('required'), flag(v.a, 'sensitive', 'true', 'yes'), flag(v.a, 'nullable', 'false', 'no'), desc(v.a),
  ]));
  section('Outputs', ['Name', 'Description', 'Sensitive'], named('output').map((o) => () => [t(o.name), desc(o.a), flag(o.a, 'sensitive', 'true', 'yes')]));
  const resources = read.top.blocks.filter((b) => b.type === 'resource' || b.type === 'data');
  section('Resources', null, resources.map((b) => () => code([b.type === 'data' ? 'data' : '', ...b.labels].filter(Boolean).join('.'))));
  section('Modules', null, of('module').map((b) => () => {
    const source = b.attrs.get('source')?.str ?? '';
    const href = /^https:\/\//i.test(source) ? safeUrl(source) : null;
    return [...code(b.labels[0] ?? ''), ...(source ? t(': ') : []), ...(href ? [{ type: 'link', href, children: t(words(source)) }] : code(source))];
  }));

  const kept = new Set(['terraform', 'variable', 'output', 'resource', 'data', 'module']);
  for (const [type, all] of groups) {
    if (kept.has(type) || !spend(CELL_WORK)) continue;
    notices.push({ code: LEFT_OUT, path: '', line: lineAt(all[0].tok), fix: `${type} blocks are not part of a module reference: ${all.length} left out` });
  }
  if (meter.over || stop?.budget) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, stop?.line ?? lineAt(read.done), last));
  } else if (stop || read.why) {
    notices.push({ code: SYNTAX, path: '', line: stop ? stop.line : lineAt(read.done), fix: `the module was read up to here: ${stop ? stop.why : read.why}` });
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
