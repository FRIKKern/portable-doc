// SPDX-License-Identifier: Apache-2.0
// A link between docs as Hugo's {{< ref >}} shortcode, both ways. toMarkdown's flavor 'hugo' writes
// a relative link to a doc's .json as [words]({{< ref "x.md" >}}), so Hugo resolves the page, and
// import reads that destination ({{< >}} or {{% %}}, ref or relref) back as ./x.json.

const PATH = String.raw`(\.\/|(?:\.\.\/)+)?([\w-][^\s"\\:?#{}<>]*)`;
const ANCHOR = String.raw`(#[^\s"\\{}<>]*)?`;
const DOC = new RegExp(`^${PATH}\\.json${ANCHOR}$`);
const REF = new RegExp(`^\\{\\{([<%])\\s*(?:rel)?ref\\s+"${PATH}\\.md${ANCHOR}"\\s*([>%])\\}\\}`);

/** A relative link to a doc's .json (./x.json, ../a/x.json#part) as the {{< ref "x.md" >}} naming its Hugo page, else null. */
export function refOf(url) {
  const m = DOC.exec(url);
  return m ? `{{< ref "${m[1] === './' ? '' : m[1] ?? ''}${m[2]}.md${m[3] ?? ''}" >}}` : null;
}

/** A {{< ref "x.md" >}} link destination at src[pos], as markdown-it's parseLinkDestination gives one ({ ok, pos, str }, str ./x.json), else null. */
export function refDestination(src, pos, max) {
  if (src.charCodeAt(pos) !== 0x7b) return null; // {
  const m = REF.exec(src.slice(pos, Math.min(max, pos + 1024)));
  if (!m || (m[1] === '<') !== (m[5] === '>')) return null;
  return { ok: true, pos: pos + m[0].length, str: `${m[2] ?? './'}${m[3]}.json${m[4] ?? ''}` };
}
