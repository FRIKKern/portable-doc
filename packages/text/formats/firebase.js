// SPDX-License-Identifier: Apache-2.0
// A Firebase project config (firebase.json): a .json file only when every top key of its root object is a
// firebase.json key (hosting, functions, firestore, database, storage, emulators among them), so it never takes a
// doc, a package.json or another export's JSON. One row of portable-doc import's table
// (packages/cli/import-formats.js): this file is the whole of it.
import { firebaseRoot, fromFirebase } from '../firebase-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 497,
  id: 'firebase',
  name: 'Firebase firebase.json',
  // Its own ending first, which convert --from firebase names its input by; a .json file only by its root.
  ends: ['firebase', 'json'],
  root: (text, end) => end === 'firebase' || firebaseRoot(text),
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromFirebase(text, limits, { title: typeof name === 'string' && name ? name.replace(/^.*[/\\]/, '') : undefined })),
  help: `A Firebase firebase.json (a .json whose top keys are all firebase.json keys, with hosting, functions, firestore,
database, storage or emulators; convert --from firebase; comments and trailing commas allowed) imports as a
hosting and services doc titled by its file name. Each hosting site or target is a heading with a facts table
(public, cleanUrls, trailingSlash, ignore) and Redirects, Rewrites (to a path, a function or a Cloud Run service)
and Headers tables in file order, the first match winning; a cookie's value shows as (hidden). Passwords, tokens
and keys show as (hidden) where a name, an address or their shape tells them, also in a command. Functions is a
table of source, codebase, runtime and predeploy commands as code; rules, indexes and template files are named,
never read; Emulators is a table of service and port. The Firebase CLI never runs, nothing is deployed and no
other file is read.`,
  sample: '{\n  // The marketing site.\n  "hosting": {\n    "public": "dist",\n    "cleanUrls": true,\n    "redirects": [{"source": "/blog", "destination": "/news", "type": 301}],\n    "rewrites": [{"source": "/api/**", "function": "api"}, {"source": "**", "destination": "/index.html"}],\n  },\n  "firestore": {"rules": "firestore.rules"},\n  "emulators": {"hosting": {"port": 5000}},\n}\n',
};
