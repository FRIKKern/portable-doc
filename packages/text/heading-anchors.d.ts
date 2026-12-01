// SPDX-License-Identifier: Apache-2.0
/** Letters and digits of any script, lowercased; every other run one dash. */
export function slug(text: string): string;
/** A heading's anchor: its own non-blank id, else a slug of its text, else `section`; `-2`, `-3` once `seen` holds it. */
export function anchor(seen: Set<string>, id: unknown, text: string): string;
