// SPDX-License-Identifier: Apache-2.0
// A Ruby Gemfile, read as text and never evaluated. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromGemfile } from '../gemfile-import.js';
import { hides } from '../hides-keys.js';

export const format = {
  order: 490,
  id: 'gemfile',
  name: 'Ruby Gemfile',
  ends: ['gemfile'],
  // No other format ends in .gemfile; a file named Gemfile comes by --from gemfile.
  root: (text, end) => end === 'gemfile',
  browser: true,
  read: hides((text, { name, limits } = {}) => fromGemfile(text, limits, { title: typeof name === 'string' ? name.replace(/^.*[/\\]/, '') : undefined })),
  help: `A Ruby Gemfile (*.gemfile, or a file named Gemfile with --from gemfile) imports as a dependency doc titled by its
file name, read as text: Bundler never runs, no line is evaluated and no git or path source is read or fetched. A
facts table of the sources (their user and password left out), the Ruby version and gemspec; then a table per
group, the default group first, from group … do and platforms … do blocks nested by do/end: each gem as code with
its version constraints, platforms, require:, where it comes from (git: with its branch, tag or ref, github:,
path: or source:) and its note (# lines right above it or a # comment after it). A line with other Ruby (if, case,
variables, method calls) is listed as code under "Evaluated at runtime", an address in it without its user and
password. Other passwords, tokens and keys show as (hidden) where a name, an address or their shape tells them.`,
  sample: "source 'https://rubygems.org'\nruby '3.3.0'\n\ngem 'rails', '~> 7.1'\n# The database.\ngem 'pg', '>= 1.1'\n\ngroup :development, :test do\n  gem 'rspec-rails', require: false\nend\n",
};
