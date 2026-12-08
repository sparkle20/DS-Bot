import { createServer } from 'node:http'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApprovalHttpHandler } from '../src/http.js'

const temporaryRoot = existsSync('/tmp') ? '/tmp' : tmpdir()

export function temporaryDatabase(t) {
  const directory = mkdtempSync(join(temporaryRoot, 'approval-center-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return join(directory, 'approvals.db')
}

export function item(title, payload = {}) {
  return { title, summary: `Summary for ${title}`, risk: 'low', payload }
}

export function submitInput(count = 3) {
  return {
    title: 'Deploy the release',
    summary: 'Three independent actions for review.',
    items: Array.from({ length: count }, (_, index) => item(`Action ${index + 1}`, { index })),
  }
}

export async function startServer(store) {
  const server = createServer(createApprovalHttpHandler(store))
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  return {
    base: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  }
}

export async function postJson(base, path, value) {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  })
  return { response, body: await response.json() }
}

export function decision(batch, itemId, value, revision = batch.revision, comment = '') {
  return {
    batchId: batch.batchId,
    itemId,
    decision: value,
    comment,
    expectedRevision: revision,
    expectedPayloadHash: batch.items.find(item => item.itemId === itemId).payloadHash,
  }
}
