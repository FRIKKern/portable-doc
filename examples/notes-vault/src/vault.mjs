// A folder of Obsidian-style notes made into checked, linked docs and one e-book: `npm start` here
// imports vault/ to docs/ (front matter to title and meta, [[wikilinks]] kept), copies the attachments
// beside them, runs `links --check` and `images --check` on docs/ and reports what is missing (a dead
// [[wikilink]] with its did-you-mean), then writes vault.epub with `book`, one chapter per note.
// buildVault({ vault, out, epub }) does the work through the CLI's main(), in memory
// (scripts/example-notes-vault.test.mjs runs it into a temporary folder).
import { main } from '@portable-doc/cli'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const NOTE = /\.(?:md|markdown)$/i

/** `portable-doc <args>` run in memory: { status, stdout, stderr }; exit 2 (usage, unreadable, unwritable) throws. */
async function cli(args) {
  const out = { stdout: '', stderr: '' }
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false }
  const status = await main(args, io)
  if (status > 1) throw new Error(out.stderr.trim() || `portable-doc ${args[0]} exited ${status}`)
  return { status, ...out }
}

/**
 * Import `vault` to `out`, check its links and images, and write the book to `epub`.
 * { docs: [file], deadLinks: [{ file, href, path, near }], missingImages: [{ file, src, path }], chapters }
 */
export async function buildVault({ vault, out, epub, title = 'Garden notes' }) {
  const imported = JSON.parse((await cli(['import', vault, '-o', out, '--json'])).stdout)
  // Attachments (images and other files, not the notes or dot folders) go to the same place under out,
  // so a note's ./attachments/beds.svg still finds its file from the doc.
  fs.cpSync(vault, out, { recursive: true, filter: (src) => !NOTE.test(src) && !path.basename(src).startsWith('.') })
  const links = JSON.parse((await cli(['links', '--check', '--json', out])).stdout)
  const images = JSON.parse((await cli(['images', '--check', '--json', out])).stdout)
  const book = await cli(['book', out, '-o', epub, '--title', title])
  if (book.status !== 0) throw new Error(book.stderr.trim() || 'portable-doc book wrote no book')
  const chapters = Number(/(\d+) chapters?/.exec(book.stderr)?.[1] ?? 0)
  return { docs: imported.files.map((f) => f.output), deadLinks: links.missing, missingImages: images.missing, chapters }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const at = (name) => path.join(root, name)
  const r = await buildVault({ vault: at('vault'), out: at('docs'), epub: at('vault.epub') })
  const rel = (f) => path.relative(root, f)
  console.log(`imported ${r.docs.length} notes to docs/`)
  for (const l of r.deadLinks) console.log(`${rel(l.file)}: dead ${l.href} at ${l.path}${l.near ? `; did you mean ${l.near}?` : ''}`)
  for (const m of r.missingImages) console.log(`${rel(m.file)}: missing image ${m.src} at ${m.path}`)
  console.log(`${r.deadLinks.length} dead link${r.deadLinks.length === 1 ? '' : 's'}, ${r.missingImages.length} missing image${r.missingImages.length === 1 ? '' : 's'}`)
  console.log(`wrote vault.epub: ${r.chapters} chapters`)
}
