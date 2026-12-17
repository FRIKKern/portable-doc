// SPDX-License-Identifier: Apache-2.0
// `portable-doc search --serve`: one folder's search over HTTP on 127.0.0.1, so an editor plugin, a
// script or a local docs site can ask it live. Ranked and snipped as search ranks them; rebuilt as a
// doc is saved, with file watching and a periodic check. Answers this host only, with no CORS headers.

import fs from 'node:fs';
import http from 'node:http';
import { DEBOUNCE_MS, isDoc } from './commands/watch.js';
import { number } from './shared.js';
import { shown } from './words.js';

export const HOST = '127.0.0.1';
export const MAX_QUERY = 500; // characters of q
export const MAX_RESULTS = 100; // the largest n
export const QUERY_MS = 2000; // the time one request may take, headers to answer
const POLL_MS = 2000;

// A listen failure in plain words where the code has them, else its message.
const LISTEN_WORDS = { EADDRINUSE: 'the port is in use', EACCES: 'permission denied', EADDRNOTAVAIL: 'the address is not available' };
const listenWords = (error) => (Object.hasOwn(LISTEN_WORDS, error?.code ?? '') ? LISTEN_WORDS[error.code] : shown(error?.message));

/** A note saved under the folder counts as a doc saved, as search reads both. */
const isSearched = (rel) => isDoc(rel.replace(/\.(?:md|markdown)$/, '.json'));

// Stat only: the inode also changes on an atomic save, even if the editor preserves the mtime.
export function fileStamp(file) {
  try {
    const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
    if (stat?.isFile()) return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
  } catch {
    // A file can disappear or become unreadable between listing and stat.
  }
  return null;
}

export function sameFiles(before, after) {
  if (before.size !== after.size) return false;
  for (const [file, stamp] of after) if (before.get(file) !== stamp) return false;
  return true;
}

/**
 * Serve `folder`'s search until `stopped` resolves; resolves to the exit code. `inputs()` gives the
 * docs and optional saved index to check. `build(docs, snapshot)` resolves to { docs, rank(q, n) },
 * the indexed doc count and its ranking.
 * Throws an error with `listen` or `watch` set when the port or the folder cannot be used.
 */
export async function serveSearch(folder, { port, inputs, build, io, stopped, watch = fs.watch, clock = globalThis }) {
  const scan = () => {
    const { files, saved = null } = inputs();
    const docs = new Map();
    for (const file of files) {
      const stamp = fileStamp(file);
      if (stamp !== null) docs.set(file, stamp);
    }
    return { docs, saved, indexStamp: saved === null ? null : fileStamp(saved) };
  };
  // Snapshot before reading so a save during a build is still visible to the next scan.
  const buildFiles = (snapshot) => build([...snapshot.docs.keys()].sort(), snapshot);
  let indexed = scan();
  let current = await buildFiles(indexed);
  let built = new Date().toISOString();

  async function refresh() {
    const next = scan();
    if (indexed.saved === next.saved && indexed.indexStamp === next.indexStamp && sameFiles(indexed.docs, next.docs)) return;
    current = await buildFiles(next);
    indexed = next;
    built = new Date().toISOString();
  }

  let queue = Promise.resolve();
  let queued = false; // at most one refresh waiting behind an active build
  let timer = null;
  let pollPending = false;
  const refreshSoon = (fromPoll = false) => {
    // A stream of watch events can reset the debounce only until the polling deadline.
    pollPending ||= fromPoll;
    if (timer !== null && pollPending) return;
    clock.clearTimeout(timer);
    timer = clock.setTimeout(() => {
      timer = null;
      pollPending = false;
      if (queued) return;
      queued = true;
      queue = queue.then(() => {
        queued = false;
        return refresh();
      }).catch((error) => io.stderr(`portable-doc search: ${shown(error?.message ?? error)}\n`));
    }, DEBOUNCE_MS);
  };
  let watcher;
  try {
    watcher = watch(folder, { recursive: true }, (_event, name) => {
      if (name != null && isSearched(String(name))) refreshSoon();
    });
  } catch (cause) {
    throw Object.assign(new Error('cannot watch'), { watch: true, cause });
  }

  const server = http.createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(`${JSON.stringify(body)}\n`);
    };
    // A page on another site may point a name of its own at 127.0.0.1 (DNS rebinding); its Host header gives it away.
    const own = server.address().port;
    if (req.headers.host !== `${HOST}:${own}` && req.headers.host !== `localhost:${own}`) return send(403, { error: 'this server answers 127.0.0.1 and localhost only' });
    if (req.method !== 'GET') return send(405, { error: 'ask with GET' });
    const url = new URL(req.url, `http://${HOST}`);
    if (url.pathname === '/health') return send(200, { docs: current.docs, built });
    if (url.pathname !== '/search') return send(404, { error: 'ask /search?q=<words>&n=<limit> or /health' });
    const q = url.searchParams.get('q') ?? '';
    if (q.trim() === '') return send(400, { error: 'give the words to search for as q' });
    if (q.length > MAX_QUERY) return send(400, { error: `q is over ${MAX_QUERY} characters` });
    let n;
    try {
      n = number('n', url.searchParams.get('n') ?? undefined, { max: MAX_RESULTS, fallback: 10 });
    } catch (error) {
      return send(400, { error: error.message });
    }
    // The ranking runs to its end before the next request is read, so one connection asks one at a time.
    return send(200, current.rank(q, n));
  });
  server.requestTimeout = QUERY_MS;
  server.headersTimeout = QUERY_MS;
  server.setTimeout(QUERY_MS);

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, HOST, () => {
        server.off('error', reject);
        server.on('error', (error) => io.stderr(`portable-doc search: ${shown(error.message)}\n`));
        resolve();
      });
    });
  } catch (error) {
    watcher.close();
    clock.clearTimeout(timer);
    throw Object.assign(new Error(listenWords(error)), { listen: true });
  }
  const poll = clock.setInterval(() => refreshSoon(true), POLL_MS);
  poll.unref?.();
  io.stdout(`http://${HOST}:${server.address().port}/\n`);
  io.stderr(`Serving search of ${shown(folder)}, ${current.docs} ${current.docs === 1 ? 'doc' : 'docs'} (Ctrl-C stops)\n`);
  const failed = new Promise((resolve) =>
    watcher.on?.('error', (error) => {
      io.stderr(`portable-doc search: ${shown(folder)} can no longer be watched: ${shown(error?.message ?? error)}\n`);
      resolve(2);
    }),
  );
  const code = await Promise.race([stopped.then(() => 0), failed]);
  watcher.close();
  clock.clearInterval(poll);
  clock.clearTimeout(timer);
  await new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await queue;
  return code;
}
