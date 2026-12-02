// SPDX-License-Identifier: Apache-2.0
// The values the completion scripts offer, written into the script when it is printed:
// block types and aliases (as `types` lists them), reason codes (as `codes` lists them), and the
// values a flag or a first argument takes where its usage names them as a|b|c, and lint's rules.

import { CODES, blockSchema } from '@portable-doc/validate';
import { RULES } from './lint-core.js';

// Only plain words go into a script, so no name can break its quoting.
const plain = (words) => words.filter((w) => /^[A-Za-z0-9_-]+$/.test(w));

/** The block type names and aliases, sorted. */
export function typeWords() {
  const blocks = Object.keys(blockSchema.definitions?.blocks ?? {});
  const aliases = Object.keys(blockSchema.definitions?.aliases ?? {});
  return plain([...new Set([...blocks, ...aliases])]).sort();
}

/** The reason codes, in the order `codes` lists them. */
export const codeWords = () => plain([...CODES]);

const CHOICE = '([A-Za-z0-9_-]+(?:\\|[A-Za-z0-9_-]+)+)';

/** { command: { '--flag': [values] } } from usage lines naming a flag's values as `--flag a|b|c` or `--flag <a|b|c>`. */
export function flagValues(commands) {
  const out = {};
  for (const c of commands.values()) {
    for (const [, flag, words] of c.usage.matchAll(new RegExp(`(--[a-z][a-z0-9-]*)[ =]<?${CHOICE}(?![A-Za-z0-9_|-])`, 'g'))) {
      out[c.name] ??= {};
      out[c.name][flag] ??= plain(words.split('|'));
    }
  }
  return out;
}

/** { command: [values] } for a command whose usage starts `<a|b|c>`, one value from the list as its first argument. */
const firstArgValues = (commands) =>
  Object.fromEntries([...commands.values()].flatMap((c) => {
    const m = c.usage.match(new RegExp(`^Usage: \\S+ ${c.name} <${CHOICE}>(?![.])`));
    return m ? [[c.name, plain(m[1].split('|'))]] : [];
  }));

/** { types, codes, args, flags }: the type words, the code words, which command takes which as its one argument, and each command's flag values (lint --ignore, --only and --explain take its rules). */
export function completionValues(commands = new Map()) {
  const types = typeWords();
  const codes = codeWords();
  const flags = flagValues(commands);
  if (commands.has('lint')) flags.lint = { ...flags.lint, '--ignore': plain(RULES), '--only': plain(RULES), '--explain': plain(RULES) };
  return { types, codes, args: { ...firstArgValues(commands), types, codes }, flags };
}
