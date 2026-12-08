window.__ModuleLoader__.load({
  id: '@local/dsbot-approval-center',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useState } = React

    const TAB_ID = '@local/dsbot-approval-center'
    const TAB_KIND = 'dsbot-approval-center'
    const API = '/approval-center/api'
    const STYLE_ID = 'dsbot-approval-center-style'

    const CSS = `
      .dac-root {
        box-sizing: border-box;
        height: 100%;
        overflow: auto;
        padding: 12px;
        color: var(--dsw-alias-label-primary);
        font: 13px/1.45 ui-sans-serif, system-ui, -apple-system, sans-serif;
      }
      .dac-header { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
      .dac-header h2 { font-size: 15px; margin: 0; flex: 1; }
      .dac-count { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .dac-button {
        font: inherit; color: inherit; cursor: pointer; border-radius: 6px; padding: 5px 9px;
        border: 1px solid var(--dsw-alias-border-l3); background: var(--dsw-alias-bg-layer-1);
      }
      .dac-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
      .dac-button:disabled { opacity: .5; cursor: default; }
      .dac-button-primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-on-color); border-color: transparent; }
      .dac-button-primary:hover { background: var(--dsw-alias-button-primary-hover); }
      .dac-card { border: 1px solid var(--dsw-alias-border-l3); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); margin-bottom: 10px; overflow: hidden; }
      .dac-batch-head { display: flex; gap: 10px; width: 100%; padding: 10px; border: 0; background: transparent; color: inherit; text-align: left; cursor: pointer; font: inherit; }
      .dac-batch-head:hover { background: var(--dsw-alias-interactive-bg-hover); }
      .dac-batch-main { flex: 1; min-width: 0; }
      .dac-title { font-weight: 600; overflow-wrap: anywhere; }
      .dac-meta { color: var(--dsw-alias-label-secondary); font-size: 12px; overflow-wrap: anywhere; }
      .dac-batch-body { padding: 0 10px 10px; }
      .dac-summary { color: var(--dsw-alias-label-secondary); margin: 0 0 8px; white-space: pre-wrap; }
      .dac-item { border-top: 1px solid var(--dsw-alias-border-l3); padding: 10px 0; }
      .dac-item-head { display: flex; align-items: flex-start; gap: 8px; }
      .dac-item-title { font-weight: 600; flex: 1; overflow-wrap: anywhere; }
      .dac-item-summary { margin: 4px 0 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
      .dac-merge { margin: 0 0 10px; padding: 8px; border: 1px solid var(--dsw-alias-border-l3); border-radius: 6px; background: var(--dsw-alias-bg-layer-2); }
      .dac-merge-title { margin-bottom: 6px; font-weight: 600; }
      .dac-merge-facts { margin: 0; }
      .dac-fact { display: grid; grid-template-columns: 68px minmax(0, 1fr); gap: 2px 8px; margin-top: 4px; }
      .dac-fact dt { color: var(--dsw-alias-label-secondary); }
      .dac-fact dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
      .dac-fact a { color: var(--dsw-alias-state-business-primary); }
      .dac-sha { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; overflow-wrap: anywhere; user-select: all; }
      .dac-evidence + .dac-evidence { margin-top: 3px; }
      .dac-badge { display: inline-block; border-radius: 999px; padding: 1px 7px; font-size: 11px; white-space: nowrap; border: 1px solid var(--dsw-alias-border-l3); color: var(--dsw-alias-label-secondary); }
      .dac-badge-approved { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
      .dac-badge-rejected { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
      .dac-badge-changes_requested { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
      .dac-badge-pending { color: var(--dsw-alias-state-business-primary); border-color: var(--dsw-alias-state-business-primary); }
      .dac-comment { box-sizing: border-box; width: 100%; min-height: 34px; resize: vertical; margin: 4px 0 8px; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l3); background: var(--dsw-alias-bg-base); color: inherit; font: inherit; }
      .dac-actions { display: flex; flex-wrap: wrap; gap: 6px; }
      .dac-decision { margin-top: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: pre-wrap; }
      .dac-payload { margin-top: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .dac-payload summary { cursor: pointer; overflow-wrap: anywhere; }
      .dac-payload pre { margin: 6px 0 0; padding: 8px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); overflow: auto; max-height: 220px; white-space: pre-wrap; overflow-wrap: anywhere; }
      .dac-notice { border-radius: 6px; padding: 7px 9px; margin-bottom: 8px; background: var(--dsw-alias-bg-layer-2); }
      .dac-error { color: var(--dsw-alias-state-error-primary); }
      .dac-empty { color: var(--dsw-alias-label-secondary); padding: 18px 4px; }
      .dac-clarify { border-left: 2px solid var(--dsw-alias-state-warn-primary); padding-left: 8px; margin: 6px 0; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; }
    `

    function ensureStyle() {
      if (document.getElementById(STYLE_ID)) return () => {}
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      document.head.append(style)
      return () => style.remove()
    }

    function label(value) {
      return String(value || '').replaceAll('_', ' ')
    }

    function Badge({ status }) {
      return h('span', { className: `dac-badge dac-badge-${status}` }, label(status))
    }

    function displayValue(value) {
      if (value === null || value === undefined) return ''
      if (typeof value === 'object') return JSON.stringify(value)
      return String(value)
    }

    function httpUrl(value) {
      if (typeof value !== 'string') return ''
      try {
        const parsed = new URL(value)
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : ''
      } catch {
        return ''
      }
    }

    function Fact({ name, value, href = '', code = false }) {
      const content = href
        ? h('a', { href, target: '_blank', rel: 'noreferrer noopener' }, value)
        : code ? h('code', { className: 'dac-sha' }, value) : value
      return h('div', { className: 'dac-fact' },
        h('dt', null, name),
        h('dd', null, content),
      )
    }

    function MergeAuthorization({ payload }) {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
      const mrnValue = displayValue(payload.mrn).replace(/^!/, '')
      const mrn = mrnValue ? `!${mrnValue}` : ''
      const headSha = displayValue(payload.headSha)
      const ciRunId = displayValue(payload.ciRunId)
      const ci = [displayValue(payload.ciVerdict), ciRunId ? `run ${ciRunId}` : ''].filter(Boolean).join(' · ')
      const tester = displayValue(payload.testerVerdict)
      const evidenceRefs = (Array.isArray(payload.evidenceRef) ? payload.evidenceRef : [payload.evidenceRef])
        .map(displayValue).filter(Boolean)
      if (![mrn, headSha, ci, tester, ...evidenceRefs].some(Boolean)) return null

      return h('section', { className: 'dac-merge', 'aria-label': 'Merge authorization' },
        h('div', { className: 'dac-merge-title' }, 'Merge authorization'),
        h('dl', { className: 'dac-merge-facts' },
          mrn ? h(Fact, { name: 'MR', value: mrn, href: httpUrl(payload.mrUrl) }) : null,
          headSha ? h(Fact, { name: 'Head SHA', value: headSha, code: true }) : null,
          ci ? h(Fact, { name: 'CI', value: ci, href: httpUrl(payload.ciUrl) }) : null,
          tester ? h(Fact, { name: 'Tester', value: tester, href: httpUrl(payload.testerUrl) }) : null,
          evidenceRefs.length > 0 ? h('div', { className: 'dac-fact' },
            h('dt', null, 'Evidence'),
            h('dd', null, evidenceRefs.map((reference, index) => {
              const href = httpUrl(reference)
              return h('div', { className: 'dac-evidence', key: `${index}-${reference}` },
                href
                  ? h('a', { href, target: '_blank', rel: 'noreferrer noopener' }, reference)
                  : h('span', null, reference),
              )
            })),
          ) : null,
        ),
      )
    }

    async function request(path, options) {
      const response = await fetch(path, {
        cache: 'no-store',
        credentials: 'same-origin',
        ...options,
      })
      let body
      try {
        body = await response.json()
      } catch {
        body = { ok: false, code: 'bad_response', message: `server returned ${response.status}` }
      }
      return { response, body }
    }

    function Panel() {
      const [batches, setBatches] = useState([])
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [comments, setComments] = useState({})
      const [busy, setBusy] = useState({})
      const [open, setOpen] = useState({})

      const refresh = useCallback(async (silent = false) => {
        if (!silent) setLoading(true)
        try {
          const { response, body } = await request(`${API}/snapshot?limit=50`)
          if (!response.ok || !body.ok) throw new Error(body.message || `server returned ${response.status}`)
          setBatches(body.batches)
          setError('')
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          if (!silent) setLoading(false)
        }
      }, [])

      useEffect(() => {
        void refresh()
        const timer = setInterval(() => {
          if (document.visibilityState !== 'hidden') void refresh(true)
        }, 5000)
        return () => clearInterval(timer)
      }, [refresh])

      const decide = useCallback(async (batch, item, decision) => {
        const comment = comments[item.itemId] || ''
        if (decision === 'changes_requested' && comment.trim().length === 0) {
          setNotice('')
          setError('A non-empty comment is required when requesting changes.')
          return
        }
        setBusy(current => ({ ...current, [item.itemId]: decision }))
        setError('')
        setNotice('')
        try {
          const { response, body } = await request(`${API}/decide`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              batchId: batch.batchId,
              itemId: item.itemId,
              decision,
              comment,
              expectedRevision: batch.revision,
              expectedPayloadHash: item.payloadHash,
            }),
          })
          if (!response.ok || !body.ok) {
            if (body.code === 'stale' || body.code === 'stale_payload') {
              setNotice('This batch changed. The list was refreshed; review the current items before deciding again.')
              await refresh(true)
              return
            }
            if (body.code === 'already_decided' || body.code === 'batch_closed') {
              setNotice(body.message)
              await refresh(true)
              return
            }
            throw new Error(body.message || `server returned ${response.status}`)
          }
          setBatches(current => [body.batch, ...current.filter(batch => batch.batchId !== body.batch.batchId)]
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))
          setComments(current => ({ ...current, [item.itemId]: '' }))
          setNotice(`Recorded ${label(decision)} for “${item.title}”.`)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(current => {
            const next = { ...current }
            delete next[item.itemId]
            return next
          })
        }
      }, [comments, refresh])

      const pendingCount = batches.reduce((count, batch) => count + batch.items.filter(item => item.status === 'pending').length, 0)

      const renderItem = (batch, item) => {
        const working = busy[item.itemId]
        const clarification = batch.events.filter(event => event.type === 'clarification' && event.itemId === item.itemId)
        return h('div', { className: 'dac-item', key: item.itemId },
          h('div', { className: 'dac-item-head' },
            h('div', { className: 'dac-item-title' }, item.title),
            h(Badge, { status: item.risk }),
            h(Badge, { status: item.status }),
          ),
          h('div', { className: 'dac-item-summary' }, item.summary),
          h(MergeAuthorization, { payload: item.payload }),
          item.status === 'pending'
            ? h(React.Fragment, null,
                h('textarea', {
                  className: 'dac-comment',
                  'aria-label': `Comment for ${item.title}`,
                  placeholder: 'Comment (required to request changes)',
                  value: comments[item.itemId] || '',
                  onChange: event => setComments(current => ({ ...current, [item.itemId]: event.target.value })),
                }),
                h('div', { className: 'dac-actions' },
                  h('button', {
                    className: 'dac-button dac-button-primary',
                    disabled: Boolean(working),
                    onClick: () => void decide(batch, item, 'approved'),
                  }, working === 'approved' ? 'Approving…' : 'Approve'),
                  h('button', {
                    className: 'dac-button',
                    disabled: Boolean(working),
                    onClick: () => void decide(batch, item, 'rejected'),
                  }, working === 'rejected' ? 'Rejecting…' : 'Reject'),
                  h('button', {
                    className: 'dac-button',
                    disabled: Boolean(working),
                    onClick: () => void decide(batch, item, 'changes_requested'),
                  }, working === 'changes_requested' ? 'Sending…' : 'Request changes'),
                ),
              )
            : h('div', { className: 'dac-decision' },
                `${label(item.status)} by ${item.decidedBy || 'user'} at ${item.decidedAt || 'unknown time'}`,
                item.comment ? `\n${item.comment}` : '',
              ),
          clarification.map(event => h('div', { className: 'dac-clarify', key: event.eventId }, `Question: ${event.data.question}`)),
          h('details', { className: 'dac-payload' },
            h('summary', null, 'Payload and hash'),
            h('div', null, `payloadHash ${item.payloadHash}`),
            h('pre', null, item.payload === null ? '(no payload)' : JSON.stringify(item.payload, null, 2)),
          ),
        )
      }

      const renderBatch = batch => {
        const isOpen = open[batch.batchId] ?? batch.items.some(item => item.status === 'pending' || item.status === 'changes_requested')
        const origin = [batch.origin.botId, batch.origin.roomId, batch.origin.workId].filter(Boolean).join(' · ')
        return h('section', { className: 'dac-card', key: batch.batchId },
          h('button', {
            className: 'dac-batch-head',
            'aria-expanded': isOpen,
            onClick: () => setOpen(current => ({ ...current, [batch.batchId]: !isOpen })),
          },
            h('div', { className: 'dac-batch-main' },
              h('div', { className: 'dac-title' }, batch.title),
              h('div', { className: 'dac-meta' },
                `revision ${batch.revision} · ${batch.items.length} item${batch.items.length === 1 ? '' : 's'}${origin ? ` · ${origin}` : ''}`,
              ),
            ),
            h(Badge, { status: batch.status }),
          ),
          isOpen && h('div', { className: 'dac-batch-body' },
            batch.summary ? h('p', { className: 'dac-summary' }, batch.summary) : null,
            batch.items.map(item => renderItem(batch, item)),
            batch.events.filter(event => event.type === 'clarification' && !event.itemId)
              .map(event => h('div', { className: 'dac-clarify', key: event.eventId }, `Question: ${event.data.question}`)),
          ),
        )
      }

      return h('div', { className: 'dac-root' },
        h('div', { className: 'dac-header' },
          h('h2', null, 'Approvals'),
          h('span', { className: 'dac-count' }, `${pendingCount} pending`),
          h('button', { className: 'dac-button', disabled: loading, onClick: () => void refresh() }, loading ? 'Loading…' : 'Refresh'),
        ),
        error ? h('div', { className: 'dac-notice dac-error', role: 'alert' }, error) : null,
        notice ? h('div', { className: 'dac-notice', role: 'status' }, notice) : null,
        batches.length === 0 && !loading
          ? h('div', { className: 'dac-empty' }, 'No approval batches yet. A Bot can submit one with approval_submit.')
          : batches.map(renderBatch),
      )
    }

    return {
      inject: ['slots', 'sidebarRightTabs'],
      apply(ctx) {
        ctx.effect(() => {
          const removeStyle = ensureStyle()
          const disposeType = ctx.sidebarRightTabs.register({
            id: TAB_ID,
            kind: TAB_KIND,
            title: () => 'Approvals',
            guide: [{
              id: 'approval-center',
              order: 40,
              title: () => 'Approvals',
              description: () => 'Review Bot-submitted actions item by item.',
            }],
          })
          const disposeBody = ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
            name: 'sidebar.right.pane.tab',
            key: TAB_ID,
          }, Panel))
          return () => {
            disposeBody()
            disposeType()
            removeStyle()
          }
        }, 'approval-center: sidebar page')
      },
    }
  },
})
