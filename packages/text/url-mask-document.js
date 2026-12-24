// SPDX-License-Identifier: Apache-2.0
// CLI/MCP adapter. The old rendering stays inside the text package.
import { protectUrls } from './url-secret.js';
export { lastCheck } from './masked-doc.js';
export { keySpans } from './plain-keys.js';
export { MaskingRefused } from './url-mask-map.js';

export function redactUrlText(text, { scan, permitted }) {
  const { previous, shown, spans } = protectUrls(text, { scan, permitted });
  return { shown, spans, changed: previous !== shown };
}
