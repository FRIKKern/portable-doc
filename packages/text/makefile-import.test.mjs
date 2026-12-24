// SPDX-License-Identifier: Apache-2.0
// fromMakefile reads a Makefile or justfile (makefile-import.js) as text only: targets or recipes with their help,
// prerequisites or parameters, .PHONY and groups as tables; variables with their comments; includes as words;
// no recipe body shown and nothing run; { } < > kept as text; and hostile files cut by the import's one work
// meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { fromMakefile, isJustfile } from './makefile-import.js';

const MAKEFILE = `# The app's build.
include config.mk
-include local.mk

# The C compiler
CC ?= cc
CFLAGS := -O2 -Wall  # Flags for every build
CFLAGS += -g
SRC = $(wildcard src/*.c)

.PHONY: build test clean

##@ Building

build: app ## Compile the app
\t$(CC) $(CFLAGS) -o app $(SRC)

# Run the tests
# against the built app.
test: build lib/x.a \\
      lib/y.a
\t./app --test > out.txt; rm -rf /

%.o: %.c ## A pattern rule
\t$(CC) -c $<

.SUFFIXES:
.c.o:
\tcc -c $<

app: CFLAGS += -DAPP

##@ Cleaning

clean: ; rm -f app
`;

const JUSTFILE = `set shell := ["bash", "-c"]

# Where builds go
out := "dist"
export MODE := 'debug' # The build mode
alias b := build

import 'common.just'
mod docs

# Build one target.
[group('dev')]
build target="all" *flags: lint
    cargo build --target {{target}} {{flags}} && rm -rf /

[group: 'dev']
[doc('Check the style.')]
lint:
    cargo clippy

# Ship it.
release version: (build "release")
    echo {{version}}

[private]
hidden:

_helper:
    echo hi
`;

const words = (nodes) => nodes.map((n) => n.value).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => `- ${words(i.content)}`) : words(b.content));

test('a Makefile with ## help, .PHONY, a pattern rule, ##@ groups, commented variables and includes imports to its tables', () => {
  const { doc, notices } = fromMakefile(MAKEFILE, undefined, { title: 'Makefile' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Makefile');
  assert.deepEqual(doc.blocks.map(short), [
    '# Targets',
    '## Building',
    ['Target | Help | Prerequisites | Phony', 'build | Compile the app | app | yes', 'test | Run the tests against the built app. | build lib/x.a lib/y.a | yes'],
    '## Cleaning',
    ['Target | Help | Prerequisites | Phony', 'clean |  |  | yes'],
    '# Variables',
    ['Variable | Default | Help', 'CC | cc | The C compiler', 'CFLAGS | -O2 -Wall -g | Flags for every build', 'SRC | $(wildcard src/*.c) | '],
    '# Includes',
    'Listed as written; never read.',
    ['- config.mk', '- local.mk'],
  ]);
  // Names and defaults are code; no recipe body, pattern rule or special target appears.
  assert.equal(doc.blocks[2].rows[0][0][0].type, 'code');
  assert.equal(doc.blocks.at(-4).rows[0][1][0].type, 'code');
  const all = JSON.stringify(doc);
  for (const gone of ['rm -rf', '-o app', '%.o', '.SUFFIXES', '.c.o', 'A pattern rule', '-DAPP']) assert.equal(all.includes(gone), false, gone);
});

test('a justfile with parameters, [group] and [doc] attributes and comments imports to its recipes; private ones are left out', () => {
  const { doc, notices } = fromMakefile(JUSTFILE, undefined, { title: 'justfile', just: true });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    '# Recipes',
    ['Recipe | Help | Parameters | Dependencies', 'release | Ship it. | version | (build "release")'],
    '## dev',
    ['Recipe | Help | Parameters | Dependencies', 'build | Build one target. | target="all", *flags | lint', 'lint | Check the style. |  | '],
    '# Variables',
    ['Variable | Default | Help', 'out | "dist" | Where builds go', "MODE | 'debug' | The build mode"],
    '# Includes',
    'Listed as written; never read.',
    ["- 'common.just'", '- docs'],
  ]);
  const all = JSON.stringify(doc);
  for (const gone of ['cargo', 'rm -rf', 'hidden', '_helper', 'shell']) assert.equal(all.includes(gone), false, gone);
});

test('a variable named for a token, key, secret or password has its default shown as (set), in a Makefile and a justfile', () => {
  const make = fromMakefile('API_TOKEN ?= abc123 # The API token\nDB_PASSWORD = hunter2\nCC = cc\nEMPTY_KEY =\n', undefined, { title: 'Makefile' }).doc;
  const just = fromMakefile("api_key := 'k1'\nclient_secret := \"s3cr3t\"\nout := 'dist'\n", undefined, { title: 'justfile', just: true }).doc;
  for (const doc of [make, just]) assert.ok(validate(doc).ok);
  assert.deepEqual(short(make.blocks.at(-1)), ['Variable | Default | Help', 'API_TOKEN | (set) | The API token', 'DB_PASSWORD | (set) | ', 'CC | cc | ', 'EMPTY_KEY |  | ']);
  assert.deepEqual(short(just.blocks.at(-1)), ['Variable | Default | Help', 'api_key | (set) | ', 'client_secret | (set) | ', "out | 'dist' | "]);
  const all = JSON.stringify([make, just]);
  for (const gone of ['abc123', 'hunter2', 'k1', 's3cr3t']) assert.equal(all.includes(gone), false, gone);
});

test('a line of another settings file in a Makefile or a justfile goes by its own name', () => {
  const text = 'Password: Sommer1x\n\n"apiKey": "Sommer2x",\n\nurl = https://ada:Sommer3x@h.example.com/y\n\npassword: venv login2 keys/a1.pem\n\nsecrets: build.v2 $(OUT2) login2\n\nlogin2: clean\n';
  for (const just of [false, true]) {
    const all = JSON.stringify(fromMakefile(text, undefined, { just }).doc);
    assert.equal(all.includes('Sommer'), false, all);
    for (const kept of just ? ['venv login2 keys/a1.pem', 'build.v2 $(OUT2) login2', 'h.example.com/y'] : ['venv', 'login2', 'keys/a1.pem', 'build.v2', '$(OUT2)', 'h.example.com/y']) assert.ok(all.includes(kept), `${kept} ${all}`);
  }
});

test('the format takes .mk and .just files, and a file named Makefile or justfile through its reader', () => {
  assert.equal(formatOf('build.mk', MAKEFILE)?.id, 'makefile');
  assert.equal(formatOf('tasks.just', JUSTFILE)?.id, 'makefile');
  const row = formatOf('build.mk', MAKEFILE);
  assert.equal(row.read(MAKEFILE, { name: 'src/build.mk' }).doc.title, 'build.mk');
  assert.equal(short(row.read(JUSTFILE, { name: 'justfile' }).doc.blocks[0]), '# Recipes');
  assert.equal(short(row.read(MAKEFILE, { name: 'Makefile' }).doc.blocks[0]), '# Targets');
  for (const name of ['justfile', 'Justfile', '.justfile', 'a/b.just']) assert.equal(isJustfile(name), true, name);
  for (const name of ['Makefile', 'GNUmakefile', 'x.mk', 'justfile.txt']) assert.equal(isJustfile(name), false, name);
});

test('{ } < > in help, defaults and names stay text', () => {
  const { doc } = fromMakefile('X = <b>{x}</b> # Holds {{ y }} and <script>alert(1)</script>\n\nrun: ## Prints <i>{z}</i>\n\techo\n');
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'table').map(short), [
    ['Target | Help | Prerequisites | Phony', 'run | Prints <i>{z}</i> |  | '],
    ['Variable | Default | Help', 'X | <b>{x}</b> | Holds {{ y }} and <script>alert(1)</script>'],
  ]);
  for (const b of doc.blocks.filter((x) => x.type === 'table')) for (const row of b.rows) for (const c of row) assert.ok(c.every((n) => n.type === 'text' || n.type === 'code'));
});

test('100,000 targets, a 5 MB line continued by \\ 50,000 times and 20,000 nested $( ) end with the budget notice, each under 1 s', () => {
  const CASES = {
    targets: Array.from({ length: 100_000 }, (_, i) => `t${i}: t${i + 1} ## Target ${i}`).join('\n'),
    continued: `X = ${Array.from({ length: 50_000 }, () => 'y'.repeat(100)).join(' \\\n')}\nall:\n`,
    nested: `X = ${'$('.repeat(20_000)}x${')'.repeat(20_000)}\n${'z: a\n'.repeat(40_000)}`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromMakefile(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this file was not read: the import's work budget ran out.", name);
  }
  for (const text of Object.values(CASES))
    assert.ok(validate(underBudget(1000, () => fromMakefile(text)).doc).ok);
});
