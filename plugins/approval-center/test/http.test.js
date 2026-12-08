import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../src/store.js'
import { decision, postJson, startServer, submitInput, temporaryDatabase } from './helpers.js'

test('serves the snapshot and the decide endpoint', async t => {
  const store = createStore(':memory:')
  const server = await startServer(store)
  t.after(async () => {
    await server.close()
    store.close()
  })

  const batch = store.submit(submitInput(3))
  const health = await fetch(`${server.base}/approval-center/api/health`)
  assert.equal(health.status, 200)
  assert.deepEqual(await health.json(), { ok: true, schemaVersion: 2 })

  const snapshot = await fetch(`${server.base}/approval-center/api/snapshot?limit=50`)
  assert.equal(snapshot.status, 200)
  const listed = await snapshot.json()
  assert.equal(listed.batches[0].batchId, batch.batchId)
  assert.equal(listed.batches[0].items.length, 3)

  const one = await fetch(`${server.base}/approval-center/api/snapshot?batchId=${encodeURIComponent(batch.batchId)}`)
  assert.equal(one.status, 200)
  assert.equal((await one.json()).batch.items.length, 3)

  const approved = await postJson(server.base, '/approval-center/api/decide', decision(batch, batch.items[0].itemId, 'approved'))
  assert.equal(approved.response.status, 200)
  assert.equal(approved.body.ok, true)
  assert.equal(approved.body.receipt.decision, 'approved')
  assert.equal(approved.body.batch.revision, 2)

  const stale = await postJson(server.base, '/approval-center/api/decide', decision(batch, batch.items[1].itemId, 'approved'))
  assert.equal(stale.response.status, 409)
  assert.equal(stale.body.code, 'stale')

  const emptyComment = await postJson(server.base, '/approval-center/api/decide',
    decision(approved.body.batch, batch.items[1].itemId, 'changes_requested', 2, '  '))
  assert.equal(emptyComment.response.status, 422)
  assert.equal(emptyComment.body.code, 'comment_required')

  const changed = await postJson(server.base, '/approval-center/api/decide',
    decision(approved.body.batch, batch.items[1].itemId, 'changes_requested', 2, 'please revise'))
  assert.equal(changed.response.status, 200)
  assert.equal(changed.body.batch.status, 'changes_requested')
})

test('maps a SQLite lock timeout to a retryable 503 response', async t => {
  const dbPath = temporaryDatabase(t)
  const locker = createStore(dbPath)
  const store = createStore(dbPath)
  const server = await startServer(store)
  t.after(async () => {
    try { locker.db.exec('ROLLBACK') } catch {}
    await server.close()
    store.close()
    locker.close()
  })

  const batch = store.submit(submitInput(1))
  const itemId = batch.items[0].itemId
  store.db.exec('PRAGMA busy_timeout = 1')
  locker.db.exec('BEGIN IMMEDIATE')
  const locked = await postJson(server.base, '/approval-center/api/decide', decision(batch, itemId, 'approved'))
  assert.equal(locked.response.status, 503)
  assert.equal(locked.body.code, 'database_busy')
  assert.equal(locked.body.retryable, true)

  locker.db.exec('ROLLBACK')
  const retried = await postJson(server.base, '/approval-center/api/decide', decision(batch, itemId, 'approved'))
  assert.equal(retried.response.status, 200)
  assert.equal(retried.body.receipt.decision, 'approved')
})

test('rejects malformed requests and unknown routes', async t => {
  const store = createStore(':memory:')
  const server = await startServer(store)
  t.after(async () => {
    await server.close()
    store.close()
  })

  const wrongType = await fetch(`${server.base}/approval-center/api/decide`, { method: 'POST', body: '{}' })
  assert.equal(wrongType.status, 400)
  assert.equal((await wrongType.json()).code, 'invalid')

  const badJson = await fetch(`${server.base}/approval-center/api/decide`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{',
  })
  assert.equal(badJson.status, 400)

  const tooLarge = await fetch(`${server.base}/approval-center/api/decide`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ value: 'x'.repeat(65 * 1024) }),
  })
  assert.equal(tooLarge.status, 413)
  assert.equal((await tooLarge.json()).code, 'too_large')

  const wrongMethod = await fetch(`${server.base}/approval-center/api/decide`)
  assert.equal(wrongMethod.status, 405)
  assert.equal(wrongMethod.headers.get('allow'), 'POST')

  const unknown = await fetch(`${server.base}/approval-center/api/nope`)
  assert.equal(unknown.status, 404)

  const missing = await fetch(`${server.base}/approval-center/api/snapshot?batchId=missing`)
  assert.equal(missing.status, 404)
})
