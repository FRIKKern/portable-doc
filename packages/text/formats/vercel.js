// SPDX-License-Identifier: Apache-2.0
// A vercel.json: a .json file only when its root has a vercel $schema, or top-level keys that are all
// vercel.json's with one of its own (cleanUrls, rewrites, crons, …), so it never takes a doc, a package.json or
// another export's JSON. Read as text: nothing is deployed, requested or run. One row of portable-doc import's
// table (packages/cli/import-formats.js): this file is the whole of it.
import { fromVercel, vercelRoot } from '../vercel-import.js';

export const format = {
  order: 268,
  id: 'vercel',
  name: 'Vercel project config (vercel.json)',
  // Its own ending first, which convert --from vercel names its input by; a .json file only by its root.
  ends: ['vercel', 'json'],
  root: (text, end) => end === 'vercel' || vercelRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromVercel(text, limits, { title: (typeof name === 'string' && name.replace(/^.*[/\\]/, '')) || undefined }),
  help: `A vercel.json (a .json whose root has a Vercel $schema, or only vercel.json's keys; convert --from vercel)
imports as a deployment reference doc, titled by its file name: a facts table of framework, build command, output
directory, clean URLs and trailing slash in words; Headers as a table per source; Redirects (source, destination,
status in words, has and missing conditions) and Rewrites as tables in file order, the first match winning;
Functions as glob, runtime, memory and max duration; Crons with each schedule as written and in words; env and
build.env by name only. Set-Cookie and Authorization values, a URL's credentials and a value whose name holds KEY,
TOKEN, SECRET or PASSWORD show as (hidden). Nothing is deployed, requested or run.`,
  sample: '{"$schema": "https://openapi.vercel.sh/vercel.json", "cleanUrls": true, "redirects": [{"source": "/old", "destination": "/new"}], "rewrites": [{"source": "/api/(.*)", "destination": "/api/index"}], "crons": [{"path": "/api/nightly", "schedule": "30 2 * * 1-5"}]}',
};
