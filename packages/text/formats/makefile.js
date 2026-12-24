// SPDX-License-Identifier: Apache-2.0
// A Makefile or justfile, read as text and never run. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { hidesKeys } from '../hides-keys.js';
import { fromMakefile, isJustfile } from '../makefile-import.js';

export const format = {
  order: 264,
  id: 'makefile',
  name: 'Makefile or justfile',
  ends: ['mk', 'just'],
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromMakefile(text, limits, { title: (typeof name === 'string' ? name : '').replace(/^.*[/\\]/, ''), just: isJustfile(name) })),
  help: `A Makefile or justfile (.mk or .just; a file named Makefile or justfile with --from makefile) imports as a "how to
build" reference doc, read as text: make and just never run and no recipe line is executed or expanded. The file
name is the title; a Targets (or Recipes) table gives each target's name, its help (a ## comment after it or the #
lines right above it), its prerequisites (or a recipe's parameters and dependencies) and whether .PHONY names it,
one more table under a heading for each ##@ or [group] group; pattern rules and special targets are skipped. A
Variables table gives each assignment's name, default and # comment (a value whose name says it is a password,
token or key shown as "(set)"); include, import and mod lines are listed as words and never read. Recipe bodies
are not shown. Passwords and keys in an address, a command or a note show as (hidden).`,
  sample: '# Build the app.\nbuild: deps ## Compile everything\n\tcc -o app main.c\n\n.PHONY: build\n\nCC ?= cc # The C compiler\n',
};
