// Drives portable-doc-mcp from a program: `npm start <doc.json>` starts the server, checks and lints
// the doc over stdio and prints each error and lint problem with its JSON pointer, exiting 1 when
// there are any. talk() is the reusable part; checkDoc() is one use of it.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'

export const BIN = fileURLToPath(new URL('./bin/portable-doc-mcp.mjs', import.meta.resolve('@portable-doc/mcp')))
const CLIENT = { name: 'portable-doc-mcp-client-example', version: '0.0.0' }

/**
 * Sends each { method, params } in turn to server (a child process) as one JSON line on its stdin.
 * A notification (method notifications/...) is sent as it is; a request gets the next id and waits
 * for the stdout line with that id, at most timeout ms. Gives the requests' results in order; an
 * error reply, a reply that never comes or a server that exits first rejects.
 */
export async function talk(server, messages, { timeout = 5000 } = {}) {
  const waiting = new Map()
  const lines = readline.createInterface({ input: server.stdout })
  lines.on('line', (line) => {
    let reply
    try {
      reply = JSON.parse(line)
    } catch {
      return // not a message; the server writes only messages here
    }
    waiting.get(reply?.id)?.(reply)
  })
  let id = 0
  const results = []
  try {
    for (const { method, params } of messages) {
      const message = { jsonrpc: '2.0', method, ...(params ? { params } : {}) }
      if (method.startsWith('notifications/')) {
        server.stdin.write(JSON.stringify(message) + '\n')
        continue
      }
      const n = ++id
      const reply = await new Promise((resolve, reject) => {
        const fail = (error) => {
          clearTimeout(timer)
          server.off('exit', exited)
          reject(error)
        }
        const exited = (code) => fail(new Error(`portable-doc-mcp exited (${code}) before it answered ${method}`))
        const timer = setTimeout(() => fail(new Error(`no reply to ${method} in ${timeout} ms`)), timeout)
        server.once('exit', exited)
        waiting.set(n, (r) => {
          clearTimeout(timer)
          server.off('exit', exited)
          resolve(r)
        })
        server.stdin.write(JSON.stringify({ ...message, id: n }) + '\n')
      })
      waiting.delete(n)
      if (reply.error) throw new Error(`${method}: ${reply.error.message}`)
      results.push(reply.result)
    }
  } finally {
    lines.close()
  }
  return results
}

const valueOf = (result) => result.structuredContent ?? JSON.parse(result.content[0].text)
const call = (name, doc) => ({ method: 'tools/call', params: { name, arguments: { doc } } })

/** Starts the server, validates the doc and, when it validates, lints it, then ends the server. */
export async function checkDoc(doc, { timeout = 5000 } = {}) {
  const server = spawn(process.execPath, [BIN], { stdio: ['pipe', 'pipe', 'inherit'] })
  const closed = new Promise((resolve) => server.once('close', resolve))
  try {
    const [, list, checked] = await talk(server, [
      { method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: CLIENT } },
      { method: 'notifications/initialized' },
      { method: 'tools/list' },
      call('validate', doc),
    ], { timeout })
    const { errors = [] } = valueOf(checked)
    const problems = errors.length ? [] : valueOf((await talk(server, [call('lint', doc)], { timeout }))[0]).problems
    return { tools: list.tools.map((t) => t.name), errors, problems, pid: server.pid }
  } finally {
    server.stdin.end() // the server stops when its stdin ends; kill it if it has not by the timeout
    const timer = setTimeout(() => server.kill(), timeout)
    await closed
    clearTimeout(timer)
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2]
  if (!file) {
    console.error('usage: npm start <doc.json>')
    process.exit(2)
  }
  const doc = JSON.parse(fs.readFileSync(path.resolve(process.env.INIT_CWD ?? '.', file), 'utf8'))
  const timeout = Number(process.env.MCP_CLIENT_TIMEOUT_MS) || undefined // a slow machine may wait longer
  const { errors, problems } = await checkDoc(doc, { timeout })
  for (const e of errors) console.log(`error ${e.path || '/'} ${e.code}: ${e.message}`)
  for (const p of problems) console.log(`lint ${p.path} ${p.rule}: ${p.message}`)
  if (!errors.length && !problems.length) console.log(`${file}: no errors, no lint problems`)
  process.exitCode = errors.length || problems.length ? 1 : 0
}
