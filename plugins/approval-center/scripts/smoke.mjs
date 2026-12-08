import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApprovalHttpHandler } from '../src/http.js'
import { createStore } from '../src/store.js'
import { createTools } from '../src/tools.js'

const directory = mkdtempSync(join(existsSync('/tmp') ? '/tmp' : tmpdir(), 'approval-center-smoke-'))
const dbPath = join(directory, 'approvals.db')
let store = createStore(dbPath)
let server
let checks = 0

function check(name) {
  checks += 1
  process.stdout.write(`PASS ${checks}. ${name}\n`)
}

async function start() {
  server = createServer(createApprovalHttpHandler(store))
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return `http://127.0.0.1:${server.address().port}`
}

async function stop() {
  if (server !== undefined) {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    server = undefined
  }
}

async function getJson(base, path) {
  const response = await fetch(`${base}${path}`)
  return { response, body: await response.json() }
}

async function postJson(base, value) {
  const response = await fetch(`${base}/approval-center/api/decide`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  })
  return { response, body: await response.json() }
}

function decision(batch, entry, value, comment = '') {
  return {
    batchId: batch.batchId,
    itemId: entry.itemId,
    decision: value,
    comment,
    expectedRevision: batch.revision,
    expectedPayloadHash: entry.payloadHash,
  }
}

const tools = createTools(store, options => options)

async function callTool(name, args, exec = {}) {
  const tool = tools.find(candidate => candidate.name === name)
  if (tool === undefined) throw new Error(`missing tool ${name}`)
  return JSON.parse(await tool.execute(args, exec))
}

async function main() {
  const base = await start()

  const submitted = await callTool('approval_submit', {
    title: 'Ship the release',
    summary: 'Three actions that need an explicit user decision.',
    items: [
      { title: 'Publish package', summary: 'Upload the package to the registry.', risk: 'medium', payload: { action: 'publish', version: '1.2.3' } },
      { title: 'Restart service', summary: 'Restart the production service.', risk: 'high', payload: { action: 'restart', service: 'api' } },
      { title: 'Notify customers', summary: 'Send the release note to customers.', risk: 'low', payload: { action: 'notify', audience: 'customers' } },
    ],
  }, { agent: { id: 'session-smoke' } })
  assert.equal(submitted.ok, true)
  assert.equal(submitted.items.length, 3)

  const snapshot = await getJson(base, '/approval-center/api/snapshot?limit=50')
  assert.equal(snapshot.response.status, 200)
  let batch = snapshot.body.batches.find(candidate => candidate.batchId === submitted.batchId)
  assert.ok(batch)
  assert.equal(batch.items.length, 3)
  assert.equal(batch.origin.sessionId, 'session-smoke')

  const first = await postJson(base, decision(batch, batch.items[0], 'approved'))
  assert.equal(first.response.status, 200)
  const second = await postJson(base, decision(first.body.batch, first.body.batch.items[1], 'rejected', 'not this time'))
  assert.equal(second.response.status, 200)
  const third = await postJson(base, decision(second.body.batch, second.body.batch.items[2], 'changes_requested', 'please narrow the audience'))
  assert.equal(third.response.status, 200)
  assert.equal(third.body.batch.status, 'changes_requested')

  const shown = await callTool('approval_show', { batchId: submitted.batchId })
  assert.equal(shown.ok, true)
  assert.deepEqual(shown.batch.items.map(entry => entry.status), ['approved', 'rejected', 'changes_requested'])
  assert.equal(shown.batch.items[0].payloadHash, batch.items[0].payloadHash)
  check('3-item batch was submitted, each item decided through HTTP, and approval_show returned the structured result')

  const concurrent = store.submit({ title: 'Concurrent decision', items: [{ title: 'Only once', summary: 'Two windows click together.', risk: 'low', payload: { id: 1 } }] })
  const concurrentInput = decision(concurrent, concurrent.items[0], 'approved')
  const concurrentResults = await Promise.all([postJson(base, concurrentInput), postJson(base, concurrentInput)])
  assert.deepEqual(concurrentResults.map(result => result.response.status).sort((a, b) => a - b), [200, 409])
  assert.equal(concurrentResults.find(result => result.response.status === 409).body.code, 'stale')
  check('two simultaneous decisions at revision 1: exactly one succeeded, the other returned stale')

  const emptyBatch = store.submit({ title: 'Empty comment', items: [{ title: 'Needs changes', summary: 'Must explain why.', risk: 'low', payload: { id: 2 } }] })
  const empty = await postJson(base, decision(emptyBatch, emptyBatch.items[0], 'changes_requested', '   '))
  assert.equal(empty.response.status, 422)
  assert.equal(empty.body.code, 'comment_required')
  check('empty changes-requested comment was rejected with comment_required')

  const reviseBatch = store.submit({ title: 'Revise me', items: [{ title: 'Original', summary: 'Original summary', risk: 'medium', payload: { version: 1 } }] })
  const revised = await callTool('approval_revise', {
    batchId: reviseBatch.batchId,
    expectedRevision: 1,
    items: [{ itemId: reviseBatch.items[0].itemId, title: 'Revised', summary: 'Revised summary', risk: 'high', payload: { version: 2 } }],
  })
  assert.equal(revised.ok, true)
  assert.equal(revised.batch.revision, 2)
  const oldRevision = await postJson(base, decision(reviseBatch, reviseBatch.items[0], 'approved'))
  assert.equal(oldRevision.response.status, 409)
  assert.equal(oldRevision.body.code, 'stale')
  const newRevision = await postJson(base, decision(revised.batch, revised.batch.items[0], 'approved'))
  assert.equal(newRevision.response.status, 200)
  check('after revision, the old expectedRevision was stale and the new revision was accepted')

  const lockedBatch = store.submit({
    title: 'Approved item is locked',
    items: [
      { title: 'Keep approved', summary: 'This one is already approved.', risk: 'low', payload: { id: 3 } },
      { title: 'Still pending', summary: 'This one is still pending.', risk: 'low', payload: { id: 4 } },
    ],
  })
  const lockedApproved = await postJson(base, decision(lockedBatch, lockedBatch.items[0], 'approved'))
  assert.equal(lockedApproved.response.status, 200)
  const relock = await postJson(base, decision(lockedApproved.body.batch, lockedApproved.body.batch.items[0], 'rejected'))
  assert.equal(relock.response.status, 409)
  assert.equal(relock.body.code, 'already_decided')
  check('an already approved item could not be changed')

  const restartInput = {
    title: 'Survives restart',
    items: [{ title: 'Merge !170', summary: 'Retry the same MR submission.', risk: 'low', payload: { mrn: '!170', headSha: 'a'.repeat(40) } }],
  }
  const restartOrigin = { botId: 'bot-smoke', roomId: 'room-smoke', workId: 'W-smoke', sessionId: 'session-smoke' }
  const restartBatch = store.submit(restartInput, restartOrigin)
  const beforeRestartCount = store.listBatches(100).length
  await stop()
  store.close()
  const restored = JSON.parse(execFileSync(process.execPath, [
    '--input-type=module',
    '--eval',
    `import { createStore } from ${JSON.stringify(new URL('../src/store.js', import.meta.url).href)}
const store = createStore(process.argv[1])
try {
  const batch = store.submit(JSON.parse(process.argv[3]), JSON.parse(process.argv[4]))
  process.stdout.write(JSON.stringify({ pid: process.pid, batch, batchCount: store.listBatches(100).length }))
} finally {
  store.close()
}`,
    dbPath,
    restartBatch.batchId,
    JSON.stringify(restartInput),
    JSON.stringify(restartOrigin),
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }))
  assert.notEqual(restored.pid, process.pid)
  assert.equal(restored.batch.status, 'pending')
  assert.equal(restored.batch.revision, 1)
  check('pending batch survived a process restart')
  assert.equal(restored.batch.batchId, restartBatch.batchId)
  assert.equal(restored.batchCount, beforeRestartCount)
  check('MR submission retry in another process returned the original batch without a duplicate')

  process.stdout.write(`SMOKE PASS (${checks} checks)\n`)
}

main().catch(error => {
  process.stderr.write(`SMOKE FAIL: ${error.stack || error}\n`)
  process.exitCode = 1
}).finally(async () => {
  await stop()
  try { store.close() } catch {}
  rmSync(directory, { recursive: true, force: true })
})
