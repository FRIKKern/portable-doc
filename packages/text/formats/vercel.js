// SPDX-License-Identifier: Apache-2.0
// A Vercel project's vercel.json: a .json file only when its root has a Vercel $schema, or when every top-level key
// is one vercel.json has and one is its own (redirects, rewrites, headers, cleanUrls...), so it never takes a doc, a
// package.json or another export's JSON. Nothing is deployed, requested or evaluated. One row of portable-doc
// import's table (packages/cli/import-formats.js): this file is the whole of it.
import { hidesKeys } from '../hides-keys.js';
import { fromVercel, vercelRoot } from '../vercel-import.js';

export const format = {
  order: 487,
  id: 'vercel',
  name: 'Vercel vercel.json',
  // Its own ending first, which convert --from vercel names its input by; a .json file only by its root.
  ends: ['vercel', 'json'],
  root: (text, end) => end === 'vercel' || vercelRoot(text),
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromVercel(text, limits, { title: (typeof name === 'string' && name.replace(/^.*[/\\]/, '')) || undefined })),
  help: `A Vercel vercel.json (a .json whose root has a Vercel $schema or only vercel.json's own keys; convert --from
vercel) imports as a deployment reference doc titled by its file name: a facts table (framework, build command,
output directory, clean URLs, trailing slash); Redirects as a table in file order (source, destination, status,
has and missing conditions in words) with a line saying the first match wins; Rewrites the same; Headers as a
table per source; Functions as glob, runtime, memory and max duration; Crons as path and schedule, as written and
in words; env and build.env by name only. Set-Cookie and Authorization values show as (hidden). Passwords, tokens
and keys show as (hidden) where a name, an address or their shape tells them, also in the build command. Nothing
is deployed or requested.`,
  sample: '{"$schema": "https://openapi.vercel.sh/vercel.json", "framework": "nextjs", "cleanUrls": true, "redirects": [{"source": "/old", "destination": "/new"}], "rewrites": [{"source": "/api/(.*)", "destination": "/api/index"}], "headers": [{"source": "/(.*)", "headers": [{"key": "X-Frame-Options", "value": "DENY"}]}], "crons": [{"path": "/api/nightly", "schedule": "30 2 * * 1-5"}]}',
};
