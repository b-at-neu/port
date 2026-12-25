#!/usr/bin/env node
// Git credential helper: for `get` + github.com, emits a fresh installation token from the bridge.

import { createInterface } from 'node:readline'
import { fetchToken } from './client.mjs'

const action = process.argv[2]

// Only `get` requires a response; `store` and `erase` are no-ops.
if (action !== 'get') process.exit(0)

const rl = createInterface({ input: process.stdin, terminal: false })
const attrs = {}
for await (const line of rl) {
  if (line === '') break
  const eq = line.indexOf('=')
  if (eq > 0) attrs[line.slice(0, eq)] = line.slice(eq + 1)
}
rl.close()

if (attrs['host'] !== 'github.com') process.exit(0)

let token
try {
  token = await fetchToken()
} catch (error) {
  process.stderr.write(`git-credential-port: ${error instanceof Error ? error.message : String(error)}\n`)
}

// `quit=1` stops git before it asks another helper, askpass or the terminal.
process.stdout.write(token === undefined ? 'quit=1\n' : `protocol=https\nhost=github.com\nusername=x-access-token\npassword=${token}\n`)
