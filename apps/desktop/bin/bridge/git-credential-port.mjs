#!/usr/bin/env node
// Git credential helper for github.com fetch/clone.
// Called by git as: `!"<node>" "<this-script>" get|store|erase`
// Reads credential attributes from stdin; for `get` + github.com, emits a fresh installation token.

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
} catch {
  // No credentials — git falls through to the next helper or fails cleanly.
  process.exit(0)
}

process.stdout.write(`protocol=https\nhost=github.com\nusername=x-access-token\npassword=${token}\n`)
