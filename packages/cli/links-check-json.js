// SPDX-License-Identifier: Apache-2.0
// `links --check --json`: the missing addresses as one object a script or a bot can read, each with its file.

/** One doc's missing rows ({ href, path, near } from missingLinks) as { file, href, path, near }, near null when none. */
export const missingRows = (file, missing) => missing.map((l) => ({ file, href: l.href, path: l.path, near: l.near ?? null }));

/** { missing, checked, skipped }, and errors: [{ file, message }] only when a file could not be read. */
export const checkJson = (missing, checked, skipped, errors) => ({ missing, checked, skipped, ...(errors.length ? { errors } : {}) });
