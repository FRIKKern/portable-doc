// SPDX-License-Identifier: Apache-2.0
// fromHerokuApp reads a Heroku app.json (herokuapp-import.js): the name as the title, keywords as tags, the
// description, website and repository, then Environment, Add-ons, Buildpacks, Formation and Scripts; secrets and
// URL credentials hidden; scripts shown as code, never run; a .json taken only by its root; text kept as text;
// and hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { format } from './formats/herokuapp.js';
import { fromHerokuApp, herokuAppRoot } from './herokuapp-import.js';

// The doc's blocks in short: a heading as `## text`, a link as `[words](href)`, inline code as `` `x` ``, a
// table as its rows of cell words joined by ' | ', a list as its items' words, an image as `![alt](src)`.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : b.type === 'image' ? `![${b.alt}](${b.src})` : words(b.content));
const read = (app) => fromHerokuApp(JSON.stringify(app), undefined, { title: 'app' });

const APP = {
  name: 'Lights', description: 'Turns   the lights on.', keywords: ['iot', 'node'], success_url: '/welcome',
  website: 'https://lights.example.com', repository: 'https://bot:s3cret@github.com/acme/lights', logo: 'https://lights.example.com/logo.svg',
  // A secret-named value, a generated secret, an optional URL with credentials and the shorthand string form.
  env: { SECRET_KEY: { description: 'Signs sessions.', value: 'abc123', required: true }, SESSION_TOKEN: { description: 'A generated secret.', generator: 'secret' }, DATABASE_URL: { description: 'Where the data is.', value: 'postgres://u:pw9@db.example.com/lights', required: false }, LOG_LEVEL: 'info' },
  addons: ['heroku-redis:mini', { plan: 'heroku-postgresql:essential-0', as: 'DATABASE', options: { version: '16', fork: 'x' } }],
  buildpacks: [{ url: 'heroku/nodejs' }, { url: 'https://github.com/acme/buildpack.git' }],
  formation: { web: { quantity: 2, size: 'standard-1x' }, worker: { quantity: 1 } },
  scripts: { postdeploy: 'npm run seed && rm -rf /', 'pr-predestroy': { command: 'API_KEY=zz9 ./cleanup', size: 'basic' }, test: 'not shown' },
  environments: { test: { scripts: { test: 'npm test' } } },
};

test('an app.json with required and optional env, a secret value and a generated secret, two add-ons, buildpacks, a formation and scripts imports to its tables, the secrets hidden and the scripts shown, not run', () => {
  const { doc, notices } = read(APP);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Lights');
  assert.deepEqual(doc.meta, { tags: ['iot', 'node'] });
  assert.deepEqual(doc.blocks.map(short), [
    'Turns the lights on.',
    'Website: [https://lights.example.com](https://lights.example.com) · Repository: https://(hidden)@github.com/acme/lights',
    '![Logo](https://lights.example.com/logo.svg)',
    '## Environment',
    [
      'Name | Required | Description | Default | Generator',
      '`SECRET_KEY` | yes | Signs sessions. | (hidden) | ',
      '`SESSION_TOKEN` | yes | A generated secret. |  | secret',
      '`DATABASE_URL` | no | Where the data is. | postgres://(hidden)@db.example.com/lights | ',
      '`LOG_LEVEL` | yes |  | info | ',
    ],
    '## Add-ons', ['Plan | As | Options', 'heroku-redis:mini |  | ', 'heroku-postgresql:essential-0 | DATABASE | version, fork'],
    '## Buildpacks', ['heroku/nodejs', 'https://github.com/acme/buildpack.git'],
    '## Formation', ['Process type | Quantity | Size', '`web` | 2 | standard-1x', '`worker` | 1 | '],
    '## Scripts', ['Script | Runs', '`postdeploy` | `npm run seed && rm -rf /`', '`pr-predestroy` | `API_KEY=(hidden) ./cleanup`'],
  ]);
  for (const secret of ['abc123', 's3cret', 'pw9', 'zz9']) assert.ok(!JSON.stringify(doc).includes(secret), secret);
  // The same through import's table, by the .json's root.
  assert.deepEqual(importText('app.json', JSON.stringify(APP)), { doc, notices });
});

test('a .json is taken only when its root holds app.json keys alone and env, addons, buildpacks, formation or scripts.postdeploy', () => {
  const NOT = [
    JSON.stringify({ title: 'Doc', blocks: [] }),
    JSON.stringify({ name: 'lights', version: '1.0.0', description: 'x', scripts: { postdeploy: 'x', build: 'tsc' }, dependencies: { zod: '^3.0.0' } }),
    JSON.stringify({ name: 'acme/lights', require: { php: '^8' } }),
    JSON.stringify({ name: 'Lights', description: 'no setup', scripts: { test: 'x' } }),
    JSON.stringify({ name: 'Lights', env: {}, blocks: [] }),
    JSON.stringify({ meta: { env: {} } }),
    JSON.stringify([{ env: {} }]),
    JSON.stringify({ openapi: '3.1.0', info: { title: 'Pets', version: '1.0' }, paths: {} }),
  ];
  for (const text of NOT) {
    assert.equal(herokuAppRoot(text), false, text);
    assert.notEqual(formatOf('app.json', text)?.id, 'herokuapp', text);
  }
  assert.equal(formatOf('doc.json', NOT[0]), undefined);
  assert.equal(formatOf('package.json', NOT[1])?.id, 'packagejson');
  for (const app of [APP, { env: {} }, { addons: [] }, { buildpacks: [] }, { formation: {} }, { name: 'x', scripts: { postdeploy: 'x' } }]) assert.equal(formatOf('app.json', JSON.stringify(app))?.id, 'herokuapp');
  assert.match(fromHerokuApp('not json').failure.message, /not JSON/);
  assert.match(fromHerokuApp('[1]').failure.message, /not a Heroku app\.json/);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = read({ name: '<b>{x}</b>', description: 'Use {{ name }} or <script>', env: { '<A>': { description: '{a} < b > c', value: '<v>' } }, scripts: { postdeploy: 'echo "{}" > out.txt < in.txt' } });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks.map(short), [
    'Use {{ name }} or <script>',
    '## Environment', ['Name | Required | Description | Default | Generator', '`<A>` | yes | {a} < b > c | <v> | '],
    '## Scripts', ['Script | Runs', '`postdeploy` | `echo "{}" > out.txt < in.txt`'],
  ]);
});

test('a 10,000-deep nested object, 100,000 env entries and a 5 MB description end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const env = Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`VAR_${i}`, { description: `Var ${i}.`, value: `${i}` }]));
  const long = 'x'.repeat(5_000_000);
  const CASES = {
    deep: JSON.stringify({ name: 'deep', addons: [{ plan: 'p', options: 'DEEP' }], env }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`),
    env: JSON.stringify({ name: 'many', env }),
    long: JSON.stringify({ name: 'long', description: long, env: { A: { description: long }, B: { description: long } } }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromHerokuApp(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this app.json was not read: the import's work budget ran out.", name);
  }
  // One 5 MB description within the budget is read whole.
  const one = underBudget(1000, () => fromHerokuApp(JSON.stringify({ description: long, env: {} })));
  assert.deepEqual(one.notices, []);
  assert.equal(short(one.doc.blocks[0]).length, 5_000_000);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'app.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Lights');
  assert.deepEqual(doc.blocks.map(short), [
    'Turns the lights on.',
    'Repository: [https://github.com/acme/lights](https://github.com/acme/lights)',
    '## Environment', ['Name | Required | Description | Default | Generator', '`SECRET_KEY` | yes | Signs sessions. |  | secret', '`WEB_CONCURRENCY` | no | Workers. | 2 | '],
    '## Add-ons', ['Plan | As | Options', 'heroku-postgresql:essential-0 |  | '],
    '## Buildpacks', ['heroku/nodejs'],
    '## Formation', ['Process type | Quantity | Size', '`web` | 1 | basic'],
    '## Scripts', ['Script | Runs', '`postdeploy` | `npm run seed`'],
  ]);
  // Its own ending first, as convert --from and the MCP import tool name their file by it; a .json only by its root.
  assert.deepEqual(format.ends, ['herokuapp', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
  assert.equal(formatOf('doc.herokuapp', '{}')?.id, 'herokuapp');
});
