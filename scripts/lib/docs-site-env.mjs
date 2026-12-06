// SPDX-License-Identifier: Apache-2.0
// The environment every child of the docs site build runs in (the CLI and MCP examples, the recipes),
// so what they print never depends on the machine: UTC and the C locale, which Node reads as en-US.
// The fixed day they see comes from docs-site-clock.mjs.

/** `env` with the time zone and locale pinned. */
export function siteEnv(env = process.env) {
  const out = { ...env, TZ: 'UTC', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' };
  for (const name of Object.keys(out)) if (name.startsWith('LC_') && name !== 'LC_ALL') delete out[name];
  return out;
}
