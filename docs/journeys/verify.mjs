// Replay the F03 reason table and F04 run in JOURNEYS.md from the repository root.
// Pass the directory containing Jason and Barkpark's compiled validator.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { validate } from '@portable-doc/validate'

const beams = process.argv[2]
assert.ok(beams, 'Pass the Elixir beam directory')
const read = file => JSON.parse(readFileSync(file, 'utf8'))
const files = dir => readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => dir + '/' + f)
const client = new Client({ name: 'journeys', version: '1' })
await client.connect(new StdioClientTransport({ command: process.execPath, args: ['packages/mcp/bin/portable-doc-mcp.mjs'] }))

async function call(name, args) {
  const reply = await client.callTool({ name, arguments: args })
  assert.ok(!reply.isError, JSON.stringify(reply.content).slice(0, 300))
  return reply.structuredContent
}

const codePaths = errors => errors.map(({ code, path }) => [code, path]).sort()
const elixir = `
IO.read(:stdio, :eof) |> Jason.decode!() |> Enum.map(fn doc ->
  case Barkpark.PortableDoc.Validate.validate(doc) do
    :ok -> []
    {:error, errors} -> errors
  end
end) |> Jason.encode!() |> IO.puts()
`

async function compare(rows) {
  const results = JSON.parse(execFileSync('elixir', ['-pa', beams, '-e', elixir], {
    input: JSON.stringify(rows.map(r => r.doc)), encoding: 'utf8'
  }))
  assert.equal(results.length, rows.length)
  for (const [i, { file, doc, expect = [] }] of rows.entries()) {
    const js = validate(doc)
    const mcp = await call('validate', { doc })
    assert.equal(js.ok, expect.length === 0, file)
    assert.deepEqual(mcp, js, file)
    assert.deepEqual(codePaths(js.errors ?? []), codePaths(expect), file)
    assert.deepEqual(codePaths(results[i]), codePaths(expect), file)
  }
}

try {
  const broken = files('fixtures/broken').map(file => ({ file, ...read(file) }))
  const valid = [
    ...files('fixtures/valid').map(file => ({ file, doc: read(file) })),
    ...files('goldens/blocks').map(file => ({ file, doc: { blocks: [read(file).input] } })),
    { file: 'nested-list', doc: read('goldens/nested-list-carriers.json') },
    ...files('goldens/ops').flatMap(file => ['before', 'after'].map(key => ({ file, doc: read(file)[key] })))
  ]
  assert.equal(broken.length, 34)
  assert.ok(broken.every(row => row.expect.length))
  assert.equal(valid.length, 120)
  await compare([...broken, ...valid])
  const pairs = broken.flatMap(row => row.expect)
  console.log('F03:', broken.length, 'refused,', pairs.length, 'matching code/path pairs,', valid.length, 'accepted')
  console.log(Object.fromEntries(Object.entries(Object.groupBy(pairs, p => p.code)).map(([k, v]) => [k, v.length])))

  const notes = read(new URL('./f04.json', import.meta.url))
  assert.equal(notes.length, 50)
  const rows = []
  for (const [i, markdown] of notes.entries()) {
    const ops = [{ op: 'insert-markdown', at: 'end', markdown }]
    const result = await call('apply_ops', { doc: { blocks: [] }, ops })
    assert.ok(result.ok && result.check.ok && result.doc.blocks.length >= 2, 'draft ' + (i + 1))
    rows.push({ file: 'draft ' + (i + 1), doc: result.doc })
  }
  assert.equal(new Set(rows.map(r => JSON.stringify(r.doc.blocks[0].content))).size, 50)
  await compare(rows)
  const blocks = rows.flatMap(r => r.doc.blocks)
  console.log('F04:', rows.length, 'written,', rows.length, 'accepted, 0 invalid,', blocks.length, 'blocks,', new Set(blocks.map(b => b.type)).size, 'types')
  console.log(createHash('sha256').update(JSON.stringify(rows, null, 2) + '\n').digest('hex'))
} finally {
  await client.close()
}
