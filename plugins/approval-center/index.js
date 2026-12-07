import { defineTool } from '@deepseek-ai/dsh-tools'
import { createPlugin } from './src/plugin.js'

const plugin = createPlugin({ defineTool })

export const inject = plugin.inject

export function apply(ctx, config) {
  return plugin.apply(ctx, config)
}
