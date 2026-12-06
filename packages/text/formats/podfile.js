// SPDX-License-Identifier: Apache-2.0
// A CocoaPods Podfile, read as text and never evaluated. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromPodfile } from '../podfile-import.js';

export const format = {
  order: 487,
  id: 'podfile',
  name: 'CocoaPods Podfile',
  ends: ['podfile'],
  // No other format ends in .podfile; a file named Podfile comes by --from podfile.
  root: (text, end) => end === 'podfile',
  browser: true,
  read: (text, { name, limits } = {}) => fromPodfile(text, limits, { title: typeof name === 'string' ? name.replace(/^.*[/\\]/, '') : undefined }),
  help: `A CocoaPods Podfile (*.podfile, or a file named Podfile with --from podfile) imports as an iOS dependency doc
titled by its file name, read as text: pod install never runs and no line is evaluated. A facts table gives the
platform, the sources and the flags (use_frameworks!, …); each target and abstract_target is a heading, nested as
written, with its settings (inherit!, …) and a pods table: each pod as code, its version constraints, its source
(:git with :branch, :tag or :commit, :path, :podspec), its :subspecs and its note (other options such as
:configurations, and # comments). A user and password in an address, and a value whose name holds KEY, TOKEN,
SECRET or PASSWORD, show as "(hidden)". post_install and pre_install hooks are shown as code, never run; any other
Ruby line (if, def, variables) is listed under "Evaluated at runtime".`,
  sample: "platform :ios, '15.0'\nuse_frameworks!\n\ntarget 'App' do\n  # Networking.\n  pod 'Alamofire', '~> 5.8'\n  pod 'Kingfisher', :git => 'https://github.com/onevcat/Kingfisher.git', :branch => 'master'\nend\n",
};
