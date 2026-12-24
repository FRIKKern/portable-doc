// SPDX-License-Identifier: Apache-2.0
// An .editorconfig file as a code style doc, read as text: no file is matched or read. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromEditorconfig } from '../editorconfig-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 267,
  id: 'editorconfig',
  name: 'EditorConfig file',
  ends: ['editorconfig'],
  // Only its own ending, which a file named .editorconfig has and convert --from editorconfig names its input by.
  root: (text, end) => end === 'editorconfig',
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromEditorconfig(text, limits, { title: (typeof name === 'string' && name.replace(/^.*[/\\]/, '')) || undefined })),
  help: `An .editorconfig file (or another file with --from editorconfig) imports as a code style doc titled by its file
name, read as text: no file is matched or read. A line says whether it is the root (root = true). Each [glob]
section is a heading of its glob as written, its note (the # or ; lines right above it), and a table of each
property with its value and what it means in plain words ("indent with 2 spaces", "tabs, shown 4 wide", "LF line
endings", "UTF-8", "trim trailing spaces", "end with a newline", "lines up to 100 characters"); the comments right
above a property are its note. Tool-specific keys (ij_*, and any other key) go in a second table, kept as written.
A value editors do not know for a known property gets a notice. Passwords, tokens and keys show as (hidden) where
a name, an address or their shape tells them.`,
  sample: 'root = true\n\n[*]\nindent_style = space\nindent_size = 2\nend_of_line = lf\ncharset = utf-8\n\n# Make needs tabs.\n[Makefile]\nindent_style = tab\n',
};
