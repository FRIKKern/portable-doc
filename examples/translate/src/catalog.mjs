// A translator workflow: `npm run extract` here writes docs/<name>.strings.json for each
// docs/<name>.json, one entry per text a reader sees, keyed by its JSON pointer:
// { "/blocks/0/content/0/value": { "source": "Before you start", "nb": "Før du begynner" } }.
// Translators fill the target for their language; `npm run apply -- nb` writes docs/<name>.nb.json
// with those words in place, ids and structure untouched, meta.lang set, and checks it with validate.
// extract(doc) and apply(doc, catalog, lang) are the pure parts (scripts/example-translate.test.mjs).
import { validate } from '@portable-doc/validate'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Keys whose string value a reader sees, wherever they sit in a block: an image's alt, a figure's caption. */
const TEXT_KEYS = new Set(['alt', 'caption', 'title', 'text'])
/** Blocks whose strings are code or maths, not words to translate. */
const NOT_WORDS = new Set(['code', 'code-tabs', 'diff', 'equation', 'terminal'])
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const step = (key) => String(key).replaceAll('~', '~0').replaceAll('/', '~1')
const unstep = (s) => s.replaceAll('~1', '/').replaceAll('~0', '~')

/** Each text a reader sees in `doc`, as { pointer: { source } }, in reading order. */
export function extract(doc) {
  const strings = {}
  const walk = (node, path) => {
    if (Array.isArray(node)) return node.forEach((v, i) => walk(v, `${path}/${i}`))
    if (!isObject(node) || NOT_WORDS.has(node.type)) return
    for (const [key, v] of Object.entries(node)) {
      const at = `${path}/${step(key)}`
      if (path === '' && key === 'meta') continue
      const words = typeof v === 'string' && v.trim() !== ''
      if (words && ((key === 'value' && node.type === 'text') || TEXT_KEYS.has(key))) strings[at] = { source: v }
      else walk(v, at)
    }
  }
  walk(doc, '')
  return strings
}

/** The value `pointer` names in `doc`, or undefined. */
export function resolve(doc, pointer) {
  let node = doc
  for (const s of pointer.split('/').slice(1)) node = node == null ? undefined : node[unstep(s)]
  return node
}

/**
 * `doc` in `lang`: each catalog entry's target for `lang` put at its pointer, meta.lang set.
 * An entry without a target keeps its source words and is listed in `missing`; one whose
 * source no longer matches the doc (the doc changed since extract) is left alone and listed in `stale`.
 */
export function apply(doc, catalog, lang) {
  const out = structuredClone(doc)
  const missing = []
  const stale = []
  for (const [pointer, entry] of Object.entries(catalog)) {
    if (resolve(out, pointer) !== entry.source) { stale.push(pointer); continue }
    const target = entry[lang]
    if (typeof target !== 'string' || target.trim() === '') { missing.push(pointer); continue }
    const at = pointer.lastIndexOf('/')
    resolve(out, pointer.slice(0, at))[unstep(pointer.slice(at + 1))] = target
  }
  out.meta = { ...out.meta, lang }
  return { doc: out, missing, stale }
}

/** The source docs in `dir`: <name>.json, not a catalog or a translation (no dot in <name>). */
const sources = (dir) => fs.readdirSync(dir).filter((f) => /^[^.]+\.json$/.test(f)).sort().map((f) => f.slice(0, -5))
const read = (url) => JSON.parse(fs.readFileSync(url, 'utf8'))
const write = (url, value) => fs.writeFileSync(url, `${JSON.stringify(value, null, 2)}\n`)

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const docs = new URL('../docs/', import.meta.url)
  const [way, lang] = process.argv.slice(2)
  if (way === 'extract') {
    for (const name of sources(docs)) {
      const file = new URL(`${name}.strings.json`, docs)
      const old = fs.existsSync(file) ? read(file) : {}
      const fresh = extract(read(new URL(`${name}.json`, docs)))
      // Targets already filled are kept while their source words are the same.
      for (const [p, e] of Object.entries(fresh)) if (old[p]?.source === e.source) fresh[p] = { ...old[p], ...e }
      write(file, fresh)
      console.log(`wrote docs/${name}.strings.json: ${Object.keys(fresh).length} strings`)
    }
  } else if (way === 'apply' && /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(lang ?? '')) {
    for (const name of sources(docs)) {
      const file = new URL(`${name}.strings.json`, docs)
      if (!fs.existsSync(file)) { console.log(`${name}: no catalog, run npm run extract first`); continue }
      const { doc, missing, stale } = apply(read(new URL(`${name}.json`, docs)), read(file), lang)
      write(new URL(`${name}.${lang}.json`, docs), doc)
      console.log(`wrote docs/${name}.${lang}.json`)
      for (const p of missing) console.log(`  ${name}: ${p} has no ${lang} target, source words kept`)
      for (const p of stale) console.log(`  ${name}: ${p} changed since extract, run npm run extract again`)
      const result = validate(doc)
      if (!result.ok) {
        for (const e of result.errors) console.error(`  ${name}: ${e.path} ${e.message}`)
        process.exitCode = 1
      }
    }
  } else {
    console.error('usage: node src/catalog.mjs extract | apply <lang>')
    process.exitCode = 2
  }
}
