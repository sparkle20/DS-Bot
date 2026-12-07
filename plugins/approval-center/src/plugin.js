import { homedir } from 'node:os'
import { join } from 'node:path'
import { createApprovalHttpHandler, API_PREFIX } from './http.js'
import { createStore } from './store.js'
import { createTools } from './tools.js'

function defaultDataDir() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'plugin-data', 'approval-center')
}

export function createPlugin({ defineTool, dataDir } = {}) {
  if (typeof defineTool !== 'function') throw new Error('defineTool is required')
  return {
    inject: ['tools', 'webServer', 'connection'],
    apply(ctx, config = {}) {
      const directory = config.dataDir || dataDir || defaultDataDir()
      const store = createStore(join(directory, 'approvals.db'))
      const handler = createApprovalHttpHandler(store)

      ctx.effect(() => () => store.close(), 'approval-center: close database')
      for (const tool of createTools(store, defineTool)) {
        ctx.effect(() => ctx.tools.register(tool), `approval-center: ${tool.name}`)
      }
      ctx.effect(() => ctx.webServer.register({
        kind: 'prefix',
        path: API_PREFIX,
        handler: async (req, res) => {
          let rejection
          try {
            rejection = ctx.connection.requestRejection(req)
          } catch (error) {
            console.error('approval-center: authentication check failed', error)
            rejection = 403
          }
          if (rejection !== undefined) {
            res.statusCode = rejection
            res.end()
            return
          }
          return handler(req, res)
        },
      }), `approval-center: ${API_PREFIX}`)
    },
  }
}
