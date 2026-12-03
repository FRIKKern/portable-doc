// SPDX-License-Identifier: Apache-2.0
// `portable-doc preview`: serve a doc and reload it as the file changes. The
// server is in ../preview.js, loaded only when this command runs.

import { UsageError, load, parseArgs, read, renderHtml } from '../shared.js';
import { convert, noticeLine } from './import.js';

export const order = 5;
export const synopsis = '<file or folder>';
export const summary = 'serve a doc on 127.0.0.1 and reload it as the file changes';
export const usage = `Usage: portable-doc preview <file or folder> [--port N] [--open]

Serves the doc, rendered as render --format html does, on 127.0.0.1 and reloads the page when
the file changes. A broken doc shows explain's words above the last version that rendered.
A valid doc shows lint's problems in a For readers box above the page; a clean one shows none.
A .md or .markdown file is imported as import does on each save, its notices shown above the page.
Given a folder, the page lists its .json docs, ok or with their error count, each opening its own preview.
Each doc in the list shows check's validate, lint, links and budget counts; Needs work hides the clean ones.
  --port <n>   the port (default 4317, or any free one when that is taken; 0 picks one)
  --open       open the page in the system browser
Runs until Ctrl-C, which waits up to PORTABLE_DOC_CLOSE_GRACE_MS (default 1000) for each tab to take its end.
Exit: 0 stopped, 130 in a shell when a second Ctrl-C cuts the stop short, 2 usage error, bad PORTABLE_DOC_CLOSE_GRACE_MS, unreadable file, a folder that cannot be watched, port in use, or @portable-doc/react not built.`;

export const flags = { '--port': 'port=', '--open': 'open' };

/** Each number flag's range, for numberFlag and number-flags.test.mjs. */
export const ranges = { '--port': { min: 0, max: 65535 } };

/** Load a doc file, or import a .md or .markdown one: { name, doc, notices } with each notice as import prints it. */
export async function loadPreview(file, io) {
  if (!/\.(?:md|markdown)$/.test(file)) return load(file, io);
  const input = await read(file, io);
  if (input.failure) return input;
  const { doc, notices } = convert(input.text);
  return { name: input.name, doc, notices: notices.map((n) => noticeLine(input.name, n).trimEnd()) };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const { preview } = await import('../preview.js');
  return preview(files, opts, io, { load: loadPreview, renderHtml, UsageError });
}

export const readme = `## Preview

\`\`\`console
$ npx portable-doc preview notes.json --open
Previewing notes.json at http://127.0.0.1:4317/ (Ctrl-C stops)
\`\`\`

- The page is the doc as \`render --format html --heading-ids\` makes it, styled with
  \`@portable-doc/react/paper-surface.css\`. That stylesheet is read from the
  built package, so run \`npm run react:build\` once first, as for html. Light
  and dark follow the system. Headings carry their anchors, so a \`#install\` link
  jumps to its heading, and in a folder \`./guide.json#install\` opens that doc there.
- Save the file and the page reloads by itself, also when the editor saves by
  renaming a new file over the old one.
- Render, Markdown and Text at the top of the page switch between the render
  and the doc as \`render --format markdown\` and \`--format text\` write it
  (\`/?view=markdown\`, \`/?view=text\`), so you see what email and prompts get.
  A reload keeps the view.
- A doc with bad JSON or validation errors shows its problems, in the words
  \`explain\` uses, above the last version that rendered.
- A valid doc that \`portable-doc lint\` finds problems in shows them in a
  For readers box above the page, one \`rule at /path: fix\` line each,
  refreshed on every save. A clean doc shows no box.
- A Markdown file (\`portable-doc preview notes.md\`, or \`.markdown\`) is
  imported as \`import\` does on every save and served as that doc. What the
  import kept or changed (a fence kept as code, nesting kept as text, front
  matter kept in the blocks) is listed above the page, one \`file:line: code at path:
  fix\` line per notice, in the box problems use. A folder lists only its
  \`.json\` docs.
- The server listens on 127.0.0.1 only, on port 4317, or on any free port
  when that one is taken. \`--port 0\` always picks a free one. It answers GET
  and HEAD for \`/\` (also with \`?view=markdown\` or \`?view=text\`),
  \`/paper-surface.css\` and \`/events\` (the reload stream, GET only), with \`127.0.0.1\` or \`localhost\` as the host. Anything else is a 404.
  No other site may frame the page.
- Give a folder (\`portable-doc preview docs/\`) and \`/\` lists every \`.json\`
  file directly in it, each with \`ok\` or its error count, linked to
  \`/doc/<name>\` (the name URL-encoded), which previews it as above, views
  included. A doc
  added to or deleted from the folder updates the list. Only those docs are
  served: no other file, and nothing outside the folder. Symlinks are skipped.
  A change to any doc reloads every open page.
- In a folder, the list gives each doc's title, its links out and in among the
  folder's docs (as \`graph\` finds them, wikilinks too) and an \`orphan\` badge
  on a doc no other doc links to. Each doc page ends with Linked from: every
  doc that links to it, at the heading that holds the link.
- In a folder, a search box above the list ranks every doc's sections as
  \`search\` does while you type, best first, with the matched words marked;
  a result opens its doc at its heading. The page asks \`/search?q=<words>\`,
  which answers JSON \`{ words, results: [{ file, heading, anchor, snippet, score }] }\`
  (at most 20, none for a blank query or only common words such as \`the\`).
  Its script is \`/preview-search.js\`, so the page's Content-Security-Policy
  stays as it is. A save re-reads only the doc that changed.
- In a folder, each doc in the list shows check's counts as small badges:
  \`validate\`, \`lint\` and \`links\` problems, and \`budget\` with the share of the
  budget used when \`portable-doc.json\` sets one (a clean doc says \`clean\`).
  A badge opens the doc at its first problem of that kind. Needs work
  (\`/?only=needs-work\`) hides the clean docs, and \`/?sort=problems\` lists the
  most problems first. The counts run in batches once the page is up, at most
  5000 docs, each up to 32 MiB; a save counts its doc again, and a doc added or
  gone counts them all again.
- If the file's folder cannot be watched at start, it says \`cannot watch
  <folder> for changes\` and exits 2.
- If the file can no longer be watched, the page says so above the last
  render, and the server keeps running.
- \`--open\` opens the page with \`open\` (macOS), \`cmd /c start\` (Windows) or
  \`xdg-open\` (elsewhere). Ctrl-C closes the watcher, ends each open tab's event
  stream cleanly (a tab that never reads is cut after a grace), and exits 0. The grace is \`PORTABLE_DOC_CLOSE_GRACE_MS\`
  milliseconds, 1000 when it is unset or empty; any value but a whole number
  from 0 to 2147483647 is refused with a message, and the exit is 2.
- A second Ctrl-C while it stops ends the server at once: open streams are cut,
  not ended, and the process dies of the signal (exit 130 in a shell).`;
