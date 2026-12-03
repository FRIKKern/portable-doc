// SPDX-License-Identifier: Apache-2.0
// The images tool: each image a doc holds, as portable-doc images --json lists it, with what a reader would miss.

import { images } from '../cli/commands/images.js';
import { imageProblems } from '../cli/image-problems.js';

export { MAX_ALT } from '../cli/lint-core.js';
export { PROBLEMS, isSafeSrc } from '../cli/image-problems.js';

/** Every image under `blocks`, nested ones too, in document order: { path, type, src, alt, width, height, problems }. */
export const imageRows = (blocks) => images(blocks).map(({ block, ...row }) => ({ ...row, problems: imageProblems(row) }));
