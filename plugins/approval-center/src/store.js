import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export const SCHEMA_VERSION = 2
export const MAX_BODY_BYTES = 64 * 1024
export const MAX_PAYLOAD_BYTES = 32 * 1024

const TERMINAL = new Set(['approved', 'rejected', 'cancelled'])
const DECISIONS = new Set(['approved', 'rejected', 'changes_requested'])
const RISKS = new Set(['low', 'medium', 'high'])

export class ApprovalError extends Error {
  constructor(code, message, details = {}) {
    super(message)
    this.name = 'ApprovalError'
    this.code = code
    this.details = details
  }
}

function fail(message) {
  throw new ApprovalError('invalid', message)
}

function text(value, field, { required = false, max = 4000 } = {}) {
  if (value === undefined || value === null) {
    if (required) fail(`${field} is required`)
    return ''
  }
  if (typeof value !== 'string') fail(`${field} must be a string`)
  const result = value.trim()
  if (required && result.length === 0) fail(`${field} is required`)
  if (result.length > max) fail(`${field} exceeds ${max} characters`)
  return result
}

function id(value, field) {
  return text(value, field, { required: true, max: 200 })
}

function revision(value) {
  if (!Number.isSafeInteger(value) || value < 1) fail('expectedRevision must be a positive integer')
  return value
}

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
}

function payloadOf(value) {
  if (value === undefined || value === null) return null
  let encoded
  try {
    encoded = canonicalJson(value)
  } catch {
    fail('payload must be JSON serializable')
  }
  if (encoded === undefined) fail('payload must be JSON serializable')
  if (Buffer.byteLength(encoded, 'utf8') > MAX_PAYLOAD_BYTES) fail(`payload exceeds ${MAX_PAYLOAD_BYTES} bytes`)
  return JSON.parse(encoded)
}

function payloadHash(item) {
  return createHash('sha256').update(canonicalJson({
    title: item.title,
    summary: item.summary,
    risk: item.risk,
    payload: item.payload,
  })).digest('hex')
}

function identityText(value) {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value)
  return ''
}

function submissionKey(origin, items) {
  const identities = items.map(item => {
    const payload = item.payload
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null
    const mrn = identityText(payload.mrn)
    const headSha = identityText(payload.headSha)
    return mrn && headSha ? { mrn, headSha } : null
  })
  if (identities.some(identity => identity === null)) return null
  return createHash('sha256').update(canonicalJson({ origin, items: identities })).digest('hex')
}

function isSqliteBusy(error) {
  return error?.errcode === 5 || error?.errcode === 6
}

function normalizeItem(item, position, { existing = false } = {}) {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) fail(`items[${position}] must be an object`)
  const normalized = {
    ...(existing ? { itemId: id(item.itemId, `items[${position}].itemId`) } : {}),
    title: text(item.title, `items[${position}].title`, { required: true, max: 200 }),
    summary: text(item.summary, `items[${position}].summary`, { required: true, max: 4000 }),
    risk: item.risk === undefined ? 'medium' : item.risk,
    payload: payloadOf(item.payload),
  }
  if (!RISKS.has(normalized.risk)) fail(`items[${position}].risk must be low, medium, or high`)
  normalized.payloadHash = payloadHash(normalized)
  return normalized
}

function normalizeItems(items, { existing = false } = {}) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 20) fail('items must contain 1 to 20 entries')
  return items.map((item, index) => normalizeItem(item, index, { existing }))
}

function now() {
  return new Date().toISOString()
}

function actorOf(actor) {
  return actor && typeof actor === 'object'
    ? { kind: String(actor.kind || 'unknown'), via: String(actor.via || 'unknown') }
    : { kind: 'unknown', via: 'unknown' }
}

function parseJson(value) {
  return JSON.parse(value)
}

export class ApprovalStore {
  constructor(dbPath) {
    if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true })
    this.dbPath = dbPath
    this.db = new DatabaseSync(dbPath)
    this.db.exec('PRAGMA journal_mode = WAL')
    this.db.exec('PRAGMA foreign_keys = ON')
    this.db.exec('PRAGMA busy_timeout = 5000')
    this.migrate()
  }

  migrate() {
    this.transaction(() => {
      const current = this.db.prepare('PRAGMA user_version').get().user_version
      if (![0, 1, SCHEMA_VERSION].includes(current)) throw new Error(`unsupported approval schema ${current}`)
      if (current === SCHEMA_VERSION) return
      if (current === 0) {
        this.db.exec(`
          CREATE TABLE batches (
            id TEXT PRIMARY KEY,
            schema_version INTEGER NOT NULL,
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            submission_key TEXT,
            revision INTEGER NOT NULL,
            mode TEXT NOT NULL,
            status TEXT NOT NULL,
            origin_bot_id TEXT,
            origin_room_id TEXT,
            origin_work_id TEXT,
            origin_session_id TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          CREATE TABLE items (
            id TEXT PRIMARY KEY,
            batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
            position INTEGER NOT NULL,
            title TEXT NOT NULL,
            summary TEXT NOT NULL,
            risk TEXT NOT NULL,
            payload_hash TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            status TEXT NOT NULL,
            decision TEXT,
            comment TEXT,
            decided_at TEXT,
            decided_by TEXT,
            UNIQUE(batch_id, position)
          );
          CREATE INDEX items_batch ON items(batch_id, position);
          CREATE TABLE events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
            item_id TEXT,
            type TEXT NOT NULL,
            revision INTEGER NOT NULL,
            actor_json TEXT NOT NULL,
            data_json TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX events_batch ON events(batch_id, id);
        `)
      } else {
        this.db.exec('ALTER TABLE batches ADD COLUMN submission_key TEXT')
        this.backfillSubmissionKeys()
      }
      this.db.exec('CREATE UNIQUE INDEX batches_submission_key ON batches(submission_key)')
      this.db.prepare('UPDATE batches SET schema_version = ?').run(SCHEMA_VERSION)
      this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
    })
  }

  backfillSubmissionKeys() {
    const batches = this.db.prepare(`SELECT id, origin_bot_id, origin_room_id, origin_work_id, origin_session_id
      FROM batches WHERE submission_key IS NULL ORDER BY created_at, id`).all()
    const update = this.db.prepare('UPDATE batches SET submission_key = ? WHERE id = ?')
    const seen = new Set()
    for (const batch of batches) {
      const items = this.db.prepare('SELECT payload_json FROM items WHERE batch_id = ? ORDER BY position').all(batch.id)
        .map(item => ({ payload: parseJson(item.payload_json) }))
      const key = submissionKey({
        botId: batch.origin_bot_id,
        roomId: batch.origin_room_id,
        workId: batch.origin_work_id,
        sessionId: batch.origin_session_id,
      }, items)
      if (!key || seen.has(key)) continue
      update.run(key, batch.id)
      seen.add(key)
    }
  }

  close() {
    this.db.close()
  }

  transaction(run) {
    try {
      this.db.exec('BEGIN IMMEDIATE')
      const result = run()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      try { this.db.exec('ROLLBACK') } catch {}
      if (isSqliteBusy(error)) {
        throw new ApprovalError('database_busy', 'database is busy; retry the request', { retryable: true })
      }
      throw error
    }
  }

  submit(input, origin = {}, actor = { kind: 'bot', via: 'tool' }) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) fail('input must be an object')
    const title = text(input.title, 'title', { required: true, max: 200 })
    const description = text(input.summary, 'summary', { max: 4000 })
    const items = normalizeItems(input.items)
    const normalizedOrigin = {
      botId: text(origin.botId, 'origin.botId', { max: 200 }) || null,
      roomId: text(origin.roomId, 'origin.roomId', { max: 200 }) || null,
      workId: text(origin.workId, 'origin.workId', { max: 200 }) || null,
      sessionId: text(origin.sessionId, 'origin.sessionId', { max: 200 }) || null,
    }
    const key = submissionKey(normalizedOrigin, items)
    const batchId = `b_${randomUUID()}`
    const timestamp = now()
    const normalizedActor = actorOf(actor)
    const storedBatchId = this.transaction(() => {
      if (key) {
        const existing = this.db.prepare('SELECT id FROM batches WHERE submission_key = ?').get(key)
        if (existing) return existing.id
      }
      this.db.prepare(`INSERT INTO batches (
        id, schema_version, title, description, submission_key, revision, mode, status,
        origin_bot_id, origin_room_id, origin_work_id, origin_session_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, 'per_item', 'pending', ?, ?, ?, ?, ?, ?)`).run(
        batchId, SCHEMA_VERSION, title, description, key,
        normalizedOrigin.botId, normalizedOrigin.roomId, normalizedOrigin.workId, normalizedOrigin.sessionId,
        timestamp, timestamp,
      )
      const insert = this.db.prepare(`INSERT INTO items (
        id, batch_id, position, title, summary, risk, payload_hash, payload_json, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`)
      for (const [position, item] of items.entries()) {
        insert.run(`i_${randomUUID()}`, batchId, position, item.title, item.summary, item.risk, item.payloadHash, JSON.stringify(item.payload))
      }
      this.insertEvent(batchId, null, 'submitted', 1, normalizedActor, { title, itemCount: items.length }, timestamp)
      return batchId
    })
    return this.getBatch(storedBatchId)
  }

  revise(input, actor = { kind: 'bot', via: 'tool' }) {
    const batchId = id(input?.batchId, 'batchId')
    const expectedRevision = revision(input?.expectedRevision)
    const items = normalizeItems(input?.items, { existing: true })
    const timestamp = now()
    const normalizedActor = actorOf(actor)
    this.transaction(() => {
      const batch = this.requireBatch(batchId)
      this.assertRevision(batch, expectedRevision)
      this.assertOpen(batch)
      const update = this.db.prepare(`UPDATE items SET
        title = ?, summary = ?, risk = ?, payload_hash = ?, payload_json = ?,
        status = 'pending', decision = NULL, comment = NULL, decided_at = NULL, decided_by = NULL
        WHERE id = ?`)
      for (const item of items) {
        const current = this.db.prepare('SELECT * FROM items WHERE id = ? AND batch_id = ?').get(item.itemId, batchId)
        if (!current) throw new ApprovalError('not_found', `item ${item.itemId} was not found in this batch`)
        if (current.status !== 'pending' && current.status !== 'changes_requested') {
          throw new ApprovalError('already_decided', `item ${item.itemId} is already ${current.status} and cannot be revised`)
        }
        update.run(item.title, item.summary, item.risk, item.payloadHash, JSON.stringify(item.payload), item.itemId)
      }
      const nextRevision = batch.revision + 1
      this.db.prepare("UPDATE batches SET revision = ?, status = 'pending', updated_at = ? WHERE id = ?").run(nextRevision, timestamp, batchId)
      this.insertEvent(batchId, null, 'revised', nextRevision, normalizedActor, { itemIds: items.map(item => item.itemId) }, timestamp)
    })
    return this.getBatch(batchId)
  }

  cancel(input, actor = { kind: 'bot', via: 'tool' }) {
    const batchId = id(input?.batchId, 'batchId')
    const expectedRevision = revision(input?.expectedRevision)
    const reason = text(input?.reason, 'reason', { required: true, max: 2000 })
    const timestamp = now()
    this.transaction(() => {
      const batch = this.requireBatch(batchId)
      this.assertRevision(batch, expectedRevision)
      this.assertOpen(batch)
      const nextRevision = batch.revision + 1
      this.db.prepare("UPDATE batches SET revision = ?, status = 'cancelled', updated_at = ? WHERE id = ?").run(nextRevision, timestamp, batchId)
      this.insertEvent(batchId, null, 'cancelled', nextRevision, actorOf(actor), { reason }, timestamp)
    })
    return this.getBatch(batchId)
  }

  clarify(input, actor = { kind: 'bot', via: 'tool' }) {
    const batchId = id(input?.batchId, 'batchId')
    const question = text(input?.question, 'question', { required: true, max: 4000 })
    const itemId = input?.itemId === undefined ? null : id(input.itemId, 'itemId')
    const timestamp = now()
    let eventId
    this.transaction(() => {
      const batch = this.requireBatch(batchId)
      if (itemId !== null) {
        const item = this.db.prepare('SELECT id FROM items WHERE id = ? AND batch_id = ?').get(itemId, batchId)
        if (!item) throw new ApprovalError('not_found', `item ${itemId} was not found in this batch`)
      }
      eventId = this.insertEvent(batchId, itemId, 'clarification', batch.revision, actorOf(actor), { question }, timestamp)
      this.db.prepare('UPDATE batches SET updated_at = ? WHERE id = ?').run(timestamp, batchId)
    })
    return { ok: true, eventId, batchId }
  }

  decide(input, actor = { kind: 'user', via: 'web' }) {
    const batchId = id(input?.batchId, 'batchId')
    const itemId = id(input?.itemId, 'itemId')
    const expectedRevision = revision(input?.expectedRevision)
    const expectedPayloadHash = text(input?.expectedPayloadHash, 'expectedPayloadHash', { required: true, max: 64 })
    const decision = input?.decision
    if (!DECISIONS.has(decision)) fail('decision must be approved, rejected, or changes_requested')
    const comment = text(input?.comment, 'comment', { max: 2000 })
    if (decision === 'changes_requested' && comment.length === 0) {
      throw new ApprovalError('comment_required', 'a non-empty comment is required when requesting changes')
    }
    const timestamp = now()
    const normalizedActor = actorOf(actor)
    let nextRevision
    let itemHash
    this.transaction(() => {
      const batch = this.requireBatch(batchId)
      this.assertRevision(batch, expectedRevision)
      this.assertOpen(batch)
      const item = this.db.prepare('SELECT * FROM items WHERE id = ? AND batch_id = ?').get(itemId, batchId)
      if (!item) throw new ApprovalError('not_found', `item ${itemId} was not found in this batch`)
      if (item.status !== 'pending') throw new ApprovalError('already_decided', `item ${itemId} is already ${item.status}`)
      if (item.payload_hash !== expectedPayloadHash) throw new ApprovalError('stale_payload', 'the item payload changed; reload and review it again')
      itemHash = item.payload_hash
      this.db.prepare(`UPDATE items SET
        status = ?, decision = ?, comment = ?, decided_at = ?, decided_by = ? WHERE id = ?`).run(
        decision, decision, comment || null, timestamp, normalizedActor.kind, itemId,
      )
      nextRevision = batch.revision + 1
      const nextStatus = this.deriveStatus(batchId)
      this.db.prepare('UPDATE batches SET revision = ?, status = ?, updated_at = ? WHERE id = ?').run(nextRevision, nextStatus, timestamp, batchId)
      this.insertEvent(batchId, itemId, 'decision', nextRevision, normalizedActor, {
        decision, comment: comment || null, expectedRevision, expectedPayloadHash, resultingStatus: nextStatus,
      }, timestamp)
    })
    return {
      ok: true,
      code: 'recorded',
      receipt: {
        batchId, itemId, decision, comment: comment || null,
        revision: nextRevision, expectedRevision, payloadHash: itemHash,
        actor: normalizedActor, decidedAt: timestamp,
      },
      batch: this.getBatch(batchId),
    }
  }

  getBatch(batchId) {
    const row = this.db.prepare('SELECT * FROM batches WHERE id = ?').get(batchId)
    if (!row) throw new ApprovalError('not_found', `batch ${batchId} was not found`)
    return this.serializeBatch(row)
  }

  listBatches(limit = 50) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) fail('limit must be an integer from 1 to 100')
    return this.db.prepare('SELECT * FROM batches ORDER BY updated_at DESC, id DESC LIMIT ?').all(limit).map(row => this.serializeBatch(row))
  }

  requireBatch(batchId) {
    const batch = this.db.prepare('SELECT * FROM batches WHERE id = ?').get(batchId)
    if (!batch) throw new ApprovalError('not_found', `batch ${batchId} was not found`)
    return batch
  }

  assertRevision(batch, expectedRevision) {
    if (batch.revision !== expectedRevision) {
      throw new ApprovalError('stale', `expected revision ${expectedRevision}, but current revision is ${batch.revision}`, { currentRevision: batch.revision })
    }
  }

  assertOpen(batch) {
    if (TERMINAL.has(batch.status)) throw new ApprovalError('batch_closed', `batch is already ${batch.status}`)
  }

  deriveStatus(batchId) {
    const rows = this.db.prepare('SELECT status FROM items WHERE batch_id = ?').all(batchId)
    if (rows.some(row => row.status === 'changes_requested')) return 'changes_requested'
    if (rows.every(row => row.status === 'approved')) return 'approved'
    if (rows.every(row => row.status === 'approved' || row.status === 'rejected')) return 'rejected'
    return 'pending'
  }

  insertEvent(batchId, itemId, type, eventRevision, actor, data, timestamp) {
    const result = this.db.prepare(`INSERT INTO events (
      batch_id, item_id, type, revision, actor_json, data_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(batchId, itemId, type, eventRevision, JSON.stringify(actor), JSON.stringify(data), timestamp)
    return Number(result.lastInsertRowid)
  }

  serializeBatch(row) {
    const items = this.db.prepare('SELECT * FROM items WHERE batch_id = ? ORDER BY position').all(row.id).map(item => ({
      itemId: item.id,
      position: item.position,
      title: item.title,
      summary: item.summary,
      risk: item.risk,
      payloadHash: item.payload_hash,
      payload: parseJson(item.payload_json),
      status: item.status,
      decision: item.decision,
      comment: item.comment,
      decidedAt: item.decided_at,
      decidedBy: item.decided_by,
    }))
    const events = this.db.prepare('SELECT * FROM events WHERE batch_id = ? ORDER BY id DESC LIMIT 50').all(row.id).reverse().map(event => ({
      eventId: Number(event.id),
      itemId: event.item_id,
      type: event.type,
      revision: event.revision,
      actor: parseJson(event.actor_json),
      data: parseJson(event.data_json),
      createdAt: event.created_at,
    }))
    return {
      batchId: row.id,
      schemaVersion: row.schema_version,
      title: row.title,
      summary: row.description,
      revision: row.revision,
      mode: row.mode,
      status: row.status,
      origin: {
        botId: row.origin_bot_id,
        roomId: row.origin_room_id,
        workId: row.origin_work_id,
        sessionId: row.origin_session_id,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      items,
      events,
    }
  }
}

export function createStore(dbPath) {
  return new ApprovalStore(dbPath)
}
