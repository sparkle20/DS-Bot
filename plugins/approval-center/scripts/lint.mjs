import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = fileURLToPath(new URL('../', import.meta.url))
const failures = []

function filesIn(directory) {
  const found = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) found.push(...filesIn(path))
    else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) found.push(path)
  }
  return found
}

const files = [
  join(root, 'index.js'),
  join(root, 'client.js'),
  ...filesIn(join(root, 'src')),
  ...filesIn(join(root, 'test')),
  ...filesIn(join(root, 'scripts')),
]

for (const file of files) {
  const checked = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  if (checked.status !== 0) failures.push(`${relative(root, file)}: ${checked.stderr.trim()}`)
}

for (const file of [join(root, 'package.json'), join(root, 'locale/en.json'), join(root, 'locale/zh.json')]) {
  try {
    JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    failures.push(`${relative(root, file)}: invalid JSON: ${error.message}`)
  }
}

for (const file of [join(root, 'index.js'), join(root, 'client.js'), ...filesIn(join(root, 'src'))]) {
  const text = readFileSync(file, 'utf8')
  if (text.includes('approval_decide')) failures.push(`${relative(root, file)}: must not define an agent decision tool`)
  if (text.includes('console.log')) failures.push(`${relative(root, file)}: runtime logs must use stderr`)
}

const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
if (!patch.includes("name: '@local/dsbot-approval-center'")) failures.push('cordis.patch.yml: package name is missing')

if (failures.length > 0) {
  process.stderr.write(`${failures.join('\n')}\n`)
  process.exitCode = 1
} else {
  process.stdout.write(`lint: checked ${files.length} JavaScript files, 3 JSON files, and the bundle patch\n`)
}
