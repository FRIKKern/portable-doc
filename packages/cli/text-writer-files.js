// SPDX-License-Identifier: Apache-2.0
// The writer files of @portable-doc/text alone (packages/text/writers/), found when this module loads:
// text-formats.js reaches this module as #text-writer-files (package.json `imports`), so the playground,
// which bundles text-formats.js, takes no render format of the command line's own. The playground's
// build (scripts/playground/build.mjs) puts a module of the same files in its place.
import { WRITER_FOLDERS, loadWriters } from './writer-files.js';

export const WRITER_FILES = await loadWriters([WRITER_FOLDERS[0]]);
