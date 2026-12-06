// SPDX-License-Identifier: Apache-2.0
// action-label: an action block (a call-to-action button) whose label is empty or says only "Click here", or
// whose address is empty, a placeholder or one no writer links (javascript:, data:, a bare path), so it is
// written as its words alone. An action's own address is this rule's, not link-vague's or link-empty's.
// No file or process access, so the playground bundles it.

import { safeUrl } from '@portable-doc/text';
import { isPlaceholder } from './lint-link-empty.js';

/**
 * action-label's problems in `byPath` (each block by its path, in document order): { rule, path, message }.
 * `isVague(words)` is link-vague's test (lint-core's), passed in so this file does not import lint-core back.
 */
export function actionLabelProblems(byPath, isVague, show = String) {
  const out = [];
  const say = (path, message) => out.push({ rule: 'action-label', path, message });
  for (const [path, b] of byPath) {
    if (b.type !== 'action') continue;
    const label = typeof b.label === 'string' ? b.label.trim() : '';
    const href = typeof b.href === 'string' ? b.href.trim() : '';
    if (label === '') say(path, 'the action has no label, so its button shows nothing to click; give it words that say what it does');
    else if (isVague(label)) say(path, `the action says only "${show(label)}"; give it words that say what it does, such as "Book a visit"`);
    const what = label === '' ? 'the action' : `the action "${show(label)}"`;
    if (isPlaceholder(href)) say(path, `${what} goes to ${href === '' ? 'no address' : `"${show(href)}", a placeholder`}; give it the address it opens`);
    else if (safeUrl(href) === null) say(path, `${what} goes to "${show(href)}", which no writer links (only http, https, mailto, tel and ./, ../, /, ? or # addresses), so it shows as words alone; give it a safe address`);
  }
  return out;
}
