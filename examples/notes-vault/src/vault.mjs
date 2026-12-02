// Turns a folder of Obsidian-style notes into checked, linked docs and one EPUB: `npm start` here
// imports vault/ to docs/ (front matter to title and meta, [[wikilinks]] kept as wikilinks), runs
// links --check (each [[target]], [[target#heading]] and [[target|alias]] against the docs, a dead one
// named with the nearest title) and images --check, then writes vault.epub with book, one chapter per
// note. Each step is the portable-doc command itself, run through @portable-doc/cli's main.
// vault({ notes, out }) is the part scripts/example-notes-vault.test.mjs runs.
import { main } from '@portable-doc/cli'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** One portable-doc command line, its output kept: { code, out, err }. */
async function portableDoc(args) {
  let out = ''
  let err = ''
  const io = {
    stdout: (text) => void (out += text),
    stderr: (text) => void (err += text),
    readStdin: async () => '',
    stdinIsTTY: true,
    stdoutIsTTY: false,
  }
  return { code: await main(args, io), out, err }
}

/**
 * The vault at `notes` as docs under `out`/docs, checked, and as `out`/vault.epub:
 * { docs: [file names], steps: { import, links, images, book } each { code, out, err }, epub }.
 * links exits 1 while a wikilink is dead; import and book failing throw.
 */
export async function vault({ notes, out, title = 'Coffee notes' }) {
  const docs = path.join(out, 'docs')
  const epub = path.join(out, 'vault.epub')
  const steps = {}
  steps.import = await portableDoc(['import', notes, '-o', docs])
  if (steps.import.code !== 0) throw new Error(`import failed:\n${steps.import.err}`)
  // A vault keeps its pictures in attachments/ beside the notes; the docs point at the same
  // relative path, so the folder comes along.
  const attachments = path.join(notes, 'attachments')
  if (fs.existsSync(attachments)) fs.cpSync(attachments, path.join(docs, 'attachments'), { recursive: true })
  steps.links = await portableDoc(['links', '--check', docs])
  steps.images = await portableDoc(['images', '--check', docs])
  steps.book = await portableDoc(['book', docs, '-o', epub, '--title', title])
  if (steps.book.code !== 0) throw new Error(`book failed:\n${steps.book.err}`)
  const names = fs.readdirSync(docs).filter((f) => f.endsWith('.json')).sort()
  return { docs: names, steps, epub }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const here = fileURLToPath(new URL('..', import.meta.url))
  const rel = (p) => path.relative(process.cwd(), p) || '.'
  const { steps } = await vault({ notes: rel(path.join(here, 'vault')), out: rel(here) })
  for (const [name, step] of Object.entries(steps)) {
    console.log(`== ${name} (exit ${step.code})`)
    process.stdout.write(step.out + step.err)
  }
}
