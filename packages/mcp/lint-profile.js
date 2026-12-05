// SPDX-License-Identifier: Apache-2.0
// The lint and check tools' profile: strict or relaxed, the settings init --profile writes into
// portable-doc.json, read from that one table (packages/cli/profiles.js), merged under the config
// argument as init merges a profile under a file's own keys, so config's keys and each separate
// argument still win.

import { PROFILES, mergeUnder } from '../cli/profiles.js';
import { bad } from './tool-kit.js';

/** The built-in profiles, as init --profile takes them. */
export const PROFILE_NAMES = Object.keys(PROFILES).sort();

/** The profile argument's schema. */
export const profileSchema = {
  type: 'string',
  enum: PROFILE_NAMES,
  description:
    'relaxed or strict: the lint rules, severities and budget portable-doc init --profile writes into portable-doc.json, applied as config is; ' +
    'relaxed leaves every lint rule a warning; strict makes heading-jump, image-alt, link-words and table-head errors, heading-case in sentence case and long-sentence warnings, turns section-empty, chart-caption and video-captions on, with 800 words a section as its budget; ' +
    'config\'s own keys and each separate argument win over it',
};

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `args` with `args.profile`'s config merged under `args.config` (its own keys kept); without profile, `args` as it is. */
export function withProfile(args) {
  if (!Object.hasOwn(args, 'profile')) return args;
  const name = args.profile;
  if (typeof name !== 'string' || !Object.hasOwn(PROFILES, name)) {
    const given = typeof name === 'string' ? JSON.stringify([...name].slice(0, 100).join('')) : JSON.stringify(name);
    throw bad(`unknown profile ${given}; the profiles: ${PROFILE_NAMES.join(', ')}`);
  }
  const out = { ...args };
  delete out.profile;
  const own = Object.hasOwn(args, 'config') ? args.config : {};
  // A config that is not an object stays as sent, for withConfig to refuse with the reader's message.
  out.config = isMap(own) ? mergeUnder(own, structuredClone(PROFILES[name].config), false).config : own;
  return out;
}
