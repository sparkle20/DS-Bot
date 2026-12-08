import test from 'node:test'
import assert from 'node:assert/strict'
import { dirname } from 'node:path'
import { createPlugin } from '../src/plugin.js'
import { temporaryDatabase } from './helpers.js'

function fakeContext() {
  const tools = []
  const routes = []
  const cleanups = []
  let rejection
  const ctx = {
    effect(callback) {
      const cleanup = callback()
      cleanups.push(cleanup)
      return cleanup
    },
    tools: {
      register(tool) {
        tools.push(tool)
        return () => {}
      },
    },
    webServer: {
      register(route) {
        routes.push(route)
        return () => {}
      },
    },
    connection: {
      requestRejection() {
        return rejection
      },
    },
  }
  return {
    ctx, tools, routes, cleanups,
    rejectWith(value) { rejection = value },
  }
}

test('registers exactly the five Bot tools and one authenticated route', async t => {
  const dbPath = temporaryDatabase(t)
  const fake = fakeContext()
  const plugin = createPlugin({ defineTool: options => options, dataDir: dirname(dbPath) })
  plugin.apply(fake.ctx, {})

  assert.deepEqual(fake.tools.map(tool => tool.name).sort(), [
    'approval_cancel', 'approval_clarify', 'approval_revise', 'approval_show', 'approval_submit',
  ])
  assert.equal(fake.tools.some(tool => tool.name === 'approval_decide'), false)
  assert.equal(fake.routes.length, 1)
  assert.equal(fake.routes[0].kind, 'prefix')
  assert.equal(fake.routes[0].path, '/approval-center/api')

  const submit = fake.tools.find(tool => tool.name === 'approval_submit')
  const submission = {
    title: 'One MR batch',
    botId: 'bot-1',
    roomId: 'room-1',
    workId: 'W1',
    items: [{ title: 'Merge !170', summary: 'Merge the reviewed head.', risk: 'low', payload: { mrn: '!170', headSha: 'a'.repeat(40) } }],
  }
  const submitted = JSON.parse(await submit.execute(submission, { agent: { id: 'session-plugin-test' } }))
  assert.equal(submitted.ok, true)
  assert.equal(submitted.items.length, 1)
  const retried = JSON.parse(await submit.execute(submission, { agent: { id: 'session-plugin-test' } }))
  assert.equal(retried.batchId, submitted.batchId)

  const show = fake.tools.find(tool => tool.name === 'approval_show')
  const shown = JSON.parse(await show.execute({ batchId: submitted.batchId }, {}))
  assert.equal(shown.batch.origin.sessionId, 'session-plugin-test')

  fake.rejectWith(401)
  const rejected = { statusCode: 200, end() { this.ended = true } }
  await fake.routes[0].handler({ url: '/approval-center/api/health', method: 'GET', headers: {} }, rejected)
  assert.equal(rejected.statusCode, 401)
  assert.equal(rejected.ended, true)

  fake.rejectWith(undefined)
  const accepted = {
    statusCode: 200, headers: {}, body: '',
    setHeader(key, value) { this.headers[key] = value },
    end(body) { this.body = body },
  }
  await fake.routes[0].handler({ url: '/approval-center/api/health', method: 'GET', headers: {} }, accepted)
  assert.equal(accepted.statusCode, 200)
  assert.deepEqual(JSON.parse(accepted.body), { ok: true, schemaVersion: 2 })

  for (const cleanup of fake.cleanups.reverse()) {
    if (typeof cleanup === 'function') cleanup()
  }
})
