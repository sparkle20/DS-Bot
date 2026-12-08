import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const clientPath = process.env.APPROVAL_CENTER_CLIENT_PATH
  ? resolve(process.env.APPROVAL_CENTER_CLIENT_PATH)
  : fileURLToPath(new URL('../client.js', import.meta.url))
const clientSource = readFileSync(clientPath, 'utf8')
const fullHeadSha = '0123456789abcdef0123456789abcdef01234567'

function fixtureBatch(status = 'pending', payload = {}) {
  return {
    batchId: `batch-${status}`,
    revision: 3,
    title: 'BitEngine merge authorization',
    summary: 'Review the exact code and evidence before deciding.',
    status,
    updatedAt: '2026-12-08T01:00:00.000Z',
    origin: { botId: 'Chief' },
    events: [],
    items: [{
      itemId: `item-${status}`,
      title: '!172 @ 0123456 | Merge the reviewed frontend change',
      summary: `${status} item summary`,
      risk: 'high',
      status,
      payloadHash: 'f'.repeat(64),
      payload,
      decidedBy: status === 'pending' ? null : 'user',
      decidedAt: status === 'pending' ? null : '2026-12-08T01:01:00.000Z',
    }],
  }
}

function renderPanel(batches) {
  let definition
  const context = {
    URL,
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    document: { getElementById() { return {} } },
  }
  vm.runInNewContext(clientSource, context)
  assert.ok(definition, 'the client registers its module')

  let stateIndex = 0
  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props: { ...(props || {}), children } }
    },
    useState(initial) {
      const index = stateIndex++
      if (index === 0) return [batches, () => {}]
      if (index === 1) return [false, () => {}]
      return [initial, () => {}]
    },
    useCallback(callback) { return callback },
    useEffect() {},
  }
  const plugin = definition.factory(name => {
    assert.equal(name, 'react')
    return React
  })
  let Panel
  const ctx = {
    effect(callback) { callback() },
    sidebarRightTabs: { register() { return () => {} } },
    slots: {
      inject(_name, callback) { callback(); return () => {} },
      register(_definition, component) { Panel = component; return () => {} },
    },
  }
  plugin.apply(ctx)
  assert.equal(typeof Panel, 'function')
  return Panel()
}

function inspect(tree) {
  const texts = []
  const elements = []
  function walk(node) {
    if (node === null || node === undefined || typeof node === 'boolean') return
    if (Array.isArray(node)) {
      node.forEach(walk)
      return
    }
    if (typeof node === 'string' || typeof node === 'number') {
      texts.push(String(node))
      return
    }
    if (typeof node.type === 'function') {
      walk(node.type(node.props))
      return
    }
    elements.push(node)
    walk(node.props.children)
  }
  walk(tree)
  return { texts, elements, text: texts.join(' ') }
}

test('shows MR identity, full head SHA, verdicts, and evidence before decision controls', () => {
  const evidence = 'https://example.test/bitengine/runs/861234'
  const view = inspect(renderPanel([fixtureBatch('pending', {
    action: 'merge',
    mrn: 172,
    headSha: fullHeadSha,
    ciRunId: 861234,
    ciVerdict: 'PASS',
    testerVerdict: 'PASS · seq 42',
    evidenceRef: evidence,
  })]))

  assert.ok(view.texts.includes('!172'))
  assert.ok(view.texts.includes(fullHeadSha))
  assert.ok(view.texts.includes(`payloadHash ${'f'.repeat(64)}`))
  assert.ok(view.texts.includes('PASS · run 861234'))
  assert.ok(view.texts.includes('PASS · seq 42'))
  const link = view.elements.find(element => element.type === 'a' && element.props.href === evidence)
  assert.ok(link, 'the evidence reference is a direct link')
  assert.equal(link.props.target, '_blank')
  assert.equal(link.props.rel, 'noreferrer noopener')
  const approveAt = view.text.indexOf('Approve')
  assert.ok(approveAt >= 0)
  for (const fact of ['!172', fullHeadSha, 'PASS · run 861234', 'PASS · seq 42', evidence]) {
    assert.ok(view.text.indexOf(fact) < approveAt, `${fact} must precede the decision controls`)
  }
})

test('renders only HTTP(S) evidence as links and retains other references as text', () => {
  const view = inspect(renderPanel([fixtureBatch('pending', {
    mrn: 172,
    headSha: fullHeadSha,
    evidenceRef: ['javascript:alert(1)', 'group seq 42', 'http://127.0.0.1:3080/evidence'],
  })]))

  const links = view.elements.filter(element => element.type === 'a')
  assert.equal(links.length, 1)
  assert.equal(links[0].props.href, 'http://127.0.0.1:3080/evidence')
  assert.ok(view.texts.includes('javascript:alert(1)'))
  assert.ok(view.texts.includes('group seq 42'))
})

test('opens actionable batches by default and keeps settled batches collapsed', () => {
  const view = inspect(renderPanel([fixtureBatch('pending'), fixtureBatch('approved')]))
  assert.ok(view.texts.includes('pending item summary'))
  assert.ok(!view.texts.includes('approved item summary'))
  const headers = view.elements.filter(element => element.props.className === 'dac-batch-head')
  assert.deepEqual(headers.map(element => element.props['aria-expanded']), [true, false])
})

test('does not add an empty MR section to generic approvals', () => {
  const view = inspect(renderPanel([fixtureBatch('pending', { action: 'deploy', environment: 'staging' })]))
  assert.ok(!view.texts.includes('Merge authorization'))
})
