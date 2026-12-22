// SPDX-License-Identifier: Apache-2.0
// fromPyRequirements: a pip requirements or constraints file (requirements.txt, requirements.in) as a
// dependency doc. Text only: pip is never run, no index is contacted and no -r or -c file is read. Lines
// ending in \ go on; a # at a line's start or after a blank starts a comment. Written, under the file name:
//   per section (a run of whole-line comments starts one; its first line the heading, the rest a paragraph;
//   the lines before the first, "Requirements"): a table of package (code), version spec, extras, marker,
//   needed by (pip-tools "# via" comments) and note (a trailing comment), in file order
//   # Options     -r and -c files (named, never read), index hosts, other options, a count of --hash values
// A requirement by URL or -e keeps its URL as text with any user or password in it shown as "(hidden)";
// an index URL is shown by its host only. Every line, character and cell is drawn from the import's work
// meter (import-work.js); where it runs out the rest is left out, said in a last paragraph and the notice.
// The finished doc and its notices then go through the shared URL masking (maskDoc), which can only hide more.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { hideInText, hideLogin, maskDoc } from './masked-doc.js';
import { maskedImport } from './url-secret.js';

export const HIDDEN = '(hidden)';
const CUT = "The rest of this file was not read: the import's work budget ran out.";
const NAME = /^([A-Za-z0-9][A-Za-z0-9._-]*)[^\S\n]*(?:\[([^\]]*)\])?[^\S\n]*([^]*)$/;
const URLISH = /^(?:[a-z][\w+.-]*:\/\/|[a-z]+\+|\.{1,2}(?:[/\\]|$)|[/\\]|file:)/i;
const OPTION = /^-{1,2}[A-Za-z]/;
// A variable (${NAME}, the one form pip reads): no password to hide.
const PIP_VARIABLES = /^(?:\$\{[A-Z0-9_]+\})+$/;
const HEAD = ['Package', 'Version', 'Extras', 'Marker', 'Needed by', 'Note'];

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);

// The user and password run to the last @ before the host, as a browser reads a URL, so an @ left in
// a password is hidden with the rest of it, not shown as part of the host.
/** `url` with the user and password before its host shown as (hidden). */
export const hideCredentials = (url) => url.replace(/^([a-z][\w+.-]*:\/\/)([^/?#]*)@/i, (all, scheme, user) => (user === 'git' ? all : `${scheme}${HIDDEN}@`));
// Before a part of an address is taken (its host, a name, what stands before a ;), its login is hidden in one piece.
const noLogin = (text, one = true) => (/^(?:@\s*)?[a-z][\w+.-]*:\/\//i.test(text) ? hideLogin(text, { variables: PIP_VARIABLES, keep: 'git', one }) : text);
/** The host (and port) of `url`, without user or password; '' when it has none, (hidden) when its login holds a / ? or #: what comes before that is no host. */
const hostOf = (url) => (hideCredentials(noLogin(url)) === hideCredentials(url) ? /^[a-z][\w+.-]*:\/\/(?:[^/?#]*@)?([^/?#]*)/i.exec(url)?.[1] ?? '' : HIDDEN);

/** True when `text` reads as a requirements file: its first line that is not blank or a comment, in its first 4 kB, is a requirement or a pip option. */
export function looksLikeRequirements(text) {
  for (const raw of (typeof text === 'string' ? text : '').slice(0, 4096).split('\n')) {
    const line = raw.replace(/(?:^|\s)#.*$/, '').trim();
    if (line) return OPTION.test(line) || URLISH.test(line) || /^[A-Za-z0-9][\w.-]*\s*(?:\[[^\]]*\]\s*)?(?:$|[(;@<>!~]|==|===)/.test(line);
  }
  return true;
}

/**
 * A requirements file's text as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * `limits` are the import's limits or its meter. Never throws (URL masking that cannot finish is a usage failure,
 * decision 0022), reads no file and fetches nothing.
 */
export function fromPyRequirements(text, limits, options) {
  return maskedImport((source, budget, given) => maskDoc(readPyRequirements(source, budget, given), PIP_VARIABLES), text, limits, options);
}

function readPyRequirements(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  const sections = [{ title: '', words: [], rows: [] }];
  const options = [];
  let hashes = 0;
  let hashed = 0;
  let last = null; // the requirement row "# via" lines go to, until a blank or another line
  let via = false;
  let lineNo = 0;
  let cutAt = 0;
  let at = 0;
  let commentRun = false;
  const option = (name, value) => {
    if (name === '-r' || name === '--requirement') options.push([...t('Requirements from '), ...code(value), ...t(' (not read)')]);
    else if (name === '-c' || name === '--constraint') options.push([...t('Constraints from '), ...code(value), ...t(' (not read)')]);
    else if (name === '-i' || name === '--index-url') options.push([...t('Index: '), ...(hostOf(value) ? code(hostOf(value)) : t(HIDDEN))]);
    else if (name === '--extra-index-url') options.push([...t('Extra index: '), ...(hostOf(value) ? code(hostOf(value)) : t(HIDDEN))]);
    else options.push(code(value ? `${name} ${URLISH.test(value) && hostOf(value) ? hostOf(value) : value}` : name));
  };
  while (at < src.length) {
    // One logical line: physical lines joined where one ends in \, each charged by its length.
    const parts = [];
    const first = lineNo + 1;
    let more = true;
    while (more && at < src.length) {
      let end = src.indexOf('\n', at);
      if (end < 0) end = src.length;
      lineNo++;
      if (!meter.spend(1 + end - at)) {
        cutAt = first;
        break;
      }
      let piece = src.slice(at, end).replace(/\r$/, '');
      at = end + 1;
      more = piece.endsWith('\\') && !/(?:^|\s)#/.test(piece);
      if (more) piece = piece.slice(0, -1);
      parts.push(piece);
    }
    if (cutAt) break;
    const raw = parts.join('');
    const hash = /(?:^|\s)#/.exec(raw);
    const body = (hash ? raw.slice(0, hash.index) : raw).trim();
    const note = hash ? raw.slice(hash.index).trim().slice(1).trim() : '';
    if (!body) {
      if (!hash) {
        last = null;
        via = false;
        commentRun = false;
        continue;
      }
      // An indented comment right under a requirement is pip-tools' "# via" list, or more of it.
      if (last && /^\s/.test(raw) && (via || /^via\b/.test(note))) {
        const names = via ? note : note.slice(3).trim();
        via = true;
        for (const name of names.split(/,\s*/)) if (name.trim()) last.via.push(name.trim());
        continue;
      }
      last = null;
      via = false;
      if (!commentRun) sections.push({ title: '', words: [], rows: [] });
      commentRun = true;
      const section = sections.at(-1);
      if (!note) continue;
      if (!section.title) section.title = note;
      else section.words.push(note);
      continue;
    }
    commentRun = false;
    via = false;
    // Its words: the requirement, then any options it carries (--hash, --config-settings, …).
    const words = body.split(/\s+/);
    if (!meter.spend(words.length)) {
      cutAt = first;
      break;
    }
    let cut = words.findIndex((w) => OPTION.test(w));
    if (cut < 0) cut = words.length;
    const tail = words.slice(cut);
    let own = 0;
    for (let i = 0; i < tail.length; i++) if (/^--hash(?:=|$)/.test(tail[i])) own++;
    if (own) {
      hashes += own;
      hashed++;
    }
    if (cut === 0) {
      // A line of options: -r, -c, --index-url and the like, or -e with what it installs.
      const [name, inline] = tail[0].startsWith('--') && tail[0].includes('=') ? [tail[0].slice(0, tail[0].indexOf('=')), tail[0].slice(tail[0].indexOf('=') + 1)] : [tail[0], ''];
      const value = inline || (tail[1] && !OPTION.test(tail[1]) ? tail[1] : '');
      if (name === '-e' || name === '--editable') {
        last = requirement(value, true, note);
        sections.at(-1).rows.push(last);
      } else {
        option(name, value);
        last = null;
      }
      continue;
    }
    last = requirement(words.slice(0, cut).join(' '), false, note);
    sections.at(-1).rows.push(last);
  }

  const blocks = [];
  const readOver = meter.over;
  const spend = (n) => readOver || meter.spend(n);
  for (const s of sections) {
    if (!s.rows.length) {
      const words = [s.title, ...s.words].filter(Boolean).join(' ');
      if (words && spend(CELL_WORK)) blocks.push({ type: 'paragraph', content: t(words) });
      continue;
    }
    if (!spend(3 * HEAD.length * CELL_WORK)) break;
    blocks.push({ type: 'heading', level: 1, content: t(s.title || 'Requirements') });
    if (s.words.length) blocks.push({ type: 'paragraph', content: t(s.words.join(' ')) });
    const rows = [];
    for (const r of s.rows) {
      if (!spend(HEAD.length * CELL_WORK)) break;
      rows.push([code(r.name), t(r.spec), t(r.extras), code(r.marker), t(r.via.join(', ')), t(r.note)]);
    }
    blocks.push({ type: 'table', head: HEAD.map((h) => t(h)), rows });
    if (rows.length < s.rows.length) break;
  }
  if (hashes) options.push(t(`${hashes} --hash ${hashes === 1 ? 'value' : 'values'} on ${hashed} ${hashed === 1 ? 'requirement' : 'requirements'}, not listed`));
  if (options.length && spend(options.length * CELL_WORK)) {
    blocks.push({ type: 'heading', level: 1, content: t('Options') });
    blocks.push({ type: 'list', ordered: false, items: options.map((content) => ({ content })) });
  }
  const notices = [];
  if (cutAt || meter.over) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, cutAt || lineNo || 1, 1));
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}

/** One requirement's row: { name, spec, extras, marker, via, note } from its PEP 508 text (or an -e target). */
function requirement(text, editable, note) {
  const row = { name: '', spec: '', extras: '', marker: '', via: [], note };
  const urlish = URLISH.test(text);
  const m = urlish ? null : NAME.exec(text);
  let url = urlish ? text : '';
  if (m) {
    row.name = m[1];
    row.extras = (m[2] ?? '').split(',').map((e) => e.trim()).filter(Boolean).join(', ');
    let rest = m[3].startsWith('@') ? noLogin(m[3]) : m[3];
    const semi = rest.indexOf(';');
    // Not at a ; in the login of a second address.
    if (semi >= 0 && noLogin(rest, false).startsWith(rest.slice(0, semi + 1))) {
      row.marker = rest.slice(semi + 1).trim();
      rest = rest.slice(0, semi);
    }
    rest = rest.trim();
    if (rest.startsWith('@')) url = rest.slice(1).trim();
    else row.spec = rest.replace(/^\((.*)\)$/, '$1').trim();
  } else if (urlish) {
    // Its name from #egg=, else the last part of its path (or its host) up to a version, an ending or an @ref.
    url = hideCredentials(noLogin(url));
    const named = hideInText(url, PIP_VARIABLES).replace(`://${HIDDEN}@`, '://');
    const egg = /[#&]egg=([A-Za-z0-9._-]+)/.exec(named);
    const leaf = named.replace(/[?#].*$/, '').split(/[/\\:]/).filter(Boolean).at(-1) ?? '';
    row.name = egg ? egg[1] : leaf.includes(HIDDEN) ? '' : leaf.replace(/@.*$/, '').replace(/(?:\.git|\.whl|\.zip|\.tar\.gz)$/, '').replace(/-\d.*$/, '');
  } else {
    row.name = text;
    row.note = ['not read as a requirement', note].filter(Boolean).join('; ');
  }
  if (url) row.spec = `${editable ? 'editable ' : ''}${hideCredentials(url)}`;
  return row;
}
