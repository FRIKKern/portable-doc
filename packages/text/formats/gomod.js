// SPDX-License-Identifier: Apache-2.0
// A Go module file (go.mod), read as text: go is never run, no proxy or VCS is contacted and no replaced path is read. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromGoMod } from '../gomod-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 268,
  id: 'gomod',
  name: 'Go module file',
  ends: ['mod'],
  // No other format ends in .mod; go.mod comes by its ending, or by --from gomod under another name.
  root: (text, end) => end === 'mod',
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromGoMod(text, limits, { title: typeof name === 'string' ? name.replace(/^.*[/\\]/, '') : undefined })),
  help: `A Go module file (go.mod, or another name with --from gomod) imports as a module reference doc, read as
text: go is never run, no proxy or VCS is contacted and no replaced path is read. The module path is the
title, a "// Deprecated:" comment on it a warning callout; a facts table of module, go, toolchain, godebug
and tool lines; Requires as two tables, direct and indirect ("// indirect"), each module as code with its
version and note (the // comments above it or after it), sorted by path; Replace as a table (a local path
as text); Exclude as a table; Retract as a list of versions or [low, high] ranges with their reasons. Both
one-line and ( ) block forms are read. A user or password in a URL, and a value whose name holds KEY, TOKEN,
SECRET or PASSWORD, is shown as (hidden).`,
  sample: 'module example.com/app\n\ngo 1.22\n\nrequire (\n\tgolang.org/x/text v0.14.0\n\tgithub.com/pkg/errors v0.9.1 // indirect\n)\n\nreplace example.com/lib => ../lib\n',
};
