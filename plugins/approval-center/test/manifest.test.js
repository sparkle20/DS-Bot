import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)

test('declares a DSH web bundle with a host patch and a client entry', () => {
  const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
  assert.equal(pkg.name, '@local/dsbot-approval-center')
  assert.equal(pkg.private, true)
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar-right'))
  assert.ok(pkg.peerDependencies['@deepseek-ai/dsh-tools'])
  assert.ok(pkg.peerDependencies['@deepseek-ai/cordis'])
  assert.ok(pkg.files.includes('client.js'))
  assert.ok(pkg.files.includes('src/'))
})

test('the client bundle has no agent-side decision tool', () => {
  const client = readFileSync(new URL('client.js', root), 'utf8')
  assert.match(client, /window\.__ModuleLoader__\.load/)
  assert.match(client, /sidebarRightTabs/)
  assert.match(client, /sidebar\.right\.pane\.tab/)
  assert.doesNotMatch(client, /approval_decide/)
  assert.doesNotMatch(client, /console\.log/)
})

test('the patch inserts this package once', () => {
  const patch = readFileSync(new URL('cordis.patch.yml', root), 'utf8')
  assert.match(patch, /^-\s+insert:/m)
  assert.match(patch, /name:\s+'@local\/dsbot-approval-center'/)
  assert.equal((patch.match(/@local\/dsbot-approval-center/g) || []).length, 1)
})
