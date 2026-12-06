import { renderPage } from '@portable-doc/react'
import { readFileSync } from 'node:fs'
console.log(renderPage(JSON.parse(readFileSync(process.argv[2] ?? 'doc.json', 'utf8'))))
