// A folder of Obsidian-style notes to checked, linked docs and one e-book: `npm start` here imports
// vault/ to docs/ (front matter to title and meta.tags, [[wikilinks]] kept as links), copies the
// attachments beside them, runs `links --check` and `images --check` and prints what is missing,
// then builds vault.epub with `book`, one chapter per note. buildVault(vault, out) does all of it,
// writing only under `out` (scripts/example-notes-vault.test.mjs runs it in a temp folder).
import { main } from '@portable-doc/cli'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** One `portable-doc` command run in memory: { status, stdout, stderr }; a status over 1 throws. */
async function portableDoc(args) {
  const out = { stdout: '', stderr: '' }
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false }
  const status = await main(args, io)
  if (status > 1) throw new Error(`portable-doc ${args[0]} exited ${status}: ${out.stderr.trim()}`)
  return { status, ...out }
}

/** Each file under `dir` that is not a note, copied to the same place under `to`: the images a note shows. */
function copyAttachments(dir, to, at = '') {
  for (const e of fs.readdirSync(path.join(dir, at), { withFileTypes: true })) {
    const rel = path.join(at, e.name)
    if (e.name.startsWith('.')) continue
    if (e.isDirectory()) copyAttachments(dir, to, rel)
    else if (!/\.(?:md|markdown)$/i.test(e.name)) {
      fs.mkdirSync(path.join(to, at), { recursive: true })
      fs.copyFileSync(path.join(dir, rel), path.join(to, rel))
    }
  }
}

/**
 * The vault at `vault` as docs under `out`/docs and a book at `out`/vault.epub:
 * { docs: names of the docs written, deadLinks: [{ file, href, path, near }], missingImages: [{ file, src, path }],
 *   book: { file, chapters, images } }.
 */
export async function buildVault(vault, out) {
  const docs = path.join(out, 'docs')
  const epub = path.join(out, 'vault.epub')
  const imported = JSON.parse((await portableDoc(['import', vault, '-o', docs, '--json'])).stdout)
  copyAttachments(vault, docs)
  const links = JSON.parse((await portableDoc(['links', '--check', '--json', docs])).stdout)
  const images = JSON.parse((await portableDoc(['images', '--check', '--json', docs])).stdout)
  const book = await portableDoc(['book', docs, '-o', epub, '--title', 'Harbour notes'])
  const [, chapters = 0, packed = 0] = /(\d+) chapters?, (\d+) images? packed/.exec(book.stderr) ?? []
  return {
    docs: imported.files.map((f) => path.relative(docs, f.output).split(path.sep).join('/')),
    deadLinks: links.missing,
    missingImages: images.missing,
    book: { file: epub, chapters: Number(chapters), images: Number(packed) },
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const r = await buildVault(path.join(root, 'vault'), root)
  for (const d of r.docs) console.log(`imported docs/${d}`)
  for (const l of r.deadLinks) console.log(`dead link ${l.href} in ${path.relative(root, l.file)} at ${l.path}${l.near ? `; did you mean ${l.near}?` : ''}`)
  for (const m of r.missingImages) console.log(`missing image ${m.src} in ${path.relative(root, m.file)} at ${m.path}`)
  console.log(`wrote vault.epub: ${r.book.chapters} chapters, ${r.book.images} image${r.book.images === 1 ? '' : 's'}`)
}
