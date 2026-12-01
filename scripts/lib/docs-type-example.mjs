// A block page's "Smallest valid block" part: the JSON `portable-doc types <type> --example`
// prints (example() of packages/cli/type-example.js), so an author sees the required fields
// filled in, ready to paste, beside the golden input, which is often large.
import { example } from '../../packages/cli/type-example.js';
import { jsonText } from '../../packages/cli/shared.js';

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

/**
 * The part's HTML for a type. A type no example can be built for says so, with the reason;
 * `build` stands in for example() in tests.
 */
export function examplePart(type, build = example) {
  const built = build(type);
  const shown = built?.block
    ? `<p>The least a <code>${escapeHtml(type)}</code> block needs, as <code>portable-doc types ${escapeHtml(type)} --example</code> prints it.</p><pre class="source example"><code>${escapeHtml(jsonText(built.block))}</code></pre>`
    : `<p>No example can be built for <code>${escapeHtml(type)}</code>: ${escapeHtml(built?.reason ?? 'the schema has no such type')}.</p>`;
  return `<h2>Smallest valid block</h2>${shown}`;
}
