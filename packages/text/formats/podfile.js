// SPDX-License-Identifier: Apache-2.0
// A CocoaPods Podfile, read as text and never evaluated. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromPodfile } from '../podfile-import.js';

export const format = {
  order: 266,
  id: 'podfile',
  name: 'CocoaPods Podfile',
  ends: ['podfile'],
  // No other format ends in .podfile; a file named Podfile comes by --from podfile.
  root: (text, end) => end === 'podfile',
  browser: true,
  read: (text, { name, limits } = {}) => fromPodfile(text, limits, { title: typeof name === 'string' ? name.replace(/^.*[/\\]/, '') : undefined }),
  help: `A CocoaPods Podfile (*.podfile, or a file named Podfile with --from podfile) imports as an iOS dependency
doc titled by its file name, read as text: pod never runs, no line is evaluated and nothing is fetched. A facts
table of platform, sources and flags (use_frameworks!, inhibit_all_warnings!, …); per target a heading, nested
under its abstract target, with its settings (inherit!, …) and a pods table: each pod as code with its version
constraints, its source (:git with :branch, :tag or :commit, :path, :podspec), its :subspecs and its note (#
lines right above it or a # comment after it, and other options such as :configurations). post_install and
pre_install blocks are shown as code, never run. A line with other Ruby (if, unless, variables, other do
blocks) is listed as code under "Evaluated at runtime". A user or password in an address, and a value whose
name holds KEY, TOKEN, SECRET or PASSWORD, is shown as (hidden).`,
  sample: "platform :ios, '15.0'\nsource 'https://cdn.cocoapods.org/'\nuse_frameworks!\n\ntarget 'App' do\n  # Networking.\n  pod 'Alamofire', '~> 5.8'\n  pod 'MyKit', :path => '../MyKit'\nend\n",
};
