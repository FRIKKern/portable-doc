// SPDX-License-Identifier: Apache-2.0
// A Ruby Gemfile, read as text and never evaluated. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromGemfile } from '../gemfile-import.js';

export const format = {
  order: 268,
  id: 'gemfile',
  name: 'Ruby Gemfile',
  ends: ['gemfile'],
  // No other format ends in .gemfile; a file named Gemfile comes by --from gemfile.
  root: (text, end) => end === 'gemfile',
  browser: true,
  read: (text, { name, limits } = {}) => fromGemfile(text, limits, { title: typeof name === 'string' ? name.replace(/^.*[/\\]/, '') : undefined }),
  help: `A Ruby Gemfile (*.gemfile, or a file named Gemfile with --from gemfile) imports as a dependency doc titled
by its file name, read as text: Bundler never runs, no line is evaluated and no git or path source is read or
fetched. A facts table of sources (with any user, password or token left out), the Ruby version and gemspec;
then a table per group, the default group first (group blocks nested, and group: options), of each gem as code
with its version constraints, platforms (platforms blocks and options), require, source (git: with branch, tag
or ref, github:, path:, source:) and note (# lines right above it or a # comment after it). A line with other
Ruby (if, case, variables, method calls) is listed as code under "Evaluated at runtime".`,
  sample: "source 'https://rubygems.org'\nruby '3.2.2'\n\n# The web framework.\ngem 'rails', '~> 7.1'\ngem 'pg', require: false\n\ngroup :development, :test do\n  gem 'debug', platforms: %i[ mri windows ]\nend\n",
};
