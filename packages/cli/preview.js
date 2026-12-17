// SPDX-License-Identifier: Apache-2.0
// `portable-doc preview`: one doc, rendered by @portable-doc/react, served on
// 127.0.0.1 and reloaded through server-sent events whenever its file changes.
// It serves the page, its stylesheet and the event stream, and nothing else.
// Given a folder, the page is an index of its docs, each served at /doc/<name>, with a search
// box that asks /search, which ranks the docs' sections as `portable-doc search` does.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { anchors } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { edges } from './commands/graph.js';
import { outline } from './commands/outline.js';
import { HEALTH_BATCH, HEALTH_LIMIT, healthOf, healthOptions } from './preview-health.js';
import { lintBox } from './preview-lint.js';
import { SEARCH_SCRIPT, searchResults } from './preview-search.js';
import { createIndex } from './search-index.js';
import { readWords, stylesheet } from './shared.js';
import { explainError, shown } from './words.js';

const HOST = '127.0.0.1';
// A watch failure in plain words where the code has them (EPERM, ENOENT, EACCES), else its message.
const watchWords = (error) => readWords({ code: error?.code, message: error?.message ?? error });
// A listen failure in plain words where the code has them, else its message.
const LISTEN_WORDS = { EADDRINUSE: 'the port is in use', EACCES: 'permission denied', EADDRNOTAVAIL: 'the address is not available' };
const listenWords = (error) => (Object.hasOwn(LISTEN_WORDS, error?.code ?? '') ? LISTEN_WORDS[error.code] : shown(error?.message));
// How long stopping waits for open /events streams to take their end. Only a client that
// never reads uses it up; it is a deadline on that wait, not a measure of work.
export const CLOSE_GRACE_MS = 1000;

// The longest wait setTimeout takes: past it, Node waits 1 ms instead.
export const MAX_GRACE_MS = 2_147_483_647;

/**
 * The command's grace, from PORTABLE_DOC_CLOSE_GRACE_MS: CLOSE_GRACE_MS when it is unset or
 * empty, else a whole number of milliseconds from 0 to MAX_GRACE_MS. Anything else throws, naming it.
 */
export function closeGraceMs(env = process.env) {
  const value = env.PORTABLE_DOC_CLOSE_GRACE_MS ?? '';
  if (value === '') return CLOSE_GRACE_MS;
  if (/^\d+$/.test(value) && Number(value) <= MAX_GRACE_MS) return Number(value);
  throw new Error(`PORTABLE_DOC_CLOSE_GRACE_MS must be a whole number of milliseconds from 0 to ${MAX_GRACE_MS}, not "${shown(value)}"`);
}
const DEFAULT_PORT = 4317;
const DEBOUNCE_MS = 120;
// How often preview looks at its doc files itself, in case the watch is late or drops an event.
const POLL_MS = 1000;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The page's views: the rendered doc, and the doc as @portable-doc/text writes it.
const VIEWS = { render: 'Render', markdown: 'Markdown', text: 'Text' };

/** A page URL as { path, view }: no query is the render view, `?view=<name>` a named one, anything else null. */
function viewOf(url) {
  const q = url.indexOf('?');
  if (q < 0) return { path: url, view: 'render' };
  const view = /^\?view=(markdown|text)$/.exec(url.slice(q))?.[1] ?? null;
  return { path: url.slice(0, q), view };
}

/** One doc's page in `view`: the render's html, or its Markdown or text escaped in a pre. */
function viewPage(state, view, where) {
  const text = view === 'render' ? null : state[view];
  const body = view === 'render' ? state.body : text === null ? null : `<pre class="pd-source">${esc(text)}</pre>`;
  return { ...state, body, view, where };
}

/**
 * The doc's problems as explain words, one list of lines per problem ([] when it is valid),
 * and `more`: how many errors past MAX_ERRORS validate only counted.
 */
function problemsOf(input) {
  if (input.failure) return { problems: [[`${input.name}: ${input.failure.message}`]], more: 0 };
  const result = validate(input.doc);
  return result.ok ? { problems: [], more: 0 } : { problems: result.errors.map((e) => explainError(e, input.doc)), more: result.more ?? 0 };
}

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const titleOf = (doc) => (isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '');

/** The anchor of the heading at or before the block at `at`, as headingIds writes it; '' when none is. */
function headingAt(doc, at) {
  const blocks = blocksOf(doc);
  const rank = new Map();
  eachBlock(blocks, (_, p) => rank.set(p, rank.size));
  const heads = outline(blocks);
  const ids = anchors(heads);
  let near = at; // a mark's or nested value's path: the block that holds it
  while (near && !rank.has(near)) near = near.slice(0, near.lastIndexOf('/'));
  const mine = rank.get(near) ?? -1;
  let id = '';
  heads.forEach((h, i) => {
    if ((rank.get(h.path) ?? Infinity) <= mine) id = ids[i];
  });
  return id;
}

/**
 * The links among a folder's docs ([[name, { state }]]), by the graph command's edges: { out, in } per name,
 * and `back`, per name its backlinks { from, title, href, text }, href the linking doc's page at the heading holding the link.
 */
function folderLinks(folder, docs) {
  const named = docs.filter(([, d]) => d.state.doc !== null).map(([name, d]) => ({ name, file: path.join(folder, name), doc: d.state.doc }));
  const nameOf = new Map(named.map((d) => [d.file, d]));
  const counts = new Map(docs.map(([name]) => [name, { out: 0, in: 0 }]));
  const back = new Map(docs.map(([name]) => [name, []]));
  for (const e of edges(named)) {
    const from = nameOf.get(e.from);
    const to = nameOf.get(e.to).name;
    counts.get(from.name).out++;
    counts.get(to).in++;
    const id = headingAt(from.doc, e.path);
    back.get(to).push({ from: from.name, title: titleOf(from.doc), href: `/doc/${encodeURIComponent(from.name)}${id ? `#${encodeURIComponent(id)}` : ''}`, text: e.text });
  }
  return { counts, back };
}

/** A folder doc page's end: the docs that link to it, each at the heading that holds its link. */
function backlinksHtml(list) {
  const items = list.map((b) => `<li><a href="${esc(b.href)}">${esc(b.title || b.from)}</a>${b.text ? ` <span>${esc(b.text)}</span>` : ''}</li>`);
  return `<section class="pd-backlinks">
<h2>Linked from</h2>
${items.length ? `<ul>${items.join('')}</ul>` : '<p>No other doc in this folder links here.</p>'}
</section>\n`;
}

function pageHtml({ title, problems, more = 0, notices = [], lint = '', watch, body, nonce, view = 'render', where = '/', backlinks = '' }) {
  // The lost watch is its own line: it hides nothing, and the doc's problems stay as they were.
  const notice = watch ? `<p class="pd-watch" role="alert">${esc(watch)}</p>\n` : '';
  // A Markdown file's import notices, in the box the problems use: what the import kept or changed.
  const imported = notices.length
    ? `<section class="pd-problems pd-notices" role="status">
<h2>${notices.length === 1 ? '1 import notice' : `${notices.length} import notices`}</h2>
<ol>${notices.map((line) => `<li><p>${esc(line)}</p></li>`).join('')}</ol>
</section>\n`
    : '';
  const reasons = problems.length
    ? `<section class="pd-problems" role="alert" id="pd-validate">
<h2>${problems.length + more === 1 ? '1 problem' : `${problems.length + more} problems`}, so this version is not shown</h2>
<ol>${problems.map((lines) => `<li>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}</li>`).join('')}${
        more ? `<li><p>${more} more ${more === 1 ? 'error' : 'errors'}, not listed</p></li>` : ''
      }</ol>
<p>${body ? 'Below is the last version that rendered.' : 'Nothing has rendered yet.'}</p>
</section>`
    : '';
  const views = `<nav class="pd-views">${Object.entries(VIEWS)
    .map(([name, label]) => `<a href="${esc(name === 'render' ? where : `${where}?view=${name}`)}"${name === view ? ' aria-current="page"' : ''}>${label}</a>`)
    .join(' ')}</nav>\n`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<link rel="stylesheet" href="/paper-surface.css">
<style>
body { margin: 0; padding: 2rem 1rem; background: Canvas; color: CanvasText; }
main { max-width: 48rem; margin: 0 auto; }
.pd-problems { font: 15px/1.5 system-ui, sans-serif; border: 1px solid #c2410c; border-radius: 6px; padding: 0.5rem 1rem; margin-bottom: 2rem; }
.pd-problems h2 { font-size: 1rem; margin: 0.5rem 0; }
.pd-problems li p { margin: 0.25rem 0; overflow-wrap: anywhere; }
.pd-watch { font: 15px/1.5 system-ui, sans-serif; border: 1px solid #c2410c; border-radius: 6px; padding: 0.5rem 1rem; margin: 0 0 1rem; overflow-wrap: anywhere; }
.pd-views { font: 15px/1.5 system-ui, sans-serif; margin: 0 0 1.5rem; }
.pd-views a { margin-right: 0.75rem; }
.pd-views a[aria-current] { font-weight: 600; text-decoration: none; }
.pd-source { font: 14px/1.5 ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
.pd-backlinks { font: 15px/1.5 system-ui, sans-serif; border-top: 1px solid GrayText; margin-top: 2rem; overflow-wrap: anywhere; }
.pd-backlinks h2 { font-size: 1rem; }
</style>
<script nonce="${nonce}">
const dark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => { document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'; };
theme();
dark.addEventListener('change', theme);
new EventSource('/events').addEventListener('reload', () => location.reload());
</script>
</head>
<body>
<main>
${views}${notice}${imported}${reasons}${lint ? `<div id="pd-lint">${lint}</div>` : ''}${body ?? ''}
${backlinks}</main>
</body>
</html>
`;
}

// The folder page's lists: all docs by name, only those with a problem ("Needs work"), most problems first, or both.
const LISTS = { '/': {}, '/?only=needs-work': { only: true }, '/?sort=problems': { sort: true }, '/?only=needs-work&sort=problems': { only: true, sort: true } };
const listUrl = ({ only, sort }) => Object.keys(LISTS).find((url) => !!LISTS[url].only === !!only && !!LISTS[url].sort === !!sort);

/** A doc's health badges on the folder page, each check with problems linked to the doc at its first one. */
function badgesHtml(name, h, pending) {
  if (!h) return `<span class="pd-health">${pending ? 'counting' : `not counted (past ${HEALTH_LIMIT} docs)`}</span>`;
  if (h.large || h.failed || h.unread) return `<span class="pd-health">${h.large ? 'too large to count' : h.failed ? 'could not count' : 'unreadable'}</span>`;
  const doc = `/doc/${encodeURIComponent(name)}`;
  const badges = Object.entries(h.checks)
    .filter(([, c]) => c.n)
    .map(([check, c]) => `<a class="pd-badge" href="${esc(c.anchor ? `${doc}#${encodeURIComponent(c.anchor)}` : doc)}">${check} ${c.n}</a>`);
  const use = h.use === null ? '' : ` <span class="pd-use">budget ${h.use}% used</span>`;
  return `<span class="pd-health" data-problems="${h.total}">${badges.join(' ') || 'clean'}${use}</span>`;
}

function indexHtml({ title, docs, counts, health, pending, list, watch, nonce }) {
  const notice = watch ? `<p class="pd-watch" role="alert">${esc(watch)}</p>\n` : '';
  // A doc not counted yet is never hidden as clean; unknown counts sort last.
  const total = (name) => health.get(name)?.total ?? -1;
  const shownDocs = docs.filter(([name]) => !list.only || total(name) !== 0);
  if (list.sort) shownDocs.sort(([a], [b]) => total(b) - total(a) || (a < b ? -1 : 1));
  const rows = shownDocs.map(([name, { state }]) => {
    const count = state.problems.length + state.more;
    const status = count ? `${count} ${count === 1 ? 'error' : 'errors'}` : 'ok';
    const heading = titleOf(state.doc);
    const links = counts.get(name);
    const orphan = links.in ? '' : ' <span class="pd-orphan">orphan</span>';
    return `<li>${badgesHtml(name, health.get(name), pending(name))}<a href="/doc/${esc(encodeURIComponent(name))}">${esc(name)}</a> <span>${status}</span>${heading ? ` <span class="pd-title">${esc(heading)}</span>` : ''} <span class="pd-links">${links.out} out, ${links.in} in</span>${orphan}</li>`;
  });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<style>
body { margin: 0; padding: 2rem 1rem; background: Canvas; color: CanvasText; font: 15px/1.5 system-ui, sans-serif; }
main { max-width: 48rem; margin: 0 auto; }
li { overflow-wrap: anywhere; }
.pd-watch { border: 1px solid #c2410c; border-radius: 6px; padding: 0.5rem 1rem; margin: 0 0 1rem; overflow-wrap: anywhere; }
.pd-title { font-weight: 600; }
.pd-links { color: GrayText; }
.pd-orphan, .pd-badge { border: 1px solid #c2410c; border-radius: 4px; padding: 0 0.25rem; font-size: 0.85em; }
.pd-health { color: GrayText; float: right; margin-left: 0.5rem; }
.pd-use { font-size: 0.85em; }
.pd-badge { color: CanvasText; text-decoration: none; }
.pd-lists a { margin-right: 0.75rem; }
#pd-search { font: inherit; width: 100%; box-sizing: border-box; padding: 0.25rem 0.5rem; margin: 0 0 1rem; }
#pd-results p { margin: 0.25rem 0 0.75rem; }
</style>
<script nonce="${nonce}">
new EventSource('/events').addEventListener('reload', () => location.reload());
</script>
<script src="/preview-search.js" nonce="${nonce}" defer></script>
</head>
<body>
<main>
${notice}<h1>${esc(title)}</h1>
<input type="search" id="pd-search" placeholder="Search the sections of these docs" aria-label="Search the sections of these docs" autocomplete="off">
<div id="pd-results" aria-live="polite" hidden></div>
<p class="pd-lists"><a href="${listUrl({ ...list, only: !list.only })}"${list.only ? ' aria-current="true"' : ''}>Needs work</a> <a href="${listUrl({ ...list, sort: !list.sort })}">${list.sort ? 'Sort by name' : 'Sort by problem count'}</a></p>
<div id="pd-docs">
${rows.length ? `<ul>${rows.join('')}</ul>` : docs.length ? '<p>No doc here needs work.</p>' : '<p>No .json docs in this folder yet.</p>'}
</div>
</main>
</body>
</html>
`;
}

const isFolder = (file) => {
  try {
    return fs.statSync(file).isDirectory();
  } catch {
    return false;
  }
};

/**
 * Serve `file` until stopped. `deps` are the CLI's own `load` (read + parse,
 * with explain's words for a failure) and `renderHtml`, so the page says and
 * shows exactly what `explain` and `render --format html` do.
 * A load may add `notices`, lines shown above the page (a Markdown file's import notices).
 * When `file` is a folder, `/` lists its .json docs, each served at /doc/<name>.
 * Resolves to { url, close({ graceMs }), waiting() } once it listens; `port` undefined tries 4317, then any free port.
 * `watch` is fs.watch, replaceable in tests; `pollMs` is how often the files are looked at too, Infinity for never.
 */
export async function startPreview({ file, port, load, renderHtml, io, watch = fs.watch, pollMs = POLL_MS }) {
  const css = stylesheet();
  const many = isFolder(file);
  const clients = new Set();
  let version = 0;
  let notice = null;

  const reload = () => {
    version++;
    for (const res of clients) res.write(`event: reload\ndata: ${version}\n\n`);
  };

  // Folder mode: every doc's sections, as `portable-doc search` ranks them. Each load replaces its doc's own.
  const index = many ? createIndex() : null;
  const indexed = (name, doc) => {
    try {
      if (doc !== null) return void index.set(name, blocksOf(doc));
    } catch {
      // Blocks too broken to read as text: the doc has no sections to search until it is fixed.
    }
    index.remove(name);
  };

  // Folder mode: each doc's counts by check's checks, queued by name and worked out HEALTH_BATCH at a time once
  // the page listens, so it serves while they run; only the first HEALTH_LIMIT docs counted get them.
  const health = new Map();
  const queued = new Set();
  let options = null; // check's options, read from portable-doc.json at the first count
  let listening = false;
  let draining = false;
  const anchorAt = (name) => (check, at, checks) =>
    check === 'validate' ? 'pd-validate' : check === 'lint' && !checks.validate.n ? 'pd-lint' : headingAt(docs.get(name).state.doc, at);
  const drain = () => {
    if (!listening || draining || !queued.size) return;
    draining = true;
    setImmediate(() => {
      options ??= healthOptions(folder);
      for (const name of [...queued].slice(0, HEALTH_BATCH)) {
        queued.delete(name);
        const d = docs.get(name);
        if (!d) health.delete(name);
        else if (health.has(name) || health.size < HEALTH_LIMIT) {
          try {
            health.set(name, healthOf(path.join(folder, name), d.state.doc, options, anchorAt(name)));
          } catch {
            health.set(name, { failed: true, total: 0 });
          }
        }
      }
      draining = false;
      if (queued.size) drain();
      else reload();
    });
  };
  const count = (names) => {
    for (const name of names) queued.add(name);
    drain();
  };

  // One doc's state, refreshed one load at a time: a change during a load runs it again.
  // `name` is a folder doc's name, whose sections the index then follows.
  const docOf = (docFile, name = null) => {
    const state = { title: path.basename(docFile), doc: null, problems: [], more: 0, notices: [], lint: '', body: null, markdown: null, text: null };
    let running = null;
    let again = false;
    async function refresh() {
      if (running) return void (again = true);
      running = (async () => {
        do {
          again = false;
          const input = await load(docFile, io);
          const { problems, more } = problemsOf(input);
          // lint reads a valid doc only; a broken one has explain's errors instead.
          const lint = problems.length ? '' : lintBox(input.doc);
          if (!problems.length) {
            try {
              state.markdown = toMarkdown(input.doc);
              state.text = toPlainText(input.doc);
            } catch (error) {
              problems.push([`${input.name}: the text writer failed: ${shown(error?.message ?? error)}`]);
            }
          }
          if (!problems.length) {
            try {
              const r = await renderHtml(input.doc, { headingIds: true });
              if (r.html) state.body = r.html;
              else problems.push([`${input.name}: ${r.missing}`]);
            } catch (error) {
              problems.push([`${input.name}: the renderer failed: ${shown(error?.message ?? error)}`]);
            }
          }
          // The links read the doc as it is now, even one with problems; a file that is not a doc has none.
          state.doc = input.failure ? null : input.doc;
          state.problems = problems;
          state.more = more;
          state.notices = input.notices ?? [];
          state.lint = lint;
          if (index && docs.get(name)?.state === state) indexed(name, state.doc), count([name]);
          reload();
        } while (again);
      })();
      try {
        await running;
      } finally {
        running = null;
      }
    }
    return { state, refresh };
  };

  // Watch the directory, not the file: an editor that saves by renaming a new
  // file over the old one replaces the inode a file watch would hold.
  const folder = many ? path.resolve(file) : path.dirname(path.resolve(file));
  // Folder mode: the docs by file name. Only a plain .json file directly in the folder is one.
  const docs = new Map();
  const isDirect = (name) => typeof name === 'string' && name.length > 0 && name !== '.' && name !== '..' && path.basename(name) === name;
  const isDoc = (name) => {
    if (!isDirect(name) || !name.endsWith('.json')) return false;
    try {
      return fs.lstatSync(path.join(folder, name)).isFile();
    } catch {
      return false;
    }
  };
  const sync = async (name) => {
    if (!isDoc(name)) return void (docs.delete(name) && (index.remove(name), health.delete(name), reload()));
    if (!docs.has(name)) docs.set(name, docOf(path.join(file, name), name));
    await docs.get(name).refresh();
  };
  const rescan = async () => {
    let names = [];
    try {
      names = fs.readdirSync(folder).filter(isDoc).sort();
    } catch {
      // The folder is gone: the watcher's error says so.
    }
    for (const name of [...docs.keys()]) {
      if (!names.includes(name)) docs.delete(name), index.remove(name), health.delete(name);
    }
    for (const name of names) await sync(name);
    reload();
  };
  const base = path.basename(file);
  // What a refresh read, by name: each doc file's inode, size and times, null when it is gone.
  // The watch can be late: on a busy Mac fseventsd held its events past two minutes, and
  // inotify drops them when its queue overflows. So every POLL_MS preview also looks at the
  // files itself and refreshes any whose stamp moved since the last refresh read it.
  const stampOf = (at, stat) => {
    try {
      const s = stat(at, { bigint: true });
      return s.isFile() ? `${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}` : null;
    } catch {
      return null;
    }
  };
  const look = () => {
    if (!many) return new Map([[base, stampOf(path.resolve(file), fs.statSync)]]);
    const now = new Map();
    let names = [];
    try {
      names = fs.readdirSync(folder);
    } catch {
      // The folder is gone: every doc in it is too.
    }
    for (const name of names) if (name.endsWith('.json')) now.set(name, stampOf(path.join(folder, name), fs.lstatSync));
    for (const [name, stamp] of now) if (stamp === null) now.delete(name);
    return now;
  };
  // Taken before the first load, so a save during it is refreshed again, not missed.
  let seen = look();
  const single = many ? null : docOf(file);
  if (many) await rescan();
  else await single.refresh();

  let timer = null;
  // Once the poll sees a change on disk, watch events cannot push the pending refresh back further.
  let pinned = false;
  // Folder mode: the names changed since the last refresh; null means look at them all.
  let changed = new Set();
  const clearPending = () => {
    clearTimeout(timer);
    timer = null;
    pinned = false;
  };
  const refreshSoon = (name, { reset = true } = {}) => {
    if (many && name !== null && !isDirect(name)) return;
    if (many) changed = changed && name !== null ? changed.add(name) : null;
    if (!reset) pinned = true;
    if (timer !== null) {
      if (pinned) return;
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      pinned = false;
      const names = many ? changed : null;
      changed = new Set();
      // The names about to be read are seen as they are now; the others keep their last stamp,
      // so a change the watch has not reported yet is still the poll's to find.
      if (!names) seen = look();
      for (const name of names ?? []) {
        const stamp = stampOf(path.join(folder, name), fs.lstatSync);
        if (name.endsWith('.json') && stamp !== null) seen.set(name, stamp);
        else seen.delete(name);
      }
      if (!many) return void single.refresh();
      // A doc added or gone changes the others' dead links: count them all again.
      const before = [...docs.keys()].join('/');
      void (names ? Promise.all([...names].map(sync)) : rescan()).then(() => before !== [...docs.keys()].join('/') && count(docs.keys()));
    }, DEBOUNCE_MS);
  };
  let watcher;
  try {
    watcher = watch(folder, (_event, name) => {
      const known = name !== null && name !== undefined;
      if (!many && known && String(name) !== base) return;
      refreshSoon(known ? String(name) : null);
    });
  } catch (error) {
    // Out of watches (ENOSPC, EMFILE) is not a port problem: say which folder could not be watched.
    throw Object.assign(new Error(watchWords(error)), { watchFolder: folder, cause: error });
  }
  // A watch error stops the poll as well: the page says changes are no longer followed, and they are not.
  const poll = Number.isFinite(pollMs)
    ? setInterval(() => {
        const now = look();
        for (const name of new Set([...seen.keys(), ...now.keys()])) {
          if (seen.get(name) !== now.get(name)) refreshSoon(name, { reset: false });
        }
      }, pollMs)
    : null;
  poll?.unref();
  // A watch that fails (on Windows, deleting the watched folder) gets a notice on
  // the page; the doc's own problems and the last render stay as they were.
  watcher.on('error', (error) => {
    clearPending();
    clearInterval(poll);
    notice = `${shown(file)}: changes are no longer watched (${watchWords(error)}); restart preview to follow them`;
    reload();
  });

  const server = http.createServer((req, res) => {
    const send = (status, type, body, extra = {}) => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const html = (page) => {
      const nonce = crypto.randomBytes(16).toString('base64');
      const csp = `default-src 'self'; script-src 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
      return send(200, 'text/html; charset=utf-8', page(nonce), { 'content-security-policy': csp });
    };
    // Only these paths, spelled exactly, for GET or HEAD from this host.
    const { port: own } = server.address();
    const hostOk = req.headers.host === `${HOST}:${own}` || req.headers.host === `localhost:${own}`;
    if (!hostOk || (req.method !== 'GET' && req.method !== 'HEAD')) return send(404, 'text/plain; charset=utf-8', 'Not found\n');
    const sorted = () => [...docs].sort(([a], [b]) => (a < b ? -1 : 1));
    if (many && Object.hasOwn(LISTS, req.url)) {
      const pending = (name) => !listening || queued.has(name);
      return html((nonce) => indexHtml({ title: shown(file), docs: sorted(), counts: folderLinks(folder, sorted()).counts, health, pending, list: LISTS[req.url], watch: notice, nonce }));
    }
    // A doc page, with no query or ?view=markdown or ?view=text; any other query is a 404.
    const { path: where, view } = viewOf(req.url);
    if (!many && where === '/' && view) return html((nonce) => pageHtml({ ...viewPage(single.state, view, where), watch: notice, nonce }));
    // A doc is found by its name exactly as the index encodes it, among the folder's own docs only.
    const hit = many && view && where.startsWith('/doc/') ? [...docs].find(([name]) => `/doc/${encodeURIComponent(name)}` === where) : undefined;
    if (hit) {
      const backlinks = backlinksHtml(folderLinks(folder, sorted()).back.get(hit[0]));
      return html((nonce) => pageHtml({ ...viewPage(hit[1].state, view, where), backlinks, watch: notice, nonce }));
    }
    if (req.url === '/paper-surface.css') return send(200, 'text/css; charset=utf-8', css);
    if (many && req.url === '/preview-search.js') return send(200, 'text/javascript; charset=utf-8', SEARCH_SCRIPT);
    // /search?q=<words>: the folder's best sections as JSON, the words read as `portable-doc search` reads them.
    if (many && /^\/search(\?|$)/.test(req.url)) {
      const q = new URL(req.url, `http://${HOST}`).searchParams.get('q') ?? '';
      return send(200, 'application/json; charset=utf-8', `${JSON.stringify(searchResults(index, q))}\n`);
    }
    if (req.url === '/events' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`retry: 1000\nevent: hello\ndata: ${version}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return undefined;
    }
    return send(404, 'text/plain; charset=utf-8', 'Not found\n');
  });

  await new Promise((resolve, reject) => {
    const listen = (p) => {
      server.once('error', (error) => {
        // The default port is busy: take any free one instead.
        if (error.code === 'EADDRINUSE' && port === undefined && p !== 0) return listen(0);
        reject(error);
      });
      server.listen(p, HOST, () => {
        server.removeAllListeners('error');
        server.on('error', (error) => io.stderr(`portable-doc preview: ${shown(error.message)}\n`));
        listening = true;
        if (many) drain();
        resolve();
      });
    };
    listen(port ?? DEFAULT_PORT);
  }).catch((error) => {
    clearPending();
    clearInterval(poll);
    watcher.close();
    throw error;
  });

  // Stop listening, end every open stream and wait until each end is sent, so a tab sees the
  // stream finish, not a cut. A client that never reads is cut after `graceMs`.
  const close = ({ graceMs = CLOSE_GRACE_MS } = {}) =>
    new Promise((resolve) => {
      clearPending();
      clearInterval(poll);
      watcher.close();
      server.close(() => resolve());
      const ended = [...clients].map((res) => new Promise((done) => {
        // A stream already finished or destroyed has sent its finish or close: nothing left to wait for.
        if (res.writableFinished || res.destroyed) return done();
        res.once('finish', done);
        res.once('close', done);
        res.end();
      }));
      clients.clear();
      const deadline = setTimeout(() => server.closeAllConnections(), graceMs);
      // Every end is sent: any socket still open (a browser keeps one idle) can go now.
      Promise.all(ended).then(() => {
        clearTimeout(deadline);
        server.closeAllConnections();
      });
    });
  // How many open /events streams have writes held back, waiting on a client that reads
  // slower than the server sends: their socket buffers are full.
  const waiting = () => [...clients].filter((res) => res.writableNeedDrain).length;
  return { url: `http://${HOST}:${server.address().port}/`, close, waiting };
}

function openBrowser(url, io) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
  child.on('error', () => io.stderr(`portable-doc preview: could not run ${shown(cmd)}; open ${url} yourself\n`));
  child.unref();
}

/** The `preview` command. Runs until SIGINT or SIGTERM, then resolves to its exit code. */
export async function preview(files, opts, io, { load, renderHtml, UsageError, start = startPreview }) {
  if (files.length !== 1 || files[0] === '-') throw new UsageError('give one doc file; preview watches it, so stdin will not do');
  // The command checked --port (0 to 65535) before loading this file.
  const port = opts.port === undefined ? undefined : Number(opts.port);
  const [file] = files;
  let graceMs;
  try {
    graceMs = closeGraceMs();
  } catch (error) {
    return io.stderr(`portable-doc preview: ${error.message}\n`), 2;
  }
  const probe = await renderHtml([]);
  if (probe.missing || stylesheet() === null) return io.stderr(`portable-doc preview: ${probe.missing ?? 'html needs @portable-doc/react built; run "npm run react:build" in the repo'}\n`), 2;
  if (!isFolder(file)) {
    const first = await load(file, io);
    if (first.failure?.kind === 'read') return io.stderr(`${first.name}: ${first.failure.message}\n`), 2;
  }

  let session;
  try {
    session = await start({ file, port, load, renderHtml, io });
  } catch (error) {
    if (error.watchFolder !== undefined) return io.stderr(`portable-doc preview: cannot watch ${shown(error.watchFolder)} for changes: ${error.message}\n`), 2;
    const where = port === undefined ? `${HOST}:${DEFAULT_PORT} or on any free port` : `${HOST}:${port}`;
    return io.stderr(`portable-doc preview: cannot listen on ${where}: ${listenWords(error)}\n`), 2;
  }
  io.stdout(`Previewing ${shown(file)} at ${session.url} (Ctrl-C stops)\n`);
  if (opts.open) openBrowser(session.url, io);
  await new Promise((resolve) => {
    const stop = () => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      resolve();
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  });
  await session.close({ graceMs });
  return 0;
}
