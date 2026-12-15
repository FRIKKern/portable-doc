# @portable-doc/react

The canonical React renderer for PortableDoc's type-keyed block format. It is a
pure renderer: no hooks, browser globals, Barkpark client, or Barkpark runtime
package is required.

```tsx
import { PortableDoc } from '@portable-doc/react'
import '@portable-doc/react/paper-surface.css'

export function Article() {
  return <PortableDoc value={[{ type: 'heading', level: 1, text: 'Hello' }]} />
}
```

Use `renderPortableDocument(blocks)` when a framework needs the inner HTML
string rather than a React element.

Use `renderPage(value, { title, css, cssHref })` when a server with no React
(Express, an Astro endpoint) serves a doc: it returns one whole `<!doctype html>`
page, titled from `title`, else the doc's title, else `PortableDoc`, with the
stylesheet inline (`css`) or linked (`cssHref`) and the render inside the
selected surface div. It takes the render options below too.

## Next.js starter look

For the barkpark-next-starter paper layout, import the starter stylesheet once
and select the look on each document. No Tailwind setup is needed.

```tsx
import { PortableDoc } from '@portable-doc/react'
import '@portable-doc/react/next-starter.css'

export function Article() {
  return <PortableDoc look="next-starter" value={[
    { type: 'heading', level: 1, text: 'Release notes' },
    { type: 'divider' },
    { type: 'callout', content: ['New this week'] },
  ]} />
}
```

The `bp-next-starter` column uses a 1rem gap and keeps empty paragraphs in
the flow. Dividers are plain horizontal rules, callouts without a tone use
the blue info style, and wide tables scroll inside the column. The stylesheet
follows the system light or dark preference. Both stylesheets can share a page.

For a full page, use `renderPage(value, { look: 'next-starter', cssHref: '/next-starter.css' })`
and serve the stylesheet at that URL. For a fragment, put the result of
`renderPortableDocument(value, { look: 'next-starter' })` inside your own
`<div class="bp-next-starter">`.

## Render options

`PortableDoc` takes these props; `renderPortableDocument` takes the same ones
except `value` (its first argument), `className`, `lang` and `dir`:

- `value`: the type-keyed PortableDocument block array, or a whole `{ blocks }`
  document (the shape `validate`, the CLI and the playground use), which renders
  the same as its array.
- `look`: `'default'` (the `bp-paper-surface` root and `paper-surface.css`) or
  `'next-starter'` (above). Omitted or unknown values keep the default output.
- `className`: extra class(es) appended to the selected surface root.
- `lang` and `dir`: written on the root, so a screen reader picks the doc's
  voice and a right-to-left doc runs right. Each comes from its prop, else from
  a `{ blocks, meta }` doc's `meta.lang` and `meta.dir`. A `lang` that is not a
  language tag (`he`, `pt-BR`), or a `dir` other than `ltr`, `rtl` or `auto`, is
  left out.
- `strings`: the renderer's chrome words in your language, keyed by the English
  text. Omitted, chrome renders in English; a missing key keeps its English.
  Some keys carry `%{name}` slots that the renderer fills after lookup, so keep
  them in your text: `{ 'Allow %{tool}?': 'Tillat %{tool}?' }`. Values are plain
  text: write no HTML in them.
- `inlineObjects`: HTML renderers for inline object types, keyed by type. A type
  without one shows its text in a `bp-inline-object` span, as does one whose
  renderer throws or returns a non-string.
- `blocks`: opt-in block emitters for types the core renderer does not ship. They
  never replace a core type. One that throws or returns a non-string renders the
  `Unsupported block` placeholder, as an unknown type does.
- `blockOverrides`: opt-in replacements for registered core block types;
  `renderDefault` keeps a replacement composable. One that throws or returns a
  non-string renders `renderDefault()`, the core block.
- `blockAttributes`: extra escaped `data-*` or `aria-*` attributes for each
  block's emitted root. `true` writes a bare `data-*` name but `aria-*="true"`;
  `false`, `null` and non-finite numbers are left out, as is any name the root
  already has. A callback that throws adds nothing.
- `wikilink`: opt-in renderer for core wikilink nodes and marks. One that throws
  or returns a non-string keeps the default wikilink HTML.
- `headingIds`: gives every heading an `id` to link to: its own `id`, else a
  slug of its text, unique in the render (`intro`, `intro-2`). Off by default.
  `headingAnchors(value)` lists those headings as `[{ level, text, id }]` in
  render order, with the same ids, for a sidebar of your own.
- `idPrefix`: with `headingIds`, written before every heading id (`post-1-install`),
  so two docs on one page keep distinct anchors; `headingAnchors(value, { idPrefix })`
  gives the same ids. Anything but letters, digits, `-` and `_` is ignored.
- `lazyImages`: writes `loading="lazy" decoding="async"` on every `<img>` (image,
  figure, card media, field image), so a long doc does not fetch all its
  pictures on open. Off by default.
- `headingOffset`: writes each heading that many levels deeper (`1`: h1 becomes
  h2), capped at h6, so a doc can sit under a page's own h1. The toc and heading
  ids stay the same. A whole number from 0 to 5; anything else is ignored. Off
  (0) by default.
- `externalLinks`: `'new-tab'` writes `target="_blank" rel="noopener noreferrer"`
  on every `http(s)` link (inline links, link marks, action buttons, source
  refs), so an off-site link opens in a new tab. `#anchors`, relative and
  `mailto:` links stay as they are. Off by default.
- `resolveUrl`: a function given each address the doc holds (inline links, link
  marks, image, figure, video and card media, action buttons) that returns the
  address to write, e.g. `./setup.json#install` → `/docs/setup#install`. Its answer
  still goes through the URL check, so a refused one writes `#`. `#anchors` are not
  passed; a throw or a non-string answer keeps the address as written.
- `section`: renders only the top-level heading with that `id` and the blocks
  under it, up to the next heading of the same or a higher level, as the MCP
  `section` tool cuts it, so a docs site can make a page per section. No such
  heading renders nothing. Off (the whole doc) by default.
- `omitTypes`: leaves out every block of these types wherever it sits (a
  section's blocks, a callout's body, a tab), so one doc can hold notes readers
  should not see: `omitTypes={['chat-thinking', 'task-board']}`. A value that is
  not an array is ignored. Off by default.
- `contents`: writes a `<nav class="bp-contents">` before the blocks, a nested
  list of links to each heading, h1 to h3 (`{ depth: 2 }` stops at h2), and gives
  the headings the ids `headingIds` writes. Its `Contents` label goes through
  `strings`. A doc with no headings writes no nav. Off by default.

A form question without an `id` gets the control name `q-<form>-<index>`,
counted from 0 in each render. Two `PortableDoc`s on one page, each with an
id-less form, both write `name="q-0-0"`, so choosing a radio in one clears the
other. Give each question a page-unique `id` to keep the two renders apart.

`blocks` emitters, override, wikilink and inline object callbacks return trusted
HTML: the renderer does not escape what they return, so they must escape any
author data they emit. The main entry exports the renderer's own helpers for
this: `escapeHtml` for text and `escapeAttr` for attribute values.

For documents with schema fields or transclusions, register the opt-in renderers.

```tsx
import { embedBlocks } from '@portable-doc/react/embed'
import { fieldBlocks } from '@portable-doc/react/field-blocks'

const renderers = { ...fieldBlocks, ...embedBlocks() }
```

Pass `renderers` as the `blocks` prop or render option. Without a resolved target,
`embedBlocks()` renders an inert placeholder. Pass only HTML you rendered or
trust when supplying a target map to `embedBlocks`.

The initial source extraction is recorded in `SOURCE.json`. The R6.1 Barkpark
follow-up will keep its old `@barkpark/react/portable-doc` path as a
compatibility re-export; that cross-repository change is deliberately separate
from this package.
