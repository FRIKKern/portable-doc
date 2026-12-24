// SPDX-License-Identifier: Apache-2.0
// A CocoaPods Podfile, read as text and never evaluated. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromPodfile } from '../podfile-import.js';
import { hides } from '../hides-keys.js';

export const format = {
  order: 491,
  id: 'podfile',
  name: 'CocoaPods Podfile',
  ends: ['podfile'],
  // No other format ends in .podfile; a file named Podfile comes by --from podfile.
  root: (text, end) => end === 'podfile',
  browser: true,
  read: hides((text, { name, limits } = {}) => fromPodfile(text, limits, { title: typeof name === 'string' ? name.replace(/^.*[/\\]/, '') : undefined })),
  help: `A CocoaPods Podfile (*.podfile, or a file named Podfile with --from podfile) imports as an iOS dependency doc
titled by its file name, read as text: CocoaPods never runs, no line is evaluated and no git, path or podspec
source is read or fetched. A facts table of the platform, sources (credentials hidden), flags such as
use_frameworks!, workspace and project; then per target a heading, nested under its abstract target, its own
settings and a table of each pod as code with its version constraints, where it comes from (git: with its branch,
tag or commit, path: or podspec:), its subspecs and its note (other options, # lines right above it or a # comment
after it). Passwords, tokens and keys show as (hidden) where a name, an address or their shape tells them.
post_install and pre_install hooks are shown as code, never run; a line with other Ruby is listed under "Evaluated
at runtime".`,
  sample: "platform :ios, '15.0'\nsource 'https://cdn.cocoapods.org/'\nuse_frameworks!\n\ntarget 'App' do\n  # Networking.\n  pod 'Alamofire', '~> 5.8'\nend\n",
};
