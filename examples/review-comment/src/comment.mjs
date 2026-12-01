// One review comment for a docs pull request: `npm start -- base/ head/` compares each doc
// (each .json file, in subfolders too) present in either folder with `portable-doc diff --markdown`
// and prints one Markdown comment: a heading per changed doc with its change list, "added" or
// "removed" for a doc only on one side, and a closing count. Pipe it to `gh pr comment -F -`.
// commentFor(baseDir, headDir) is the pure part (scripts/example-review-comment.test.mjs runs it);
// it only reads the two folders.
import { main } from '@portable-doc/cli'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const mdEscape = (s) => s.replace(/[!-/:-@[-`{-~]/g, '\\$&')

/** The .json files under `dir`, as sorted paths with forward slashes, or none when it does not exist. */
const docsIn = (dir) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.json') && fs.statSync(path.join(dir, f)).isFile()).map((f) => f.split(path.sep).join('/'))
    : []

/** `portable-doc diff --markdown a b` run in memory: its change list without the line naming the two paths, or '' when equal. */
async function diffMarkdown(a, b) {
  const out = { stdout: '', stderr: '' }
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false }
  const status = await main(['diff', '--markdown', path.resolve(a), path.resolve(b)], io)
  if (status > 1) throw new Error(out.stderr.trim() || `portable-doc diff exited ${status}`)
  if (status === 0) return ''
  // The first line is "<a> → <b>: <counts>"; the heading names the doc, so keep only the counts.
  const [first, ...rest] = out.stdout.trimEnd().split('\n')
  return [first.slice(first.lastIndexOf(': ') + 2), ...rest].join('\n')
}

/** The Markdown comment for every doc that differs between `baseDir` and `headDir`. */
export async function commentFor(baseDir, headDir) {
  const [base, head] = [new Set(docsIn(baseDir)), new Set(docsIn(headDir))]
  const sections = []
  for (const name of [...new Set([...base, ...head])].sort()) {
    const title = `### ${mdEscape(name)}`
    if (!head.has(name)) sections.push(`${title}\n\nremoved`)
    else if (!base.has(name)) sections.push(`${title}\n\nadded`)
    else {
      const changes = await diffMarkdown(path.join(baseDir, name), path.join(headDir, name))
      if (changes) sections.push(`${title}\n\n${changes}`)
    }
  }
  if (!sections.length) return 'No doc changed.\n'
  const count = `${sections.length} doc${sections.length === 1 ? '' : 's'} changed`
  return `${sections.join('\n\n')}\n\n${count}\n`
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const [baseDir, headDir] = process.argv.slice(2)
  if (!baseDir || !headDir) {
    console.error('usage: npm start -- <base folder> <head folder>')
    process.exitCode = 2
  } else process.stdout.write(await commentFor(baseDir, headDir))
}
