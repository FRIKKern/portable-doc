// SPDX-License-Identifier: Apache-2.0
// fromTerraform: a Terraform module's .tf file (HCL) as a module reference doc, as terraform-docs writes one,
// without the tool. Text only: terraform is never run, no expression is evaluated, nothing is fetched or read.
// A small HCL reader of its own: top-level and nested blocks with their labels, name = value attributes (the
// value kept as written, its ( [ { counted, never recursed into), "strings" with ${…} and %{…} kept as written,
// <<EOF and <<-EOF heredocs (in both, $${ and %%{ read as the literal ${ and %{), and #, // and /* */ comments.
// Written, under the file name as the title:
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
import { hideAlso, maskDoc, secretSpans } from './masked-doc.js';
import { harmless, ruleFor } from './secret-floor.js';
import { isOpen, secretKind, secretSetting } from './secret-name.js';
import { maskedImport } from './url-secret.js';
import { safeUrl } from './util.js';

const { floor } = ruleFor('terraform');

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
const EXPRESSIONS = /^(?:\${1,2}\{[\w.()[\]*-]+\})+$/;
// Literal template sequences are plain text, not expressions.
const ONLY_EXPRESSIONS = /^(?:\$\{[\w.()[\]*-]+\})+$/;
const LITERAL = '$${';

// Whether a variable or an object's field holds a secret by its name. A field named key
// is an object's name in a bucket, and kms_key names one.
// Terraform's own names for a key that is kept elsewhere: the name of a key pair, the id of a KMS key.
const KEY_ELSEWHERE = /^(?:kms_)?key$|^(?:(?:aws|ssh|ec2|node|kms|cache|log|customer|master)_)*key_(?:name|pair|pair_name|id|arn|alias|usage|spec)$/i;
const secretHere = (name) => floor(name) || (secretKind(name) === 'secret' && !KEY_ELSEWHERE.test(name));
// A map or a list under a name that says something of secrets holds them: secrets_by_env.
const groupHere = (name, toks) => /passw|secret|token|credential/i.test(name) && secretKind(name) !== '' && !KEY_ELSEWHERE.test(name) && /^[[{]$/.test(toks?.[0]?.v ?? '');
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
const ESCAPES = /\\(u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|.)|([$%])\2\{/g;
const readEscape = (e) => ({ n: '\n', t: '\t', r: '\r' })[e] ?? (e.length > 1 ? String.fromCodePoint(Math.min(parseInt(e.slice(1), 16), 0x10ffff)) : e);
// A quoted string's value: its \ escapes and its $${ and %%{ read in one pass from the left, so \$${ is $ then ${.
const unquote = (raw) => raw.slice(1, -1).replace(ESCAPES, (_, e, sign) => (sign ? `${sign}{` : readEscape(e)));

// What is secret in the addresses of a string or heredoc when literal template sequences are told from expressions:
// spans in its value. `raw` is the string in its quotes, or with `lines` the heredoc's lines.
function textSpans(raw, lines) {
  const twice = []; // where the text read here has a sign more than the value: $${ for ${
  let longer = 0;
  const read = (all, e, sign, at) => {
    const value = sign ? `${sign}{` : readEscape(e);
    if (sign) twice.push(at + longer);
    longer += value.length + (sign ? 1 : 0) - all.length;
    return sign + value;
  };
  const text = lines ? raw.replace(/([$%])\1\{/g, (all, sign, at) => read(all, '', sign, at)) : raw.slice(1, -1).replace(ESCAPES, (all, e, sign = '', at) => read(all, e, sign, at));
  let k = 0;
  const inValue = (p) => {
    while (k < twice.length && twice[k] < p) k++;
    return p - k;
  };
  return secretSpans(text, ONLY_EXPRESSIONS).map(({ start, end }) => ({ start: inValue(start), end: inValue(end) }));
}

// `s` in one line, as words() gives it, with `spans` of it, in order, hidden beside what is secret in that line itself.
function shownLine(s, spans = []) {
  const line = words(s);
  if (!spans.length) return line;
  // A run of blanks is one in the line, and none before its first word.
  const runs = s.matchAll(/\s+/g);
  let run = runs.next().value;
  let shorter = 0; // how much shorter the line is, up to the run
  const place = (p, after) => {
    for (; run && run.index + run[0].length <= p; run = runs.next().value) shorter += run[0].length - (run.index ? 1 : 0);
    // Inside a run: before its one blank, or after it.
    const at = run && run.index < p ? run.index + (after && run.index ? 1 : 0) : p;
    return Math.min(at - shorter, line.length);
  };
  return hideAlso(line, spans.map(({ start, end }) => ({ start: place(start, true), end: place(end, false) })).filter(({ start, end }) => end > start), [EXPRESSIONS, ONLY_EXPRESSIONS]);
}

// A heredoc's lines, a <<- one's common indent taken off.
function heredocValue(body, strip) {
  if (!strip) return body;
  const lines = body.split('\n');
  let indent = Infinity;
  for (const l of lines) if (l.trim()) indent = Math.min(indent, l.search(/\S/));
  return indent === Infinity ? body : lines.map((l) => l.slice(indent)).join('\n');
}

/** The tokens of `src`, each { k: 'nl' | 'str' | 'name' | 'num' | 'punct', v, at, end, line } and a str's `spans` (textSpans), charged to `meter`; `stop` (with its line) set where it could not go on. */
function tokenize(src, meter) {
  const out = [];
  let at = 0;
  let line = 1;
  const stopped = (stop) => ({ out, stop: { ...stop, at, line }, line });
  while (at < src.length) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(src);
    if (!m) return stopped({ why: 'a character HCL does not use' });
    let end = at + m[0].length;
    let tok = null;
    if (m[3]) {
      const close = src.indexOf('*/', at + 2);
      end = close === -1 ? src.length : close + 2;
      if (src.slice(at, end).includes('\n')) tok = { k: 'nl', v: '\n' };
    } else if (m[4]) {
      end = stringEnd(src, at, meter);
      if (end < 0) return stopped(end === -2 ? { budget: true } : { why: 'a string that is never closed' });
      const raw = src.slice(at, end);
      tok = { k: 'str', v: unquote(raw), spans: raw.includes(LITERAL) ? textSpans(raw) : [] };
    } else if (m[6]) {
      const close = new RegExp(`^[ \\t]*${m[6]}[ \\t]*\\r?$`, 'gm');
      close.lastIndex = end;
      const found = close.exec(src);
      if (!meter.spend(TOKEN_WORK + (found ? found.index + found[0].length : src.length) - at)) return stopped({ budget: true });
      if (!found) return stopped({ why: 'a heredoc that is never closed' });
      const lines = heredocValue(src.slice(end, Math.max(end, found.index - 1)), m[5] === '-');
      tok = { k: 'str', v: literal(lines), spans: lines.includes(LITERAL) ? textSpans(lines, true) : [] };
      end = found.index + found[0].length;
    } else if (!m[1]) tok = { k: m[2] ? 'nl' : m[7] ? 'name' : m[8] ? 'num' : 'punct', v: m[0] };
    if (!meter.spend(TOKEN_WORK + (m[4] || m[6] ? 0 : end - at))) return stopped({ budget: true });
    if (tok) out.push({ ...tok, at, end, line });
    line += m[2] ? 1 : m[1] || m[7] || m[8] || m[9] ? 0 : src.slice(at, end).split('\n').length - 1;
    at = end;
  }
  return { out, stop: null, line };
}

// A multiline comment, read as a line end.
const isComment = (tok) => tok?.k === 'nl' && tok.end - tok.at > 2;

// The place of the token after `i`, past multiline comments.
function pastComments(toks, i) {
  let next = i + 1;
  while (isComment(toks[next])) next++;
  return next;
}

/** The blocks in `tokens`, each { type, labels, attrs: Map name → { raw, str, spans, toks }, blocks, tok: its token }, nested by a stack, never by recursion. */
function parse(tokens, src) {
  const top = { blocks: [], attrs: new Map() };
  const stack = [top];
  let i = 0;
  let why = '';
  while (i < tokens.length) {
    const tok = tokens[i];
    const body = stack.at(-1);
    if (tok.v === 'sensitive' && tok.k === 'name') {
      // sensitive = true may have multiline comments around =.
      const sign = pastComments(tokens, i);
      const value = pastComments(tokens, sign);
      if (tokens[sign]?.v === '=' && value > i + 2 && tokens[value]?.v !== 'false') body.attrs.sensitiveToo = true;
    }
    if (tok.k === 'nl') i++;
    else if (tok.v === '}' && tok.k === 'punct' && stack.length > 1) (stack.pop(), i++);
    else if (tok.k === 'name' && tokens[i + 1]?.v === '=' && tokens[i + 1].k === 'punct') {
      // An attribute's value: to the line end or the body's } at depth 0, ( [ { counted.
      const from = (i += 2);
      for (let depth = 0; i < tokens.length && !(depth === 0 && (tokens[i].k === 'nl' || (tokens[i].k === 'punct' && tokens[i].v === '}'))); i++) {
        if (tokens[i].k === 'punct') depth += '([{'.includes(tokens[i].v) ? 1 : ')]}'.includes(tokens[i].v) ? -1 : 0;
      }
      const toks = tokens.slice(from, i);
      if (!toks.length) return { top, done: from, why: 'an attribute with no value' };
      body.attrs.set(tok.v, { raw: src.slice(toks[0].at, toks.at(-1).end), str: toks.length === 1 && toks[0].k === 'str' ? toks[0].v : null, spans: toks[0].spans, toks });
    } else if (tok.k === 'name') {
      const block = { type: tok.v, labels: [], attrs: new Map(), blocks: [], tok: i };
      for (i++; tokens[i]?.k === 'str' || tokens[i]?.k === 'name'; i++) block.labels.push(tokens[i].v);
      if (tokens[i]?.v !== '{') return { top, done: i, why: 'expected {' };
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
    else if (depth === 1 && toks[k + 1]?.k === 'punct' && '=:'.includes(toks[k + 1].v) && toks[k + 2]?.k === 'str') out[toks[k].v] = toks[k + 2];
  }
  return out;
}

// Which of `toks` are a text or a number that is secret: every one when `secret`, else those under a field with a secret
// name. An empty text, a reference, a bool and null are none, nor a number of one or two digits but under sensitive = true. With `more`, multiline
// comments do not break a field or
// value, and literal template sequences are read as text.
function secretToks({ raw, toks, name }, secret, more) {
  const found = new Set();
  const open = []; // for each ( [ {: what held around it
  // Secret by sensitive = true ('marked': any number too), by the import's own list ('list'; in both, a text is shown only
  // when harmless), by the shared rule ('rule'), or not.
  let all = secret; // everything here is secret
  let own = secret; // this field is
  let named = name; // what this value is called
  let loose = false; // by a name that may also name a group of settings
  let part = 'value'; // or 'name', where a field's name can stand, or '=', between the two
  for (let i = 0; i < toks.length; i++) {
    const { k, v } = toks[i];
    const is = (signs) => k === 'punct' && signs.includes(v);
    if (more && !all && isComment(toks[i])) continue;
    const sign = more && !all && part === 'name' && (k === 'name' || k === 'str') ? pastComments(toks, i) : i + 1;
    if (is('([{')) {
      open.push([all, own]);
      // The fields of an object named auth (basic_auth = { user = … }) go by their own names.
      if (v === '{' && !all && loose) own = false;
      all = own;
      part = 'name';
    } else if (is(')]}')) ([all, own] = open.pop() ?? [all, own]), (part = 'value');
    else if (is(',') || (k === 'nl' && part === 'value' && open.length)) (own = all), (part = 'name');
    else if (part === 'name' && k !== 'nl' && toks[sign]?.k === 'punct' && '=:'.includes(toks[sign].v)) (own = all === 'marked' || all === 'list' ? all : floor(v) ? 'list' : all || ((secretHere(v) || groupHere(v, [toks[sign + 1]])) && 'rule')), (loose = !floor(v) && /auth|session|cookie/i.test(v) && secretKind(v.replace(/o?auth\d?|sessions?|cookies?/gi, '')) === ''), (named = v), (part = '=');
    else if (k !== 'nl' && !(part === '=' && is('=:'))) {
      part = 'value';
      // A name about a secret (token_ttl) shows only what fits it.
      const hide = (own === 'marked' || own === 'list' ? v.includes('{') || !harmless(floor(named ?? '') ? named : '', v) : own && !isOpen(v)) || (secretKind(named ?? '') === 'about' && !KEY_ELSEWHERE.test(named) && secretSetting(named, v));
      if (k === 'num' && hide && (own === 'marked' || /^\d{3,}$/.test(v))) found.add(i);
      if (k === 'str' && hide && v && (!EXPRESSIONS.test(v) || (more && raw.slice(toks[i].at - toks[0].at, toks[i].end - toks[0].at).includes(LITERAL)))) found.add(i);
    }
  }
  return found;
}

// A default (or a type, for the defaults in its optional()) in one line, each text in it that is secret shown as
// (hidden). `secret` hides them all; so does `secretToo`, joined with what is found with more at the end.
function shownDefault(attr, secret, secretToo) {
  const { raw, toks } = attr;
  const first = secretToks(attr, secret, false);
  const also = [secretToks(attr, secret, true), secretToks(attr, secretToo ? 'marked' : secret, true), secretToks(attr, secretToo ? 'marked' : secret, false)];
  const start = toks[0].at;
  let out = '';
  let at = start;
  const spans = [];
  for (const [i, tok] of toks.entries()) {
    if (first.has(i)) (out += `${raw.slice(at - start, tok.at - start)}(hidden)`), (at = tok.end);
    else if (also.some((found) => found.has(i))) spans.push({ start: out.length + tok.at - at, end: out.length + tok.end - at });
  }
  return shownLine(out + raw.slice(at - start), spans);
}

/**
 * A Terraform .tf file's text as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * `limits` are the import's limits or its meter. Never throws (URL masking that cannot finish is a usage failure,
 * decision 0022), reads no file and fetches nothing.
 */
export function fromTerraform(text, limits, options) {
  return maskedImport((source, budget, given) => maskDoc(readTerraform(source, budget, given), [EXPRESSIONS, ONLY_EXPRESSIONS], { rows: false }), text, limits, options);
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
  const desc = (a) => (a.get('description')?.str != null && spend(a.get('description').str.length) ? t(shownLine(a.get('description').str, a.get('description').spans)) : []);
  const flag = (a, key, value, word) => (a.get(key)?.raw === value || (key === 'sensitive' && a.sensitiveToo) ? t(word) : []);
  function section(heading, head, rows) {
    if (!rows.length || !spend((rows.length + 1) * (head?.length ?? 1) * CELL_WORK)) return;
    blocks.push({ type: 'heading', level: 1, content: t(heading) });
    blocks.push(head ? { type: 'table', head: head.map((h) => t(h)), rows: rows.map((r) => r()) } : { type: 'list', ordered: false, items: rows.map((r) => ({ content: r() })) });
  }

  const requirements = [];
  for (const tf of of('terraform')) {
    const version = tf.attrs.get('required_version');
    if (version?.str != null) requirements.push(() => [t('terraform'), [], code(shownLine(version.str, version.spans))]);
    for (const rp of tf.blocks.filter((b) => b.type === 'required_providers')) {
      for (const [name, v] of rp.attrs) {
        const f = v.str != null ? { version: { v: v.str, spans: v.spans } } : fields(v.toks);
        requirements.push(() => [t(name), ...[f.source, f.version].map((one) => (one?.v ? code(shownLine(one.v, one.spans)) : []))]);
      }
    }
  }
  section('Requirements', ['Name', 'Source', 'Version'], requirements);
  section('Variables', ['Name', 'Type', 'Default', 'Sensitive', 'Nullable', 'Description'], named('variable').map((v) => ({ ...v, secret: YES.test(v.a.get('sensitive')?.raw) ? 'marked' : floor(v.name) ? 'list' : (secretHere(v.name) || groupHere(v.name, v.a.get('default')?.toks)) && 'rule' })).map((v) => () => [
    t(v.name), v.a.has('type') ? code(shownDefault(v.a.get('type'), v.a.get('type').toks.length > 1 && v.secret, v.a.sensitiveToo && v.a.get('type').toks.length > 1)) : [], v.a.has('default') ? code(shownDefault({ ...v.a.get('default'), name: v.name }, v.secret, v.a.sensitiveToo)) : t('required'), flag(v.a, 'sensitive', 'true', 'yes'), flag(v.a, 'nullable', 'false', 'no'), desc(v.a),
  ]));
  section('Outputs', ['Name', 'Description', 'Sensitive'], named('output').map((o) => () => [t(o.name), desc(o.a), flag(o.a, 'sensitive', 'true', 'yes')]));
  const resources = read.top.blocks.filter((b) => b.type === 'resource' || b.type === 'data');
  section('Resources', null, resources.map((b) => () => code([b.type === 'data' ? 'data' : '', ...b.labels].filter(Boolean).join('.'))));
  section('Modules', null, of('module').map((b) => () => {
    const { str, spans = [] } = b.attrs.get('source') ?? {};
    const source = spans.length ? shownLine(str ?? '', spans) : str ?? '';
    // An address with something hidden in it here is no link.
    const href = !spans.length && /^https:\/\//i.test(source) ? safeUrl(source) : null;
    return [...code(b.labels[0] ?? ''), ...(source ? t(': ') : []), ...(href ? [{ type: 'link', href, children: t(words(source)) }] : code(source))];
  }));

  // The other blocks Terraform has.
  const OTHER_BLOCKS = new Set(['locals', 'provider', 'moved', 'import', 'removed', 'check', 'run', 'mock_provider', 'variables', 'backend', 'ephemeral']);
  const kept = new Set(['terraform', 'variable', 'output', 'resource', 'data', 'module']);
  for (const [type, all] of groups) {
    if (kept.has(type) || !spend(CELL_WORK)) continue;
    notices.push({ code: LEFT_OUT, path: '', line: lineAt(all[0].tok), fix: `${OTHER_BLOCKS.has(type) ? type : 'other'} blocks are not part of a module reference: ${all.length} left out` });
  }
  if (meter.over || stop?.budget) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, stop?.line ?? lineAt(read.done), last));
  } else if (stop || read.why) {
    notices.push({ code: SYNTAX, path: '', line: stop ? stop.line : lineAt(read.done), fix: `the module was read up to here: ${stop ? stop.why : read.why}` });
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
