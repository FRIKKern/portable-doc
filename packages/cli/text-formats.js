// SPDX-License-Identifier: Apache-2.0
// The output formats @portable-doc/text writes as one text file that the playground has as a tab: the
// rows of formats.js's table, from packages/text/writers/<name>.js, that give a `label` (the tab's) and a
// `file` ([extension, media type], what a download of it is saved as). The playground bundles this file
// for its text tabs, Copy and Download, so a writer file with a label is a tab there with no other edit.
// It reads only @portable-doc/text's writer files (#text-writer-files), none of the command line's own.
import { WRITER_FILES } from '#text-writer-files';
import { formatTable } from './writer-rows.js';

/** The text tabs, as formats.js describes them, in their writers' order. */
export const TEXT_FORMATS = Object.freeze(formatTable(WRITER_FILES).filter((row) => row.label));
