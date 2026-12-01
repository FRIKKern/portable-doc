// Renders the playground's starter doc to a full HTML page: `npm start` here writes
// out/index.html with a copy of @portable-doc/react/paper-surface.css beside it, so opening
// out/index.html in a browser shows the doc as a styled page. renderPage(doc) is the pure part
// (scripts/example-react-app.test.mjs runs it); the rest only reads the starter and writes files.
import { PortableDoc } from '@portable-doc/react'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

export function renderPage(doc) {
  const body = renderToStaticMarkup(createElement(PortableDoc, { value: doc, headingIds: true }))
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PortableDoc example</title>
<link rel="stylesheet" href="paper-surface.css">
</head>
<body>
${body}
</body>
</html>
`
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const starter = new URL('../../../scripts/playground/starter.json', import.meta.url)
  const out = new URL('../out/', import.meta.url)
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(new URL('index.html', out), renderPage(JSON.parse(fs.readFileSync(starter, 'utf8'))))
  fs.copyFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), new URL('paper-surface.css', out))
  console.log(`wrote ${fileURLToPath(new URL('index.html', out))}`)
}
