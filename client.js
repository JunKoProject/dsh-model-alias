/**
 * Client half of dsh-model-alias.
 *
 * A hand-written ModuleLoader bundle (no build step): registers a panel at the
 * bottom of Settings → Models through `settings.models.footer`. The panel reads
 * its own settings namespace and the live model catalog through the existing
 * `remote.settings` / `remote.models` namespaces; no custom HTTP route exists.
 */
window.__ModuleLoader__.load({
  id: 'dsh-model-alias',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    const NS = 'dsh-model-alias'
    const OFFICIAL = ['deepseek-official', 'deepseek-account']
    const DEFAULT_MAX_LENGTH = 80
    const MIN_MAX_LENGTH = 1
    const MAX_MAX_LENGTH = 200
    // Must mirror lib/alias-core.js FORBIDDEN.
    const FORBIDDEN = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/u

    const TEXT = {
      zh: {
        title: '官方模型别名',
        intro: '只影响界面显示。模型 id、请求、计费、上下文能力、推理等级和会话记录全部保持原样。',
        scopeNote: '只列出并修改 deepseek-official 与 deepseek-account 的模型；其他提供商不显示、不修改。',
        loading: '正在读取官方模型目录…',
        empty: '当前没有可用的 DeepSeek 官方模型。',
        refresh: '刷新',
        retry: '重试',
        current: '当前显示名',
        custom: '自定义',
        save: '保存',
        saving: '保存中…',
        restore: '恢复官方名',
        placeholder: '输入显示名，留空即用官方名',
        saved: '已保存',
        savedUnverified: '已保存，但刷新模型目录失败；请点「刷新」确认显示名。',
        restored: '已恢复官方名',
        loadFailed: '读取失败：{message}',
        saveFailed: '保存失败：{message}',
        conflict: '设置已被其他窗口修改，已刷新，请重试。',
        conflictUnrefreshed: '设置已被其他窗口修改，刷新最新内容失败；请点「刷新」后重试。',
        nsMissing: '找不到插件的设置命名空间。请确认插件已启用，然后重试或重启 DSH。',
        notEffective: '已保存，但显示名尚未生效：可能有另一个插件也在包装模型列表（listModels）。请停用冲突的插件后重试。',
        staleWarning: '有 {count} 条已保存的别名没有生效：可能有另一个插件也在包装模型列表（listModels）。',
        storedInvalid: '已保存的别名不符合当前规则（{reason}），未生效。请修改后重新保存，或点「恢复官方名」。',
        tooLong: '别名过长：最多 {limit} 个字符（按 Unicode 码位计）。',
        forbidden: '不能包含控制字符、换行或方向控制符。',
        inputAria: '{provider}/{model} 的显示名',
        hint: '保存后立即生效；留空保存或点「恢复官方名」即可回到官方名称。',
      },
      en: {
        title: 'Official model aliases',
        intro: 'Display only. Model ids, requests, billing, context capabilities, reasoning levels and session logs stay exactly as they are.',
        scopeNote: 'Lists and edits only models from deepseek-official and deepseek-account. Other providers are neither shown nor modified.',
        loading: 'Reading the official model catalog…',
        empty: 'No DeepSeek official models are available right now.',
        refresh: 'Refresh',
        retry: 'Retry',
        current: 'Current display name',
        custom: 'Custom',
        save: 'Save',
        saving: 'Saving…',
        restore: 'Restore official name',
        placeholder: 'Enter a display name; leave blank for the official one',
        saved: 'Saved',
        savedUnverified: 'Saved, but the model catalog could not be refreshed. Choose “Refresh” to confirm the displayed name.',
        restored: 'Official name restored',
        loadFailed: 'Could not load: {message}',
        saveFailed: 'Could not save: {message}',
        conflict: 'The settings changed in another window. Refreshed — please try again.',
        conflictUnrefreshed: 'The settings changed in another window, and the refresh failed. Choose “Refresh” and try again.',
        nsMissing: 'The plugin settings namespace is missing. Make sure the plugin is enabled, then retry or restart DSH.',
        notEffective: 'Saved, but the display name is not in effect yet. Another plugin may also wrap the model list (listModels). Disable one of the conflicting plugins and try again.',
        staleWarning: '{count} saved alias(es) are not in effect. Another plugin may also wrap the model list (listModels).',
        storedInvalid: 'The saved alias does not meet the current rules ({reason}) and is not in effect. Edit and save it again, or restore the official name.',
        tooLong: 'Alias is too long: at most {limit} characters (Unicode code points).',
        forbidden: 'Control characters, line breaks and direction controls are not allowed.',
        inputAria: 'Display name for {provider}/{model}',
        hint: 'Applies immediately after saving. Clear the field and save, or choose “Restore official name”, to go back to the official name.',
      },
    }

    const CSS = [
      '.dma-panel{display:flex;flex-direction:column;gap:16px;min-width:0;color:var(--dsw-alias-label-primary);}',
      '.dma-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;}',
      '.dma-heading{display:flex;flex-direction:column;gap:4px;min-width:0;}',
      '.dma-title{margin:0;font-size:16px;line-height:24px;font-weight:500;color:var(--dsw-alias-label-primary);}',
      '.dma-intro{margin:0;font-size:14px;line-height:22px;color:var(--dsw-alias-label-tertiary);}',
      '.dma-note{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);}',
      '.dma-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px;}',
      '.dma-card{border:0.5px solid var(--dsw-alias-settings-card-stroke);background:var(--dsw-alias-settings-card-fill);border-radius:var(--dsw-radius-xl);padding:12px 14px;display:flex;flex-direction:column;gap:10px;min-width:0;}',
      '.dma-meta{display:flex;flex-direction:column;gap:4px;min-width:0;}',
      '.dma-kicker{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);}',
      '.dma-name-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0;}',
      '.dma-name{font-size:14px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;}',
      '.dma-tag{flex:none;padding:1px 6px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-xs);font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);}',
      '.dma-ids{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0;}',
      '.dma-provider{flex:none;padding:1px 6px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-xs);font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);}',
      '.dma-id{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;}',
      '.dma-controls{display:flex;flex-wrap:wrap;align-items:center;gap:8px;}',
      '.dma-input{box-sizing:border-box;flex:1 1 220px;min-width:0;height:32px;padding:0 10px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);font:inherit;font-size:14px;line-height:22px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);}',
      '.dma-input:focus{outline:none;border-color:var(--dsw-alias-state-business-primary);}',
      '.dma-input[aria-invalid="true"]{border-color:var(--dsw-alias-state-error-primary);}',
      '.dma-input::placeholder{color:var(--dsw-alias-label-tertiary);}',
      '.dma-input:disabled{opacity:0.6;cursor:default;}',
      '.dma-actions{display:inline-flex;align-items:center;gap:6px;flex:none;}',
      '.dma-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:32px;padding:0 12px;border-radius:var(--dsw-radius-md);font:inherit;font-size:13px;line-height:20px;cursor:pointer;white-space:nowrap;}',
      '.dma-primary{border:none;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);}',
      '@media (hover:hover){.dma-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover);}}',
      '.dma-secondary{border:0.5px solid var(--dsw-alias-border-l3);background:transparent;color:var(--dsw-alias-label-primary);}',
      '@media (hover:hover){.dma-secondary:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-solid);}}',
      '.dma-small{height:28px;padding:0 10px;border-radius:var(--dsw-radius-sm);font-size:12px;line-height:18px;}',
      '.dma-btn:disabled{opacity:0.4;cursor:default;}',
      '.dma-btn:focus-visible{outline:none;box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));}',
      '.dma-msg{margin:0;font-size:12px;line-height:18px;overflow-wrap:anywhere;}',
      '.dma-error{color:var(--dsw-alias-state-error-primary);}',
      '.dma-success{color:var(--dsw-alias-state-success-primary);}',
      '.dma-warning{color:var(--dsw-alias-state-warn-label);}',
    ].join('')

    function resolveMaxLength(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_MAX_LENGTH
      const integer = Math.trunc(value)
      if (integer < MIN_MAX_LENGTH) return MIN_MAX_LENGTH
      if (integer > MAX_MAX_LENGTH) return MAX_MAX_LENGTH
      return integer
    }

    /** Mirror of lib/alias-core.js normalizeAlias. */
    function normalizeAlias(value, maxLength) {
      const limit = resolveMaxLength(maxLength)
      if (typeof value !== 'string') return { ok: false, code: 'type' }
      const alias = value.trim()
      if (alias === '') return { ok: true, alias: null }
      if (FORBIDDEN.test(alias)) return { ok: false, code: 'control' }
      if (Array.from(alias).length > limit) return { ok: false, code: 'too-long', limit }
      return { ok: true, alias }
    }

    function viewToSettings(view) {
      const value = view && view.value && typeof view.value === 'object' ? view.value : {}
      const rawAliases = value.aliases
      const aliases = rawAliases && typeof rawAliases === 'object' && !Array.isArray(rawAliases) ? { ...rawAliases } : {}
      return {
        revision: view && typeof view.revision === 'number' ? view.revision : 0,
        aliases,
        maxLength: resolveMaxLength(value.maxLength),
      }
    }

    /** Only models from the two official providers, in catalog order. */
    function rowsFrom(catalog) {
      const rows = []
      const groups = catalog && Array.isArray(catalog.groups) ? catalog.groups : []
      for (const group of groups) {
        if (!group || OFFICIAL.indexOf(group.id) < 0 || !Array.isArray(group.models)) continue
        for (const model of group.models) {
          if (!model || typeof model.id !== 'string') continue
          rows.push({
            key: group.id + '/' + model.id,
            provider: group.id,
            id: model.id,
            displayName: typeof model.name === 'string' && model.name.length > 0 ? model.name : model.id,
          })
        }
      }
      return rows
    }

    function without(object, key) {
      const next = { ...object }
      delete next[key]
      return next
    }

    function Shell({ children }) {
      return h('section', { className: 'dma-panel', 'data-dma-root': '' },
        h('style', null, CSS),
        children,
      )
    }

    function AliasPanel({ t, api }) {
      const [status, setStatus] = useState('loading')
      const [loadError, setLoadError] = useState(null)
      const [ns, setNs] = useState(null)
      const [catalog, setCatalog] = useState(null)
      const [drafts, setDrafts] = useState({})
      const [busyKey, setBusyKey] = useState(null)
      const [messages, setMessages] = useState({})
      const seq = useRef(0)
      const busyRef = useRef(null)
      const foregroundRef = useRef(null)
      const catalogSeq = useRef(0)

      // mode: 'initial' clears drafts/messages once loaded; 'manual' keeps any
      // unsaved drafts; 'background' never changes the visible loading state
      // and stays silent on failure. Foreground loads are never superseded by
      // background event refreshes.
      const load = useCallback(async (mode) => {
        const initial = mode === 'initial'
        const foreground = initial || mode === 'manual'
        const token = ++seq.current
        if (foreground) {
          foregroundRef.current = token
          setStatus('loading')
          setLoadError(null)
        }
        try {
          const [described, listed] = await Promise.all([api.describe(), api.catalog()])
          if (token !== seq.current) return false
          if (!described || described.ok !== true) {
            throw new Error((described && described.error && described.error.message) || 'settings.describe failed')
          }
          if (!listed || listed.ok !== true) {
            throw new Error((listed && listed.error && listed.error.message) || 'models.catalog failed')
          }
          const namespaces = (described.value && described.value.namespaces) || []
          const view = namespaces.find((entry) => entry && entry.ns === NS)
          if (!view) throw new Error('__NS_MISSING__')
          setNs(viewToSettings(view))
          setCatalog(listed.value || null)
          if (initial) {
            setDrafts({})
            setMessages({})
          }
          setStatus('ready')
          setLoadError(null)
          return true
        } catch (error) {
          if (token === seq.current && foreground) {
            const missing = error && error.message === '__NS_MISSING__'
            setStatus('error')
            setLoadError(missing ? t('nsMissing') : String((error && error.message) || error))
          }
          return false
        } finally {
          if (foregroundRef.current === token) foregroundRef.current = null
        }
      }, [api, t])

      const refreshCatalog = useCallback(async () => {
        const token = ++catalogSeq.current
        try {
          const listed = await api.catalog()
          if (listed && listed.ok === true) {
            if (token === catalogSeq.current) setCatalog(listed.value || null)
            return listed.value || null
          }
        } catch (error) {
          /* Keep the previous catalog; the next event or manual refresh retries. */
        }
        return null
      }, [api])

      useEffect(() => {
        const disposers = []
        try {
          disposers.push(api.onSettingsUpdated((eventNs) => {
            if (typeof eventNs === 'string' && eventNs !== NS) return
            if (busyRef.current === null && foregroundRef.current === null) void load('background')
          }))
          disposers.push(api.onModelsUpdated(() => {
            void refreshCatalog()
          }))
        } catch (error) {
          /* Live refresh is optional; explicit save/refresh still work. */
        }
        return () => {
          for (const off of disposers) {
            try {
              if (typeof off === 'function') off()
            } catch (error) {
              /* Disposal must not throw. */
            }
          }
        }
      }, [api, load, refreshCatalog])

      useEffect(() => {
        void load('initial')
      }, [load])

      const commit = async (row, rawText) => {
        if (ns === null || busyRef.current !== null) return
        const key = row.key
        const limit = ns.maxLength
        const normalized = normalizeAlias(rawText, limit)
        if (!normalized.ok) {
          const text = normalized.code === 'too-long' ? t('tooLong', { limit }) : t('forbidden')
          setMessages((current) => ({ ...current, [key]: { kind: 'error', text, invalid: true } }))
          return
        }
        const nextAlias = normalized.alias
        const hasStored = typeof ns.aliases[key] === 'string' && ns.aliases[key].length > 0
        const ops = nextAlias === null
          ? (hasStored ? [{ op: 'unset', path: ['aliases', key] }] : [])
          : [{ op: 'set', path: ['aliases', key], value: nextAlias }]
        if (ops.length === 0) {
          setDrafts((current) => without(current, key))
          setMessages((current) => ({ ...current, [key]: null }))
          return
        }

        const prevNs = ns
        busyRef.current = key
        setBusyKey(key)
        setMessages((current) => ({ ...current, [key]: null }))

        // Optimistic display; rolled back below if the Host refuses the write.
        const optimistic = { ...prevNs, aliases: { ...prevNs.aliases } }
        if (nextAlias === null) delete optimistic.aliases[key]
        else optimistic.aliases[key] = nextAlias
        setNs(optimistic)
        setDrafts((current) => without(current, key))

        let response = null
        try {
          response = await api.mutate(ops, prevNs.revision)
        } catch (error) {
          response = { ok: false, error: { message: String((error && error.message) || error) } }
        }

        if (!response || response.ok !== true) {
          const code = response && response.error && response.error.code
          const conflict = typeof code === 'string' && code.indexOf('conflict') >= 0
          const reason = (response && response.error && response.error.message) || ''
          // Roll back the optimistic display and discard the rejected draft so
          // the input returns to the last committed value.
          setNs(prevNs)
          setDrafts((current) => without(current, key))
          if (conflict) {
            // Wait for the fresh read before promising the user it happened.
            const refreshed = await load('background')
            busyRef.current = null
            setBusyKey(null)
            setMessages((current) => ({
              ...current,
              [key]: { kind: 'error', text: refreshed ? t('conflict') : t('conflictUnrefreshed') },
            }))
          } else {
            busyRef.current = null
            setBusyKey(null)
            setMessages((current) => ({
              ...current,
              [key]: { kind: 'error', text: t('saveFailed', { message: reason }) },
            }))
          }
          return
        }

        setNs(viewToSettings(response.value))
        setDrafts((current) => without(current, key))
        const fresh = await refreshCatalog()
        let kind = 'success'
        let text = nextAlias === null ? t('restored') : t('saved')
        if (fresh === null) {
          kind = 'warning'
          text = t('savedUnverified')
        } else if (nextAlias !== null) {
          const rowNow = rowsFrom(fresh).find((entry) => entry.key === key)
          if (rowNow === undefined || rowNow.displayName !== nextAlias) {
            kind = 'warning'
            text = t('notEffective')
          }
        }
        busyRef.current = null
        setBusyKey(null)
        setMessages((current) => ({ ...current, [key]: { kind, text } }))
      }

      const rows = useMemo(() => rowsFrom(catalog), [catalog])
      const staleCount = useMemo(() => {
        if (ns === null) return 0
        let count = 0
        for (const row of rows) {
          const raw = ns.aliases[row.key]
          if (typeof raw !== 'string' || raw === '') continue
          const normalized = normalizeAlias(raw, ns.maxLength)
          if (!normalized.ok) {
            count += 1
            continue
          }
          if (normalized.alias !== null && normalized.alias !== row.displayName) count += 1
        }
        return count
      }, [rows, ns])

      const head = h('div', { className: 'dma-head' },
        h('div', { className: 'dma-heading' },
          h('h2', { className: 'dma-title' }, t('title')),
          h('p', { className: 'dma-intro' }, t('intro')),
          h('p', { className: 'dma-note' }, t('scopeNote')),
        ),
        status === 'ready'
          ? h('button', {
            type: 'button',
            className: 'dma-btn dma-secondary dma-small',
            'data-dma-refresh': '',
            disabled: busyKey !== null,
            onClick: () => { void load('manual') },
          }, t('refresh'))
          : null,
      )

      if (status === 'loading') {
        return h(Shell, null, head, h('p', { className: 'dma-note', role: 'status', 'data-dma-loading': '' }, t('loading')))
      }

      if (status === 'error') {
        return h(Shell, null,
          head,
          h('p', { className: 'dma-msg dma-error', role: 'alert', 'data-dma-load-error': '' }, t('loadFailed', { message: loadError || '' })),
          h('div', null,
            h('button', {
              type: 'button',
              className: 'dma-btn dma-secondary',
              'data-dma-retry': '',
              onClick: () => { void load('manual') },
            }, t('retry')),
          ),
        )
      }

      const busy = busyKey !== null
      const body = []
      if (staleCount > 0) {
        body.push(h('p', { key: 'stale', className: 'dma-msg dma-warning', role: 'alert', 'data-dma-stale': '' },
          t('staleWarning', { count: staleCount })))
      }
      if (rows.length === 0) {
        body.push(h('p', { key: 'empty', className: 'dma-note', 'data-dma-empty': '' }, t('empty')))
      } else {
        body.push(h('ul', { key: 'list', className: 'dma-list' }, rows.map((row, index) => {
          const committed = typeof ns.aliases[row.key] === 'string' ? ns.aliases[row.key] : ''
          const draft = Object.prototype.hasOwnProperty.call(drafts, row.key) ? drafts[row.key] : committed
          const stored = normalizeAlias(committed, ns.maxLength)
          const custom = stored.ok && stored.alias !== null
          const hasStored = committed.length > 0
          const dirty = draft !== committed
          const storedReason = stored.ok ? '' : (stored.code === 'too-long' ? t('tooLong', { limit: ns.maxLength }) : t('forbidden'))
          const generated = committed.length > 0 && !stored.ok
            ? { kind: 'warning', text: t('storedInvalid', { reason: storedReason }), invalid: true }
            : null
          const message = messages[row.key] || (dirty ? null : generated)
          const invalid = Boolean(message && message.invalid)
          const messageId = message ? 'dma-msg-' + index : undefined
          const card = [
            h('div', { key: 'meta', className: 'dma-meta' },
              h('span', { className: 'dma-kicker' }, t('current')),
              h('div', { className: 'dma-name-row' },
                h('span', { className: 'dma-name', 'data-dma-current': row.key }, row.displayName),
                custom ? h('span', { className: 'dma-tag', 'data-dma-custom': row.key }, t('custom')) : null,
              ),
              h('div', { className: 'dma-ids' },
                h('span', { className: 'dma-provider', 'data-dma-provider': row.provider }, row.provider),
                h('code', { className: 'dma-id', 'data-dma-id': row.id }, row.id),
              ),
            ),
            h('div', { key: 'controls', className: 'dma-controls' },
              h('input', {
                className: 'dma-input',
                type: 'text',
                value: draft,
                placeholder: t('placeholder'),
                'aria-label': t('inputAria', { provider: row.provider, model: row.id }),
                'aria-invalid': invalid ? 'true' : undefined,
                'aria-describedby': messageId,
                'data-dma-input': row.key,
                disabled: busy,
                onChange: (event) => {
                  const value = event && event.target ? event.target.value : ''
                  setDrafts((current) => ({ ...current, [row.key]: value }))
                  if (messages[row.key]) setMessages((current) => ({ ...current, [row.key]: null }))
                },
                onKeyDown: (event) => {
                  if (!event || event.key !== 'Enter' || dirty === false || busy) return
                  const native = event.nativeEvent
                  // Enter during IME composition confirms candidates; it must not save.
                  const composing = event.isComposing === true
                    || event.keyCode === 229
                    || (native !== undefined && native !== null && (native.isComposing === true || native.keyCode === 229))
                  if (composing) return
                  event.preventDefault()
                  void commit(row, draft)
                },
              }),
              h('div', { className: 'dma-actions' },
                h('button', {
                  type: 'button',
                  className: 'dma-btn dma-primary',
                  'data-dma-save': row.key,
                  disabled: busy || !dirty,
                  onClick: () => { void commit(row, draft) },
                }, busyKey === row.key ? t('saving') : t('save')),
                h('button', {
                  type: 'button',
                  className: 'dma-btn dma-secondary',
                  'data-dma-restore': row.key,
                  disabled: busy || !hasStored,
                  onClick: () => { void commit(row, '') },
                }, t('restore')),
              ),
            ),
          ]
          if (message) {
            card.push(h('p', {
              key: 'message',
              id: messageId,
              className: 'dma-msg ' + (message.kind === 'error' ? 'dma-error' : message.kind === 'success' ? 'dma-success' : 'dma-warning'),
              role: message.kind === 'error' ? 'alert' : 'status',
              'data-dma-message': row.key,
              'data-kind': message.kind,
            }, message.text))
          }
          return h('li', { key: row.key, className: 'dma-card', 'data-dma-row': row.key }, card)
        })))
      }
      body.push(h('p', { key: 'hint', className: 'dma-note' }, t('hint')))
      return h(Shell, null, head, body)
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: TEXT.zh, en: TEXT.en }), 'dsh-model-alias: dictionaries')
      const t = ctx.locale.bind(NS)
      const api = {
        describe: () => ctx.remote.settings.describe(),
        catalog: () => ctx.remote.models.catalog(),
        mutate: (ops, revision) => ctx.remote.settings.mutate(NS, ops, revision),
        onSettingsUpdated: (listener) => ctx.remote.$on('settings/document-updated', listener),
        onModelsUpdated: (listener) => ctx.remote.$on('llm/models-updated', listener),
      }
      function AliasFooter(props) {
        return h(AliasPanel, { ...props, t, api })
      }
      ctx.slots.inject('settings.models.footer', () => ctx.slots.register({
        name: 'settings.models.footer',
        id: 'dsh-model-alias',
        order: 20,
        label: () => t('title'),
      }, AliasFooter))
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.settings', 'remote.models'],
      apply,
    }
  },
})
