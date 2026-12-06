// SPDX-License-Identifier: Apache-2.0
// A firebase.json: a .json file only when every key of its root object is one firebase.json has and one names a
// service (hosting, functions, firestore, database, storage, emulators), so it never takes a doc, a package.json
// or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file
// is the whole of it.
import { firebaseRoot, fromFirebase } from '../firebase-import.js';

export const format = {
  order: 487,
  id: 'firebase',
  name: 'Firebase firebase.json',
  // Its own ending first, which convert --from firebase names its input by; a .json file only by its root.
  ends: ['firebase', 'json'],
  root: (text, end) => end === 'firebase' || firebaseRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromFirebase(text, limits, { title: (typeof name === 'string' && name.replace(/^.*[/\\]/, '')) || undefined }),
  help: `A firebase.json (a .json whose root keys are all firebase.json's; convert --from firebase; comments and
trailing commas allowed) imports as a hosting and services doc, the file's name as the title: per hosting site a
heading with a facts table (public, cleanUrls, trailingSlash, ignore), then Redirects, Rewrites (a destination, a
function or a Cloud Run service) and Headers as tables in file order, as the first match wins; Functions as a table
of source, codebase, runtime and predeploy commands as code; the rules, indexes and template files Firestore,
Realtime Database, Storage and Remote Config name; and Emulators as service and port. A Set-Cookie header, a value
whose name holds KEY, TOKEN, SECRET or PASSWORD and a URL's credentials show as (hidden). The Firebase CLI never
runs, nothing is deployed and no rules or index file is read.`,
  sample: '{\n  // The marketing site.\n  "hosting": {"site": "acme-web", "public": "dist", "cleanUrls": true, "redirects": [{"source": "/old", "destination": "/new", "type": 301}], "rewrites": [{"source": "/api/**", "function": "api"}, {"source": "**", "destination": "/index.html"}],},\n  "functions": {"source": "functions", "runtime": "nodejs20", "predeploy": ["npm --prefix functions run build"]},\n  "firestore": {"rules": "firestore.rules"},\n  "emulators": {"hosting": {"port": 5000}, "functions": {"port": 5001}}\n}\n',
};
