import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createStore } from '../src/store.js'
import { decision, item, submitInput, temporaryDatabase } from './helpers.js'

const MR_ORIGIN = { botId: 'bot-1', roomId: 'room-1', workId: 'W1', sessionId: 'session-1' }

function mrSubmission(headSha = 'a'.repeat(40)) {
  return {
    title: 'Merge the current MR',
    summary: 'Merge only the reviewed head.',
    items: [item('Merge !170', { mrn: '!170', headSha })],
  }
}

test('submits a batch and returns stable payload hashes', () => {
  const store = createStore(':memory:')
  try {
    const batch = store.submit(submitInput(3), { botId: 'bot-1', roomId: 'room-1', workId: 'W1', sessionId: 'session-1' })
    assert.equal(batch.status, 'pending')
    assert.equal(batch.revision, 1)
    assert.equal(batch.items.length, 3)
    assert.deepEqual(batch.items.map(entry => entry.status), ['pending', 'pending', 'pending'])
    assert.match(batch.items[0].payloadHash, /^[a-f0-9]{64}$/)
    assert.notEqual(batch.items[0].payloadHash, batch.items[1].payloadHash)
    assert.deepEqual(batch.origin, {
      botId: 'bot-1', roomId: 'room-1', workId: 'W1', sessionId: 'session-1',
    })
  } finally {
    store.close()
  }
})

test('an MR submission retry returns the original batch after a restart', (t) => {
  const dbPath = temporaryDatabase(t)
  const first = createStore(dbPath)
  const submitted = first.submit(mrSubmission(), MR_ORIGIN)
  first.close()

  const reopened = createStore(dbPath)
  const retried = reopened.submit(mrSubmission(), MR_ORIGIN)
  assert.equal(retried.batchId, submitted.batchId)
  assert.equal(retried.revision, 1)
  assert.equal(retried.events.filter((event) => event.type === 'submitted').length, 1)
  reopened.decide(decision(retried, retried.items[0].itemId, 'approved'))
  const afterDecision = reopened.submit(mrSubmission(), MR_ORIGIN)
  assert.equal(afterDecision.batchId, submitted.batchId)
  assert.equal(afterDecision.status, 'approved')
  assert.equal(afterDecision.revision, 2)
  assert.equal(reopened.listBatches().length, 1)
  reopened.close()
})

test('the MR submission key includes every origin, head, and item identity component', () => {
  const store = createStore(':memory:')
  const first = store.submit(mrSubmission(), MR_ORIGIN)
  const newHead = store.submit(mrSubmission('b'.repeat(40)), MR_ORIGIN)
  assert.notEqual(newHead.batchId, first.batchId)
  for (const key of Object.keys(MR_ORIGIN)) {
    const newOrigin = store.submit(mrSubmission(), { ...MR_ORIGIN, [key]: `${MR_ORIGIN[key]}-other` })
    assert.notEqual(newOrigin.batchId, first.batchId)
  }

  const multipleItems = {
    ...mrSubmission(),
    items: [...mrSubmission().items, item('Merge !171', { mrn: '!171', headSha: 'a'.repeat(40) })],
  }
  const expanded = store.submit(multipleItems, MR_ORIGIN)
  const expandedRetry = store.submit(multipleItems, MR_ORIGIN)
  assert.notEqual(expanded.batchId, first.batchId)
  assert.equal(expandedRetry.batchId, expanded.batchId)
  assert.equal(store.listBatches(100).length, 7)
  store.close()
})

test('generic submissions without MR identities retain their non-idempotent behavior', () => {
  const store = createStore(':memory:')
  const first = store.submit(submitInput(1))
  const second = store.submit(submitInput(1))
  assert.notEqual(second.batchId, first.batchId)
  store.close()
})

test('a database lock timeout is an explicit retryable error', (t) => {
  const dbPath = temporaryDatabase(t)
  const locker = createStore(dbPath)
  const store = createStore(dbPath)
  try {
    store.db.exec('PRAGMA busy_timeout = 1')
    locker.db.exec('BEGIN IMMEDIATE')
    assert.throws(
      () => store.submit(submitInput(1)),
      (error) => {
        assert.equal(error.code, 'database_busy')
        assert.equal(error.details.retryable, true)
        assert.match(error.message, /retry/)
        return true
      },
    )
  } finally {
    locker.db.exec('ROLLBACK')
    locker.close()
    store.close()
  }
})

test('records three independent decisions and a structured receipt', () => {
  const store = createStore(':memory:')
  try {
    const batch = store.submit(submitInput(3))
    const [first, second, third] = batch.items
    const approved = store.decide(decision(batch, first.itemId, 'approved'))
    assert.equal(approved.ok, true)
    assert.equal(approved.receipt.decision, 'approved')
    assert.equal(approved.receipt.revision, 2)
    assert.equal(approved.batch.status, 'pending')

    const rejected = store.decide(decision(approved.batch, second.itemId, 'rejected', 2, 'not this time'))
    assert.equal(rejected.receipt.revision, 3)
    assert.equal(rejected.batch.status, 'pending')

    const changes = store.decide(decision(rejected.batch, third.itemId, 'changes_requested', 3, 'please narrow the scope'))
    assert.equal(changes.receipt.revision, 4)
    assert.equal(changes.batch.status, 'changes_requested')
    assert.deepEqual(changes.batch.items.map(entry => entry.status), ['approved', 'rejected', 'changes_requested'])
    assert.equal(changes.batch.items[2].comment, 'please narrow the scope')
    assert.equal(changes.batch.items[2].decidedBy, 'user')
  } finally {
    store.close()
  }
})

test('only one of two simultaneous decisions at the same revision succeeds', async () => {
  const store = createStore(':memory:')
  try {
    const batch = store.submit(submitInput(1))
    const input = decision(batch, batch.items[0].itemId, 'approved')
    const results = await Promise.allSettled([
      Promise.resolve().then(() => store.decide(input)),
      Promise.resolve().then(() => store.decide(input)),
    ])
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
    const failure = results.find(result => result.status === 'rejected')
    assert.equal(failure.reason.code, 'stale')
    assert.equal(failure.reason.details.currentRevision, 2)
  } finally {
    store.close()
  }
})

test('pending batches survive a process restart', t => {
  const dbPath = temporaryDatabase(t)
  const first = createStore(dbPath)
  const batch = first.submit(submitInput(1))
  first.close()

  const second = createStore(dbPath)
  try {
    const restored = second.getBatch(batch.batchId)
    assert.equal(restored.status, 'pending')
    assert.equal(restored.revision, 1)
    assert.equal(restored.items[0].payloadHash, batch.items[0].payloadHash)
  } finally {
    second.close()
  }
})

test('rejects an empty changes-requested comment', () => {
  const store = createStore(':memory:')
  try {
    const batch = store.submit(submitInput(1))
    assert.throws(
      () => store.decide(decision(batch, batch.items[0].itemId, 'changes_requested', 1, '   ')),
      error => error.code === 'comment_required',
    )
    assert.equal(store.getBatch(batch.batchId).revision, 1)
  } finally {
    store.close()
  }
})

test('a v1 database keeps pending MR approvals idempotent after migration', (t) => {
  const dbPath = temporaryDatabase(t)
  const initial = createStore(dbPath)
  const original = initial.submit(mrSubmission(), MR_ORIGIN)
  initial.close()

  const raw = new DatabaseSync(dbPath)
  if (raw.prepare('PRAGMA user_version').get().user_version === 2) {
    raw.exec(`
      DROP INDEX batches_submission_key;
      ALTER TABLE batches DROP COLUMN submission_key;
      UPDATE batches SET schema_version = 1;
      PRAGMA user_version = 1;
    `)
  }
  raw.close()

  const migrated = createStore(dbPath)
  const beforeRetry = migrated.getBatch(original.batchId)
  assert.equal(beforeRetry.schemaVersion, 2)
  assert.equal(beforeRetry.status, 'pending')
  const retried = migrated.submit(mrSubmission(), MR_ORIGIN)
  assert.equal(retried.batchId, original.batchId)
  assert.equal(migrated.listBatches().length, 1)
  migrated.close()
})

test('revision invalidates every old expectedRevision', () => {
  const store = createStore(':memory:')
  try {
    const batch = store.submit(submitInput(2))
    const first = batch.items[0]
    const revised = store.revise({
      batchId: batch.batchId,
      expectedRevision: 1,
      items: [{ itemId: first.itemId, title: 'Action 1 revised', summary: 'Narrower scope', risk: 'high', payload: { index: 0, revised: true } }],
    })
    assert.equal(revised.revision, 2)
    assert.equal(revised.items[0].status, 'pending')
    assert.notEqual(revised.items[0].payloadHash, first.payloadHash)

    assert.throws(
      () => store.decide(decision(batch, first.itemId, 'approved', 1)),
      error => error.code === 'stale',
    )
    const accepted = store.decide(decision(revised, first.itemId, 'approved', 2))
    assert.equal(accepted.batch.items[0].status, 'approved')
  } finally {
    store.close()
  }
})

test('an approved item cannot be decided again', () => {
  const store = createStore(':memory:')
  try {
    const batch = store.submit(submitInput(2))
    const first = batch.items[0]
    const approved = store.decide(decision(batch, first.itemId, 'approved'))
    assert.equal(approved.batch.items[0].status, 'approved')
    assert.throws(
      () => store.decide(decision(approved.batch, first.itemId, 'rejected', 2)),
      error => error.code === 'already_decided',
    )
  } finally {
    store.close()
  }
})

test('a terminal batch cannot be changed', () => {
  const store = createStore(':memory:')
  try {
    const batch = store.submit(submitInput(1))
    const approved = store.decide(decision(batch, batch.items[0].itemId, 'approved'))
    assert.equal(approved.batch.status, 'approved')
    assert.throws(
      () => store.decide(decision(approved.batch, batch.items[0].itemId, 'rejected', 2)),
      error => error.code === 'batch_closed',
    )
  } finally {
    store.close()
  }
})

test('cancel closes a batch and clarify appends an event', () => {
  const store = createStore(':memory:')
  try {
    const batch = store.submit(submitInput(1))
    const clarification = store.clarify({ batchId: batch.batchId, itemId: batch.items[0].itemId, question: 'Which environment?' })
    assert.equal(clarification.ok, true)
    assert.equal(store.getBatch(batch.batchId).events.at(-1).data.question, 'Which environment?')

    const cancelled = store.cancel({ batchId: batch.batchId, expectedRevision: 1, reason: 'superseded' })
    assert.equal(cancelled.status, 'cancelled')
    assert.throws(
      () => store.decide(decision(cancelled, batch.items[0].itemId, 'approved', 2)),
      error => error.code === 'batch_closed',
    )
  } finally {
    store.close()
  }
})

test('a payload hash mismatch is rejected', () => {
  const store = createStore(':memory:')
  try {
    const batch = store.submit({ title: 'One', items: [item('Action')] })
    const input = decision(batch, batch.items[0].itemId, 'approved')
    input.expectedPayloadHash = '0'.repeat(64)
    assert.throws(() => store.decide(input), error => error.code === 'stale_payload')
  } finally {
    store.close()
  }
})
