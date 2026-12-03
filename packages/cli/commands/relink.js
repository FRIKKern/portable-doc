// SPDX-License-Identifier: Apache-2.0
// `portable-doc relink`: rewrite one address to another across docs, for a page or image that moved.

import fs from 'node:fs';
import path from 'node:path';
import { notThere } from '../address-there.js';
import { isFolder, jsonFiles } from '../check.js';
import { lossyAt } from '../json.js';
import { checkHost, domainMove } from '../relink-domain.js';
import { readPairs } from '../relink-map.js';
import { readRedirectsFile, redirectChanges, unvalid } from '../relink-redirects.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs, readUtf8, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { addresses } from './links.js';
import { moved } from '../move-section-core.js';

export { moved };

export const order = 8.6;
export const synopsis = '<old> <new> [file...] [--write]';
export const summary = 'rewrite one address to another across docs, for a moved page or image';
export const usage = `Usage: portable-doc relink <old> <new> [file...] [--write] [--prefix] [--json]
       portable-doc relink --map <file> [file...] [--write] [--prefix] [--json]
       portable-doc relink --redirects <map.json> <file-or-folder>... [--dry-run] [--json]
       portable-doc relink --domain <old> <new> <file-or-folder>... [--include-subdomains] [--https] [--dry-run] [--json]

Finds each address equal to <old>, or <old>#fragment (the fragment is kept), in the places
links reads: link marks and link nodes, and the href, src, poster and url of blocks, nested
ones too. Without --write it names each place, one line each: the file, the block path, old -> new.
A folder stands for every .json file under it.
  --write   rewrite each file that has one, laid out as format lays it out, and name it
  --prefix  move every address under <old> to <new>, keeping the rest (path, query, #fragment);
            each prefix ends with / or is a whole scheme and host, such as https://docs.example
  --map <file>  move many addresses in one run: one old and new pair per line, separated by
            spaces or a tab (blank and # lines skipped); each address takes the first pair that
            matches, and a pair that moved nothing is named on stderr
  --redirects <map.json>  rewrite links to anchors that moved, as anchors --since --redirects maps
            them ({ doc, from, to }, json or js): each #from link in that doc, each relative
            link to it ending #from and each [[Page#from]] naming it in the docs given, to #to,
            and name each place; an entry whose #from is still in its doc (stale) or whose #to
            is not is skipped and named on stderr, and a doc that would not validate is not written
  --domain <old host> <new host>  move every http and https link on a site to its new host: each
            address whose host is <old host> (case folded) gets <new host>, its scheme, user@, port,
            path, query and #fragment kept as written; it writes each doc it changes, names each
            place and then the total, and a doc that would not validate is not written. Nothing is fetched
  --include-subdomains  with --domain, move hosts under <old host> too, each keeping its own part
            (api.old.example to api.new.example)
  --https   with --domain, make the scheme of each address it moves https
  --dry-run with --redirects or --domain, name each place and write nothing
A new address that is relative and not there from the doc's folder, or whose #name is not in the doc
it names, is named on stderr before that doc's places, with the nearest one there when it is close.
  --json    print a JSON list of { file, path, from, to } for each place, with --write of
            { file, relinked } for each file rewritten, then { warnings: [{ file, to, near }] }
            for each new address not there, then { errors: [{ file, message }] }
            when a file could not be read or was left as it is
With --redirects, --json lists each place and then { skipped: [{ doc, from, to, why }] }.
With --domain, --json lists each place as { file, path, from, to } and then { errors }.
Exit: 0 nothing to relink (with --write, --redirects or --domain: rewritten), 1 without --write (or with --dry-run): some address to relink,
2 usage error, unreadable file, bad JSON, a file that is not a doc, or one that cannot be written.`;

export const flags = { '--write': 'write', '--prefix': 'prefix', '--json': 'json', '--map': 'map=', '--redirects': 'redirects=', '--dry-run': 'dryRun', '--domain': 'domain', '--include-subdomains': 'subdomains', '--https': 'https' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A prefix ends with / or is a whole scheme and host, so /docs never matches /docs-old. */
const SITE = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+$/i;
export const isPrefix = (p) => p.endsWith('/') || SITE.test(p);

/**
 * Write each place's new address (`places`: [{ sets, to }], as addresses gives them with a `to`) into `doc` and
 * the doc back to `file`, laid out as format lays it out; undefined when written, else { message, shown } why not.
 * A file whose keys or numbers JSON.parse would not keep as written is left as it is, as format leaves it, and so
 * is one `refuse(doc)` (after the change) gives a reason for.
 */
export function relinkFile(file, doc, places, refuse = () => undefined) {
  const lossy = lossyAt(readUtf8(file).replace(/^﻿/, ''));
  if (lossy) {
    const message = `left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`;
    return { message, shown: shown(message) };
  }
  for (const a of places) for (const set of a.sets) set(a.to);
  const refused = refuse(doc);
  if (refused) return { message: `left as it is, as ${refused}`, shown: shown(`left as it is, as ${refused}`) };
  try {
    fs.writeFileSync(file, jsonText(doc));
  } catch (error) {
    const message = `cannot write: ${writeWords(error)}`;
    return { message, shown: message };
  }
}

export async function run(args, io) {
  const { files: words, opts } = parseArgs(flags, args);
  if (opts.redirects !== undefined) return redirects(words, opts, io);
  if (opts.domain) return domain(words, opts, io);
  if (opts.subdomains || opts.https) throw new UsageError(`${opts.https ? '--https' : '--include-subdomains'} goes with --domain <old host> <new host>`);
  if (opts.dryRun) throw new UsageError('--dry-run goes with --redirects <map.json> or --domain <old host> <new host>');
  const PREFIX_RULE = 'with --prefix, each prefix ends with / or is a whole scheme and host, such as https://docs.example';
  const check = (from, to) => (from === '' || to === '' ? 'an address cannot be empty' : opts.prefix && !(isPrefix(from) && isPrefix(to)) ? PREFIX_RULE : undefined);
  if (!opts.map && words.length < 2) throw new UsageError('give the old address and the new one, or --map <file>');
  const pairs = opts.map ? readPairs(opts.map, check) : [{ from: words[0], to: words[1] }];
  const files = opts.map ? words : words.slice(2);
  const wrong = opts.map ? undefined : check(words[0], words[1]);
  if (wrong) throw new UsageError(wrong);
  const hits = pairs.map(() => 0);
  const move = (href) => {
    for (const [i, p] of pairs.entries()) {
      const to = moved(href, p.from, p.to, opts.prefix);
      if (to !== null) {
        hits[i]++;
        return to;
      }
    }
    return null;
  };
  if (opts.write && (!files.length || files.includes('-'))) throw new UsageError('--write rewrites files, so it needs files, not stdin');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  let code = 0;
  let found = 0;
  const rows = [];
  const errors = [];
  const warnings = [];
  const fail = (file, message, text = message) => {
    if (opts.json) errors.push({ file, message });
    else io.stderr(`${file}: ${text}\n`);
    code = 2;
  };
  for (const file of inputs) {
    const input = await loadDoc(file, io);
    if (input.failure) {
      fail(input.name, input.failure.message);
      continue;
    }
    const doc = input.doc;
    const places = addresses(Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [])
      .map((a) => ({ ...a, to: move(a.href) }))
      .filter((a) => a.to !== null);
    if (!places.length) continue;
    found += places.length;
    const missing = Array.from(new Set(places.map((a) => a.to)), (to) => ({ file: input.name, to, there: notThere(file, to) })).filter((w) => w.there);
    for (const w of missing) {
      if (opts.json) warnings.push({ file: w.file, to: w.to, near: w.there.near });
      else io.stderr(`${w.file}: ${shown(w.to)} is not there${w.there.near === null ? '' : ` (did you mean ${shown(w.there.near)}?)`}\n`);
    }
    if (!opts.write && opts.json) {
      for (const a of places) rows.push({ file: input.name, path: a.path, from: a.href, to: a.to });
      continue;
    }
    if (!opts.write) {
      io.stdout(places.map((a) => `${input.name}: ${shown(a.path)}: ${shown(a.href)} -> ${shown(a.to)}\n`).join(''));
      continue;
    }
    const why = relinkFile(file, doc, places);
    if (why) fail(input.name, why.message, why.shown);
    else if (opts.json) rows.push({ file: input.name, relinked: places.length });
    else io.stdout(`${input.name}: relinked ${places.length}\n`);
  }
  if (opts.map) for (const [i, p] of pairs.entries()) if (!hits[i]) io.stderr(`${shown(opts.map)}:${p.line}: nothing links ${opts.prefix ? 'under' : 'to'} ${shown(p.from)}\n`);
  if (opts.json) {
    if (warnings.length) rows.push({ warnings });
    if (errors.length) rows.push({ errors });
    io.stdout(jsonText(rows));
  } else if (!found && code === 0) io.stdout(opts.map ? `no address matches a pair in ${shown(opts.map)}\n` : `no address ${opts.prefix ? 'starts with' : 'is'} ${shown(pairs[0].from)}\n`);
  return code || (found && !opts.write ? 1 : 0);
}

/** relink --domain: every http and https link on the old host, in the docs `words` name after the two hosts, moved to the new host. */
async function domain(words, opts, io) {
  if (opts.map || opts.prefix || opts.write) throw new UsageError(`--domain goes without ${opts.map ? '--map' : opts.prefix ? '--prefix' : '--write'}: it writes unless --dry-run`);
  const [from, to] = [checkHost(words[0], 'old'), checkHost(words[1], 'new')];
  if (from.toLowerCase() === to.toLowerCase() && !opts.https) throw new UsageError('the old host and the new one are the same');
  const files = words.slice(2);
  if (!files.length || files.includes('-')) throw new UsageError('--domain rewrites files, so give files or folders, not stdin');
  const move = domainMove(from, to, { subdomains: opts.subdomains, https: opts.https });
  let code = 0;
  let total = 0;
  let docs = 0;
  const rows = [];
  const errors = [];
  const fail = (file, message, text = message) => {
    if (opts.json) errors.push({ file, message });
    else io.stderr(`${file}: ${text}\n`);
    code = 2;
  };
  for (const file of new Set(files.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f])))) {
    const input = await loadDoc(file, io);
    if (input.failure) {
      fail(input.name, input.failure.message);
      continue;
    }
    const doc = input.doc;
    const places = addresses(Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [])
      .map((a) => ({ ...a, to: move(a.href) }))
      .filter((a) => a.to !== null && a.to !== a.href);
    if (!places.length) continue;
    const why = opts.dryRun ? undefined : relinkFile(file, doc, places, unvalid(input.name));
    if (why) {
      fail(input.name, why.message, why.shown);
      continue;
    }
    total += places.length;
    docs++;
    if (opts.json) for (const a of places) rows.push({ file: input.name, path: a.path, from: a.href, to: a.to });
    else io.stdout(places.map((a) => `${input.name}: ${shown(a.path)}: ${shown(a.href)} -> ${shown(a.to)}\n`).join(''));
  }
  const links = (n) => `${n} link${n === 1 ? '' : 's'}`;
  const where = `${docs} doc${docs === 1 ? '' : 's'}`;
  if (opts.json) {
    if (errors.length) rows.push({ errors });
    io.stdout(jsonText(rows));
  } else if (total) io.stdout(opts.dryRun ? `${links(total)} to move in ${where}\n` : `moved ${links(total)} in ${where}\n`);
  else if (code === 0) io.stdout(`no http or https link is on ${shown(from)}${opts.subdomains ? ' or under it' : ''}\n`);
  return code || (total && opts.dryRun ? 1 : 0);
}

/** relink --redirects: every link to a renamed anchor in the map rewritten to its new name, in the docs `words` name. */
async function redirects(words, opts, io) {
  if (opts.map || opts.prefix || opts.write) throw new UsageError(`--redirects goes without ${opts.map ? '--map' : opts.prefix ? '--prefix' : '--write'}: it writes unless --dry-run`);
  if (!words.length || words.includes('-')) throw new UsageError('--redirects rewrites files, so give files or folders, not stdin');
  const entries = readRedirectsFile(opts.redirects);
  let code = 0;
  const docs = [];
  const errors = [];
  const fail = (file, message, text = message) => {
    if (opts.json) errors.push({ file, message });
    else io.stderr(`${file}: ${text}\n`);
    code = 2;
  };
  for (const file of new Set(words.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f])))) {
    const input = await loadDoc(file, io);
    if (input.failure) fail(input.name, input.failure.message);
    else docs.push({ file, abs: path.resolve(file), name: input.name, doc: input.doc });
  }
  const { changes, skipped } = redirectChanges(docs, entries);
  if (!opts.json) for (const s of skipped) io.stderr(`${shown(opts.redirects)}: ${shown(s.doc)} #${shown(s.from)} -> #${shown(s.to)} skipped: ${shown(s.why)}\n`);
  const rows = [];
  for (const [d, places] of changes) {
    const why = opts.dryRun ? undefined : relinkFile(d.file, d.doc, places, unvalid(d.name));
    if (why) {
      fail(d.name, why.message, why.shown);
      continue;
    }
    if (opts.json) for (const a of places) rows.push({ file: d.name, path: a.path, from: a.from, to: a.to });
    else io.stdout(places.map((a) => `${d.name}: ${shown(a.path)}: ${shown(a.from)} -> ${shown(a.to)}\n`).join(''));
  }
  if (opts.json) {
    if (skipped.length) rows.push({ skipped });
    if (errors.length) rows.push({ errors });
    io.stdout(jsonText(rows));
  } else if (!changes.size && code === 0) io.stdout(`no link to an anchor in ${shown(opts.redirects)}\n`);
  return code || (changes.size && opts.dryRun ? 1 : 0);
}

export const readme = `## Relink

\`\`\`console
$ npx portable-doc relink ./tides.json ./harbour/tides.json content/
content/notes.json: /blocks/1: ./tides.json -> ./harbour/tides.json
content/notes.json: /blocks/3/slots/body/0: ./tides.json#noon -> ./harbour/tides.json#noon
$ npx portable-doc relink ./tides.json ./harbour/tides.json content/ --write
content/notes.json: relinked 2
\`\`\`

When a page or an image moves, every doc that links it must change, and
editing JSON by hand misses the nested ones. \`relink\` finds each address
equal to the old one, or the old one with a \`#fragment\` (the fragment is
kept), in the places \`links\` reads: link marks and link nodes, and the
\`href\`, \`src\`, \`poster\` and \`url\` of blocks, nested blocks too. Other
addresses are left alone. Without \`--write\` it names each place (the file,
the block path, old -> new) and exits 1 when there is one, so a CI step can
catch a stale link. \`--write\` rewrites each file that has one, laid out as
\`format\` lays it out, and names it. A folder stands for every \`.json\` file
under it. Exit 2 for an unreadable file, bad JSON, a file that is not a doc,
or one that cannot be written.

When a whole site or folder moves, \`--prefix\` moves every address under
the old prefix to the new one, keeping the rest of it (path, query,
\`#fragment\`):

\`\`\`console
$ npx portable-doc relink --prefix https://old.example/docs/ https://docs.example/ content/
content/guide.json: /blocks/2: https://old.example/docs/a#x -> https://docs.example/a#x
content/guide.json: /blocks/4: https://old.example/docs/img/b.png -> https://docs.example/img/b.png
\`\`\`

Each prefix ends with \`/\` or is a whole scheme and host, such as
\`https://docs.example\`, so \`https://old.example/docs/\` never matches
\`https://old.example/docs-old/\`; any other prefix is a usage error (exit 2).

\`--json\` prints the places as a list of \`{ file, path, from, to }\` for
scripts, and with \`--write\` the files it rewrote as \`{ file, relinked }\`.
A file it could not read, or left as it is, adds one last entry
\`{ errors: [{ file, message }] }\`. It works with \`--prefix\`; the exit
codes are the same.

When many pages move at once, \`--map <file>\` reads one old and new pair
per line, separated by spaces or a tab (blank lines and \`#\` lines are
skipped), and moves them all in one pass over each doc:

\`\`\`console
$ cat moves.txt
# old            new
./tides.json     ./harbour/tides.json
./old-faq.json   ./help/faq.json
$ npx portable-doc relink --map moves.txt content/ --write
content/notes.json: relinked 2
moves.txt:3: nothing links to ./old-faq.json
\`\`\`

Each address takes the first pair that matches, so an address a pair moved
is not moved again by a later one. With \`--prefix\` every pair is a prefix
pair. A pair that moved nothing is named on stderr; a line with one word or
three is a usage error naming its line. The output, \`--json\` rows and exit
codes are the same as for one pair.

A typo in the new address would break every link at once, so before a
doc's places \`relink\` names on stderr each new address that is relative
and not there from that doc's folder, or whose \`#name\` is not in the doc
it names, as \`links --check\` looks them up, with the nearest one when it
is close: \`content/notes.json: ./harbour/tide.json is not there (did you
mean ./harbour/tides.json?)\`. URLs and \`/paths\` are not looked up. With
\`--json\` they are one more entry, \`{ warnings: [{ file, to, near }] }\`,
\`near\` null when nothing is close. The exit codes stay the same.

When headings were renamed, \`anchors --since <ref> --redirects map.json\`
writes a map of each removed anchor to its new one. \`--redirects map.json\`
reads that map (json or js) and rewrites the links to the old anchors: each
\`#from\` link inside the doc, each relative link to it ending \`#from\`
from any other doc given, and each \`[[Page#from]]\` wikilink that names
it, as \`links --check\` resolves them. It writes each doc it changes,
naming each place, unless \`--dry-run\` (then it exits 1 when there is one):

\`\`\`console
$ npx portable-doc relink --redirects map.json content/
content/guide.json: /blocks/4: #install -> #installation
content/notes.json: /blocks/1: ./guide.json#install -> ./guide.json#installation
\`\`\`

An entry whose old anchor is still in its doc is stale and skipped, as is
one whose new anchor is not there; each is named on stderr, and with
\`--json\` in a last \`{ skipped: [{ doc, from, to, why }] }\` entry. A
doc that would not validate after the change is left as it is (exit 2).

When a site moves to a new domain, \`--domain <old host> <new host>\` moves
every http and https link on it, in link marks, link nodes and the \`href\`,
\`src\`, \`poster\` and \`url\` of blocks, to the new host. The host is
matched case folded; the scheme, any \`user@\` and port, the path, the query
and the \`#fragment\` stay exactly as written. It writes each doc it
changes, names each place, then the total; nothing is fetched:

\`\`\`console
$ npx portable-doc relink --domain old.example.com docs.example.com content/
content/guide.json: /blocks/2: http://Old.Example.com/a?b=1#c -> http://docs.example.com/a?b=1#c
content/guide.json: /blocks/5: https://old.example.com/img/boat.png -> https://docs.example.com/img/boat.png
moved 2 links in 1 doc
\`\`\`

\`--include-subdomains\` moves hosts under the old one too, each keeping its
own part (\`api.old.example.com\` becomes \`api.docs.example.com\`);
\`--https\` makes the scheme of each moved address https. \`--dry-run\`
names each place and the total and writes nothing (exit 1 when there is
one); \`--json\` prints the places as \`{ file, path, from, to }\`. A doc
that would not validate after the change is left as it is (exit 2).`;
