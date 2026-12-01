// The doc arrives already rendered: no PortableDoc code ships to the browser.
import doc from './intro.pdoc.json'

const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

document.title = doc.title || document.title
document.querySelector('article').innerHTML = doc.html
document.querySelector('nav').innerHTML = `<ul>${doc.headings
  .map((h) => `<li style="margin-left:${h.level - 1}rem"><a href="#${esc(h.id)}">${esc(h.text)}</a></li>`)
  .join('')}</ul>`
