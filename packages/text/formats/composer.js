// SPDX-License-Identifier: Apache-2.0
// A PHP composer.json: a .json file only when its root object has a vendor/package name and a require or
// autoload key, so it never takes a doc, a package.json or another export's JSON. One row of portable-doc
// import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { composerRoot, fromComposer } from '../composer-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 247,
  id: 'composer',
  name: 'PHP composer.json',
  // Its own ending first, which convert --from composer names its input by; a .json file only by its root.
  ends: ['composer', 'json'],
  root: (text, end) => end === 'composer' || composerRoot(text),
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromComposer(text, limits, { title: stem(name) })),
  help: `A PHP composer.json (a .json whose root has a vendor/package name and require or autoload; convert --from
composer) imports as a package reference doc: the name as the title, the description first, then a facts table
(type, license, homepage, minimum-stability, php); the platform packages (php, ext-*, lib-*) apart; Require and
Require-dev as tables of package and version, as written; Autoload and Autoload-dev as rows of kind (psr-4, psr-0,
classmap, files), namespace and paths; Scripts as a table of commands, an @ reference to another script linked;
Repositories as type and url; extra and config by their keys only. Passwords, tokens and keys show as (hidden)
where a name, an address or their shape tells them, also in a command. Composer is never run, no script runs and
nothing is fetched.`,
  sample: '{"name": "acme/lights", "description": "Turns the lights on.", "type": "library", "license": "MIT", "require": {"php": "^8.2", "ext-json": "*", "guzzlehttp/guzzle": "^7.8"}, "autoload": {"psr-4": {"Acme\\\\Lights\\\\": "src/"}}, "scripts": {"test": "phpunit", "check": ["@test", "phpstan analyse"]}}',
};
