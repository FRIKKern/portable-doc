// SPDX-License-Identifier: Apache-2.0
// A Homebrew Brewfile, read as text and never evaluated. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromBrewfile } from '../brewfile-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 266,
  id: 'brewfile',
  name: 'Homebrew Brewfile',
  ends: ['brewfile'],
  // No other format ends in .brewfile; a file named Brewfile comes by --from brewfile.
  root: (text, end) => end === 'brewfile',
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromBrewfile(text, limits, { title: typeof name === 'string' ? name.replace(/^.*[/\\]/, '') : undefined })),
  help: `A Homebrew Brewfile (*.brewfile, or a file named Brewfile with --from brewfile) imports as a machine setup doc
titled by its file name, read as text: brew bundle never runs and no line is evaluated. A table per kind, in
written order: Taps (with their address, its user and password left out), Formulae, Casks, App Store (mas apps
with their id), VS Code extensions and Whalebrew images, each name as code with its options (args:, link:,
restart_service:, …) and its note (# lines right above it or a # comment after it); cask_args is a line under
Casks. A line with other Ruby (if OS.mac?, unless, variables) is listed as code under "Evaluated at runtime",
an address in it without its user and password. Other passwords, tokens and keys show as (hidden) where a name, an
address or their shape tells them.`,
  sample: '# Command line tools.\ntap "homebrew/cask-fonts"\nbrew "git"\nbrew "postgresql@16", restart_service: :changed\ncask "firefox", args: { appdir: "~/Applications" }\nmas "Xcode", id: 497799835\nvscode "esbenp.prettier-vscode"\n',
};
