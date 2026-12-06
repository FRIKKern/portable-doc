// SPDX-License-Identifier: Apache-2.0
// A Heroku app.json: a .json file only when its root object holds app.json keys alone and at least one of
// env, addons, buildpacks, formation or scripts.postdeploy, so it never takes a doc, a package.json or another
// export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromHerokuApp, herokuAppRoot } from '../herokuapp-import.js';

export const format = {
  order: 249,
  id: 'herokuapp',
  name: 'Heroku app.json',
  // Its own ending first, which convert --from herokuapp names its input by; a .json file only by its root.
  ends: ['herokuapp', 'json'],
  root: (text, end) => end === 'herokuapp' || herokuAppRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromHerokuApp(text, limits, { title: stem(name) }),
  help: `A Heroku app.json (a .json whose root holds only app.json keys and env, addons, buildpacks, formation or a
postdeploy script; convert --from herokuapp) imports as an app setup doc: the name as the title, keywords as tags,
the description, website and repository first; Environment as a table of name, required, description, default and
generator; Add-ons as plan, as and the options' keys; Buildpacks as a list of URLs; Formation as process type,
quantity and size; Scripts (postdeploy, pr-predestroy) as code. A URL's credentials and a value whose name holds
KEY, TOKEN, SECRET or PASSWORD show as (hidden). Nothing is deployed, provisioned, run or fetched.`,
  sample: '{"name": "Lights", "description": "Turns the lights on.", "keywords": ["iot"], "repository": "https://github.com/acme/lights", "env": {"SECRET_KEY": {"description": "Signs sessions.", "generator": "secret"}, "WEB_CONCURRENCY": {"description": "Workers.", "value": "2", "required": false}}, "addons": ["heroku-postgresql:essential-0"], "buildpacks": [{"url": "heroku/nodejs"}], "formation": {"web": {"quantity": 1, "size": "basic"}}, "scripts": {"postdeploy": "npm run seed"}}',
};
