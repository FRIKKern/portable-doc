import { readFileSync } from 'node:fs'
import { renderPortableDocument } from '@portable-doc/react'
import { toPlainText } from '@portable-doc/text'
import { validate } from '@portable-doc/validate'
for (const file of process.argv.slice(2)) {
  const doc = JSON.parse(readFileSync(file, 'utf8'))
  const out = { ok: validate(doc).ok, html: renderPortableDocument(doc.blocks), text: toPlainText(doc) }
  process.stdout.write(JSON.stringify(out) + '\n')
}
