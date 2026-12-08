const output = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: String(value) }],
}

function result(value) {
  return JSON.stringify(value, null, 2)
}

const itemProperties = {
  title: { type: 'string', required: true, description: 'Short action title shown to the user' },
  summary: { type: 'string', required: true, description: 'What will happen, including important side effects' },
  risk: { type: 'string', enum: ['low', 'medium', 'high'], description: 'Risk level; defaults to medium' },
  payload: { type: 'json', description: 'Machine-readable action data covered by payloadHash; do not include secrets' },
}

const batchId = { type: 'string', required: true, description: 'Batch id returned by approval_submit' }
const expectedRevision = { type: 'integer', required: true, description: 'Current batch revision; an older value is rejected as stale' }

export function createTools(store, defineTool) {
  return [
    defineTool({
      name: 'approval_submit',
      description: 'Submit 1–20 items for the user to decide one by one in Approval Center. MR payloads with mrn/headSha are idempotent for the same origin and item identities; retries return the existing batch. This only records a request; it never approves or executes anything.',
      parameters: {
        title: { type: 'string', required: true, description: 'Batch title' },
        summary: { type: 'string', description: 'Batch context and purpose' },
        items: {
          type: 'array', required: true, description: 'Items to review; each item gets its own decision',
          items: { type: 'object', additionalProperties: false, properties: itemProperties },
        },
        botId: { type: 'string', description: 'Optional originating Bot id for traceability' },
        roomId: { type: 'string', description: 'Optional originating group id for traceability' },
        workId: { type: 'string', description: 'Optional originating work id for traceability' },
      },
      output,
      async execute(args, exec) {
        const batch = store.submit(args, {
          botId: args.botId,
          roomId: args.roomId,
          workId: args.workId,
          sessionId: exec.agent?.id,
        })
        return result({
          ok: true,
          batchId: batch.batchId,
          revision: batch.revision,
          status: batch.status,
          items: batch.items.map(item => ({ itemId: item.itemId, payloadHash: item.payloadHash })),
          userAction: 'Open Approval Center from the right sidebar guide to decide each item.',
        })
      },
    }),

    defineTool({
      name: 'approval_revise',
      description: 'Revise pending or changes-requested items after user feedback. Supply the full replacement title, summary, risk, and payload for each item. Approved or rejected items cannot be revised.',
      parameters: {
        batchId,
        expectedRevision,
        items: {
          type: 'array', required: true, description: 'Full replacement content for pending or changes-requested items',
          items: {
            type: 'object', additionalProperties: false,
            properties: {
              itemId: { type: 'string', required: true, description: 'Existing item id' },
              ...itemProperties,
            },
          },
        },
      },
      output,
      async execute(args) {
        return result({ ok: true, batch: store.revise(args) })
      },
    }),

    defineTool({
      name: 'approval_clarify',
      description: 'Attach a clarifying question to a batch without changing item decisions. This is not an approval action and does not wake the user automatically.',
      parameters: {
        batchId,
        itemId: { type: 'string', description: 'Optional item the question concerns' },
        question: { type: 'string', required: true, description: 'Question for the user' },
      },
      output,
      async execute(args) {
        return result(store.clarify(args))
      },
    }),

    defineTool({
      name: 'approval_cancel',
      description: 'Cancel a pending or changes-requested batch. This does not erase decisions or execute approved items.',
      parameters: {
        batchId,
        expectedRevision,
        reason: { type: 'string', required: true, description: 'Why the batch is no longer needed' },
      },
      output,
      async execute(args) {
        return result({ ok: true, batch: store.cancel(args) })
      },
    }),

    defineTool({
      name: 'approval_show',
      description: 'Read one batch or recent batches, including item decisions, revisions, payload hashes, and the audit trail.',
      parameters: {
        batchId: { type: 'string', description: 'Optional batch id; omit to list recent batches' },
        limit: { type: 'integer', description: 'List size from 1 to 100 when batchId is omitted; defaults to 50' },
      },
      output,
      async execute(args) {
        if (args.batchId !== undefined) return result({ ok: true, batch: store.getBatch(args.batchId) })
        return result({ ok: true, batches: store.listBatches(args.limit ?? 50) })
      },
    }),
  ]
}
