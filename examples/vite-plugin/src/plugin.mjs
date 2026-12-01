// portableDoc(): a Vite plugin that turns `import doc from './intro.pdoc.json'` into
// { title, html, text, headings }, built once at compile time, so the browser never renders it.
// html is renderPortableDocument with headingIds, text is toPlainText, headings is headingAnchors
// (the same ids the html carries). A doc that fails validate stops the build with its first
// reason code and JSON path. Nothing here comes from Vite: transform is plain, so a test calls it.
//
// It runs before Vite's own JSON step (enforce: 'pre') and hands it JSON, not JS: Vite would
// otherwise parse the doc into a module first, or fail parsing ours. Vite's JSON step then makes
// the default export (and named exports, by default) as for any .json import.
import { headingAnchors, renderPortableDocument } from '@portable-doc/react'
import { toPlainText } from '@portable-doc/text'
import { validate } from '@portable-doc/validate'

const DOC_RE = /\.pdoc\.json(?:$|\?)/

function titleOf(doc, headings) {
  if (typeof doc.title === 'string' && doc.title.trim()) return doc.title.trim()
  return headings.find((h) => h.text.trim())?.text.trim() ?? ''
}

export function portableDoc() {
  return {
    name: 'portable-doc',
    enforce: 'pre',
    transform(code, id) {
      if (!DOC_RE.test(id)) return null
      const file = id.replace(/\?.*$/, '')
      let doc
      try {
        doc = JSON.parse(code.replace(/^﻿/, ''))
      } catch (e) {
        return this.error(`${file} is not JSON: ${e.message}`)
      }
      const result = validate(doc)
      if (!result.ok) {
        const [first] = result.errors
        return this.error(`${file} fails validate: ${first.code} at ${first.path || '/'}`)
      }
      const headings = headingAnchors(doc)
      const out = {
        title: titleOf(doc, headings),
        html: renderPortableDocument(doc, { headingIds: true }),
        text: toPlainText(doc),
        headings,
      }
      return { code: JSON.stringify(out), map: { mappings: '' } }
    },
  }
}
