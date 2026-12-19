globalThis.IS_REACT_ACT_ENVIRONMENT = true

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import React, { act } from 'react'
import TestRenderer from 'react-test-renderer'

let loadedModule
globalThis.window = { __ModuleLoader__: { load(mod) { loadedModule = mod } } }
await import(new URL('../client.js', import.meta.url).href)

const plugin = loadedModule.factory((name) => {
  if (name === 'react') return React
  throw new Error(`unexpected client require: ${name}`)
})

const OFFICIAL_FLASH = 'deepseek-official/deepseek-flash'
const OFFICIAL_PRO = 'deepseek-official/deepseek-v4-pro'
const ACCOUNT_FLASH = 'deepseek-account/deepseek-flash'

function makeRemote(options = {}) {
  const officialBase = [
    { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' },
    { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
  ]
  const accountBase = [{ id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' }]
  const thirdBase = [{ id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' }]
  const state = {
    ns: {
      ns: 'dsh-model-alias',
      revision: 1,
      autoGenerate: false,
      applies: 'live',
      schema: {},
      value: { aliases: { ...(options.aliases ?? {}) }, maxLength: options.maxLength ?? 80 },
      user: { aliases: { ...(options.aliases ?? {}) } },
      base: { aliases: {}, maxLength: 80 },
    },
    mutationFails: options.mutationFails ?? null,
    ignoreAliases: options.ignoreAliases ?? false,
    failCatalogNext: false,
    describeFailures: options.describeFailures ?? 0,
    mutateCalls: [],
    describeCalls: 0,
    listeners: new Map(),
  }

  function buildCatalog() {
    const map = (base, provider) => base.map((model) => {
      let name = model.name
      if (!state.ignoreAliases) {
        const raw = state.ns.value.aliases[`${provider}/${model.id}`]
        if (typeof raw === 'string') {
          const trimmed = raw.trim()
          const usable = trimmed !== ''
            && Array.from(trimmed).length <= state.ns.value.maxLength
            && !/[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/u.test(trimmed)
          if (usable) name = trimmed
        }
      }
      return { id: model.id, name }
    })
    return {
      default: { provider: 'deepseek-official', model: 'deepseek-flash' },
      routableProviders: ['deepseek-official', 'deepseek-account', 'third-party'],
      groups: [
        { id: 'deepseek-official', name: 'DeepSeek', models: map(officialBase, 'deepseek-official') },
        { id: 'deepseek-account', name: 'DeepSeek Account', models: map(accountBase, 'deepseek-account') },
        { id: 'third-party', name: 'Third Party', models: map(thirdBase, 'third-party') },
      ],
      failures: [],
    }
  }

  const remote = {
    settings: {
      describe: async () => {
        state.describeCalls += 1
        if (state.describeFailures > 0) {
          state.describeFailures -= 1
          return { ok: false, error: { code: 'settings/unavailable', message: 'settings offline' } }
        }
        return {
          ok: true,
          value: {
            writable: true,
            hasDocument: true,
            namespaces: [
              { ns: 'some-other-plugin', revision: 0, value: {} },
              JSON.parse(JSON.stringify(state.ns)),
            ],
          },
        }
      },
      mutate: async (ns, ops, revision) => {
        state.mutateCalls.push({ ns, ops, revision })
        if (state.mutationFails !== null) {
          const failure = typeof state.mutationFails === 'function'
            ? state.mutationFails(state, ops, revision)
            : state.mutationFails
          if (failure) {
            state.mutationFails = null
            return { ok: false, error: failure }
          }
        }
        if (revision !== state.ns.revision) {
          return { ok: false, error: { code: 'settings/conflict', message: 'settings namespace changed since it was read' } }
        }
        const aliases = { ...state.ns.value.aliases }
        for (const op of ops) {
          const key = op.path[1]
          if (op.op === 'set') aliases[key] = op.value
          else if (op.op === 'unset') delete aliases[key]
        }
        state.ns = {
          ...state.ns,
          revision: state.ns.revision + 1,
          value: { ...state.ns.value, aliases },
          user: { aliases: { ...aliases } },
        }
        const view = JSON.parse(JSON.stringify(state.ns))
        for (const listener of [...(state.listeners.get('settings/document-updated') ?? [])]) listener('dsh-model-alias', state.ns.revision)
        return { ok: true, value: view }
      },
    },
    models: {
      catalog: async () => {
        if (state.failCatalogNext) {
          state.failCatalogNext = false
          return { ok: false, error: { code: 'models/unavailable', message: 'catalog offline' } }
        }
        return { ok: true, value: buildCatalog() }
      },
    },
    $on: (event, listener) => {
      const list = state.listeners.get(event) ?? []
      list.push(listener)
      state.listeners.set(event, list)
      return () => {
        const current = state.listeners.get(event) ?? []
        const index = current.indexOf(listener)
        if (index >= 0) current.splice(index, 1)
      }
    },
  }
  return { remote, state, buildCatalog }
}

function mount(remote, locale = 'zh') {
  let entry = null
  const ctx = {
    locale: {
      dicts: {},
      register(ns, dicts) {
        this.dicts[ns] = dicts
        return () => {}
      },
      bind(ns) {
        return (key, params) => {
          const dict = (this.dicts[ns] && this.dicts[ns][locale]) || {}
          let text = dict[key] ?? key
          if (params !== undefined) {
            text = text.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
          }
          return text
        }
      },
    },
    remote,
    effect(callback) {
      return callback()
    },
    slots: {
      inject(key, callback) {
        return callback()
      },
      register(options, component) {
        entry = { options, component }
        return () => {}
      },
    },
  }
  plugin.apply(ctx)
  return { ctx, entry, t: ctx.locale.bind('dsh-model-alias'), dicts: ctx.locale.dicts }
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function renderPanel(entry) {
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(entry.component))
  })
  await flush()
  return renderer
}

function byAttr(renderer, attr, value) {
  return renderer.root.find((node) => typeof node.type === 'string' && node.props[attr] === value)
}

function allByAttr(renderer, attr) {
  return renderer.root.findAll((node) => typeof node.type === 'string' && node.props[attr] !== undefined)
}

function hasAttr(renderer, attr, value) {
  return renderer.root.findAll((node) =>
    typeof node.type === 'string'
    && node.props[attr] !== undefined
    && (arguments.length < 3 || node.props[attr] === value)).length > 0
}

function textOf(node) {
  if (typeof node === 'string') return node
  if (typeof node === 'number') return String(node)
  if (!node || !Array.isArray(node.children)) return ''
  return node.children.map(textOf).join('')
}

async function typeInto(renderer, key, value) {
  await act(async () => {
    byAttr(renderer, 'data-dma-input', key).props.onChange({ target: { value } })
  })
}

async function press(renderer, attr, key) {
  await act(async () => {
    byAttr(renderer, attr, key).props.onClick()
  })
  await flush()
}

async function unmount(renderer) {
  await act(async () => {
    renderer.unmount()
  })
}

test('client module registers the footer slot, localized copy and required services', () => {
  assert.equal(loadedModule.id, 'dsh-model-alias')
  assert.deepEqual(plugin.inject, ['slots', 'locale', 'remote', 'remote.settings', 'remote.models'])
  const { remote } = makeRemote()
  const { entry, t, dicts } = mount(remote)
  assert.equal(entry.options.name, 'settings.models.footer')
  assert.equal(entry.options.id, 'dsh-model-alias')
  assert.equal(entry.options.label(), '官方模型别名')
  assert.equal(typeof entry.component, 'function')
  assert.equal(t('title'), '官方模型别名')
  assert.equal(dicts['dsh-model-alias'].en.title, 'Official model aliases')
  assert.ok(Object.keys(dicts['dsh-model-alias'].zh).length > 20)
  assert.deepEqual(
    Object.keys(dicts['dsh-model-alias'].zh).sort(),
    Object.keys(dicts['dsh-model-alias'].en).sort(),
    'zh and en dictionaries carry the same keys',
  )

  // Every literal t('key') in the client source is owned by both dictionaries.
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const used = new Set([...source.matchAll(/\bt\('([^']+)'/g)].map((match) => match[1]))
  assert.ok(used.size > 20)
  for (const key of used) {
    assert.ok(Object.hasOwn(dicts['dsh-model-alias'].zh, key), `zh dictionary is missing ${key}`)
    assert.ok(Object.hasOwn(dicts['dsh-model-alias'].en, key), `en dictionary is missing ${key}`)
  }
})

test('a failed initial load shows a localized error and Retry recovers', async () => {
  const { remote, state } = makeRemote({ describeFailures: 1 })
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  assert.equal(hasAttr(renderer, 'data-dma-load-error'), true)
  assert.match(textOf(byAttr(renderer, 'data-dma-load-error', '')), /读取失败/)
  assert.match(textOf(byAttr(renderer, 'data-dma-load-error', '')), /settings offline/)
  assert.equal(textOf(byAttr(renderer, 'data-dma-retry', '')), '重试')
  assert.equal(allByAttr(renderer, 'data-dma-row').length, 0)

  await press(renderer, 'data-dma-retry', '')
  assert.equal(state.describeCalls, 2)
  assert.equal(allByAttr(renderer, 'data-dma-row').length, 3)
  assert.equal(hasAttr(renderer, 'data-dma-load-error'), false)

  await unmount(renderer)
})

test('a settings event during the initial load does not supersede it, and a failed background refresh keeps the panel ready', async () => {
  const { remote, state } = makeRemote()
  let releaseFirst
  const firstDescribe = new Promise((resolve) => { releaseFirst = resolve })
  let describeCalls = 0
  const healthyDescribe = remote.settings.describe
  remote.settings.describe = async () => {
    describeCalls += 1
    if (describeCalls === 1) return firstDescribe
    return { ok: false, error: { message: 'background refresh should not have started' } }
  }
  const { entry } = mount(remote)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(entry.component))
  })

  // While the first read is in flight, unrelated and same-namespace settings events arrive.
  await act(async () => {
    for (const listener of state.listeners.get('settings/document-updated') ?? []) listener('some-other-plugin', 9)
    for (const listener of state.listeners.get('settings/document-updated') ?? []) listener('dsh-model-alias', 2)
  })
  assert.equal(describeCalls, 1, 'no background read supersedes the foreground initial load')
  assert.equal(textOf(byAttr(renderer, 'data-dma-loading', '')), '正在读取官方模型目录…')

  const initialView = await healthyDescribe()
  await act(async () => { releaseFirst(initialView) })
  await flush()
  assert.equal(describeCalls, 1)
  assert.equal(allByAttr(renderer, 'data-dma-row').length, 3)
  assert.equal(hasAttr(renderer, 'data-dma-loading'), false)

  // A later background refresh failing must leave the ready panel intact.
  remote.settings.describe = async () => ({ ok: false, error: { message: 'offline' } })
  await act(async () => {
    for (const listener of state.listeners.get('settings/document-updated') ?? []) listener('dsh-model-alias', 3)
  })
  await flush()
  assert.equal(allByAttr(renderer, 'data-dma-row').length, 3)
  assert.equal(hasAttr(renderer, 'data-dma-load-error'), false)

  await unmount(renderer)
})

test('manual refresh keeps unsaved drafts in other rows', async () => {
  const { remote } = makeRemote()
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  await typeInto(renderer, OFFICIAL_PRO, 'draft kept')
  assert.equal(byAttr(renderer, 'data-dma-save', OFFICIAL_PRO).props.disabled, false)
  await press(renderer, 'data-dma-refresh', '')
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_PRO).props.value, 'draft kept')
  assert.equal(byAttr(renderer, 'data-dma-save', OFFICIAL_PRO).props.disabled, false)
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.value, '')

  await unmount(renderer)
})

test('panel lists only official models with provider, model id and current display name', async () => {
  const { remote, state } = makeRemote()
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  const rows = allByAttr(renderer, 'data-dma-row')
  assert.deepEqual(rows.map((row) => row.props['data-dma-row']), [OFFICIAL_FLASH, OFFICIAL_PRO, ACCOUNT_FLASH])

  const first = byAttr(renderer, 'data-dma-row', OFFICIAL_FLASH)
  assert.equal(textOf(first.find((node) => node.props['data-dma-provider'] === 'deepseek-official')), 'deepseek-official')
  assert.equal(textOf(first.find((node) => node.props['data-dma-id'] === 'deepseek-flash')), 'deepseek-flash')
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), 'DeepSeek-V4.1-Flash')

  const input = byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH)
  assert.equal(input.props.value, '')
  assert.match(input.props.placeholder, /官方名/)
  assert.equal(byAttr(renderer, 'data-dma-save', OFFICIAL_FLASH).props.disabled, true)
  assert.equal(byAttr(renderer, 'data-dma-restore', OFFICIAL_FLASH).props.disabled, true)
  assert.equal(state.describeCalls, 1)

  await unmount(renderer)
  assert.equal((state.listeners.get('settings/document-updated') ?? []).length, 0)
  assert.equal((state.listeners.get('llm/models-updated') ?? []).length, 0)
})

test('saving trims Unicode text, writes one path op and updates the displayed name immediately', async () => {
  const { remote, state } = makeRemote()
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  const alias = 'DeepSeek-V4.1-疾风骤雨·Ⅰ'
  await typeInto(renderer, OFFICIAL_FLASH, `  ${alias}  `)
  assert.equal(byAttr(renderer, 'data-dma-save', OFFICIAL_FLASH).props.disabled, false)
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)

  assert.equal(state.mutateCalls.length, 1)
  assert.deepEqual(state.mutateCalls[0], {
    ns: 'dsh-model-alias',
    ops: [{ op: 'set', path: ['aliases', OFFICIAL_FLASH], value: alias }],
    revision: 1,
  })
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), alias)
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.value, alias)
  assert.equal(byAttr(renderer, 'data-dma-save', OFFICIAL_FLASH).props.disabled, true)
  assert.equal(byAttr(renderer, 'data-dma-restore', OFFICIAL_FLASH).props.disabled, false)
  assert.notEqual(byAttr(renderer, 'data-dma-custom', OFFICIAL_FLASH), undefined)
  assert.equal(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH).props['data-kind'], 'success')
  assert.equal(state.ns.revision, 2)

  // The other official route is independent and the next write uses the new revision.
  await typeInto(renderer, ACCOUNT_FLASH, '账号·疾风')
  await press(renderer, 'data-dma-save', ACCOUNT_FLASH)
  assert.equal(state.mutateCalls[1].revision, 2)
  assert.deepEqual(state.mutateCalls[1].ops, [{ op: 'set', path: ['aliases', ACCOUNT_FLASH], value: '账号·疾风' }])
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), alias)
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', ACCOUNT_FLASH)), '账号·疾风')
  assert.equal((await remote.models.catalog()).value.groups[2].models[0].name, 'DeepSeek-V4.1-Flash')

  // Clearing the input and saving removes the alias.
  await typeInto(renderer, OFFICIAL_FLASH, '   ')
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)
  assert.equal(state.mutateCalls.length, 3)
  assert.deepEqual(state.mutateCalls[2].ops, [{ op: 'unset', path: ['aliases', OFFICIAL_FLASH] }])
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), 'DeepSeek-V4.1-Flash')
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.value, '')
  assert.equal(byAttr(renderer, 'data-dma-restore', OFFICIAL_FLASH).props.disabled, true)
  assert.match(textOf(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH)), /已恢复官方名/)

  await unmount(renderer)
})

test('restore official name button clears a stored alias', async () => {
  const { remote, state } = makeRemote({ aliases: { [OFFICIAL_FLASH]: '我的 Flash' } })
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), '我的 Flash')
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.value, '我的 Flash')
  assert.equal(byAttr(renderer, 'data-dma-restore', OFFICIAL_FLASH).props.disabled, false)
  assert.equal(byAttr(renderer, 'data-dma-save', OFFICIAL_FLASH).props.disabled, true)

  await press(renderer, 'data-dma-restore', OFFICIAL_FLASH)
  assert.equal(state.mutateCalls.length, 1)
  assert.deepEqual(state.mutateCalls[0].ops, [{ op: 'unset', path: ['aliases', OFFICIAL_FLASH] }])
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), 'DeepSeek-V4.1-Flash')
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.value, '')
  assert.equal(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH).props['data-kind'], 'success')

  await unmount(renderer)
})

test('invalid aliases are refused in the panel before reaching the Host', async () => {
  const { remote, state } = makeRemote()
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  await typeInto(renderer, OFFICIAL_FLASH, 'bad\nname')
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)
  assert.equal(state.mutateCalls.length, 0)
  assert.match(textOf(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH)), /控制字符/)
  assert.equal(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH).props['data-kind'], 'error')
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props['aria-invalid'], 'true')
  assert.equal(
    byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props['aria-describedby'],
    byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH).props.id,
    'the input points at its own error text',
  )
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), 'DeepSeek-V4.1-Flash')

  await typeInto(renderer, OFFICIAL_FLASH, 'a'.repeat(81))
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)
  assert.equal(state.mutateCalls.length, 0)
  assert.match(textOf(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH)), /80/)
  // The draft stays for editing after a validation refusal.
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.value, 'a'.repeat(81))

  const fish = '🐟'.repeat(80)
  await typeInto(renderer, OFFICIAL_FLASH, fish)
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)
  assert.equal(state.mutateCalls.length, 1)
  assert.equal(state.mutateCalls[0].ops[0].value, fish)
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), fish)
  assert.equal(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH).props['data-kind'], 'success')

  await unmount(renderer)
})

test('the configured maxLength is enforced by the panel', async () => {
  const { remote, state } = makeRemote({ maxLength: 5 })
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  await typeInto(renderer, OFFICIAL_FLASH, '123456')
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)
  assert.equal(state.mutateCalls.length, 0)
  assert.match(textOf(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH)), /5/)

  await typeInto(renderer, OFFICIAL_FLASH, '12345')
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)
  assert.equal(state.mutateCalls.length, 1)
  assert.equal(state.mutateCalls[0].ops[0].value, '12345')

  await unmount(renderer)
})

test('a refused save rolls the draft and display back and reports the reason', async () => {
  const { remote, state } = makeRemote()
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  state.mutationFails = { code: 'disk-full', message: 'disk full' }
  await typeInto(renderer, OFFICIAL_FLASH, 'New Name')
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)

  assert.equal(state.mutateCalls.length, 1)
  assert.equal(state.ns.revision, 1)
  assert.equal(state.ns.value.aliases[OFFICIAL_FLASH], undefined)
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.value, '')
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), 'DeepSeek-V4.1-Flash')
  assert.equal(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH).props['data-kind'], 'error')
  assert.match(textOf(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH)), /disk full/)
  assert.equal(byAttr(renderer, 'data-dma-save', OFFICIAL_FLASH).props.disabled, true)
  assert.equal(byAttr(renderer, 'data-dma-restore', OFFICIAL_FLASH).props.disabled, true)
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.disabled, false)
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_PRO).props.disabled, false)
  assert.equal(
    byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props['aria-invalid'],
    undefined,
    'a storage failure is not reported as invalid input content',
  )
  assert.equal(
    byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props['aria-describedby'],
    byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH).props.id,
  )

  await unmount(renderer)
})

test('a settings conflict is reported and the next save works with the refreshed revision', async () => {
  const { remote, state } = makeRemote()
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  state.mutationFails = { code: 'settings/conflict', message: 'settings namespace changed since it was read' }
  await typeInto(renderer, OFFICIAL_FLASH, 'Second Try')
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)

  assert.equal(state.mutateCalls[0].revision, 1)
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.value, '')
  assert.equal(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH).props['data-kind'], 'error')
  assert.match(textOf(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH)), /其他窗口/)
  assert.equal(state.describeCalls, 2, 'a conflict triggers a fresh read')

  await typeInto(renderer, OFFICIAL_FLASH, 'Third Try')
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)
  assert.equal(state.mutateCalls.length, 2)
  assert.equal(state.mutateCalls[1].revision, 1)
  assert.equal(state.mutateCalls[1].ops[0].value, 'Third Try')
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), 'Third Try')
  assert.equal(state.ns.revision, 2)

  await unmount(renderer)
})

test('an alias that the model catalog does not reflect is called out as a possible listModels conflict', async () => {
  const { remote, state } = makeRemote({ ignoreAliases: true })
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  await typeInto(renderer, OFFICIAL_FLASH, 'Ghost Name')
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)
  assert.equal(state.mutateCalls.length, 1)
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), 'DeepSeek-V4.1-Flash')
  assert.equal(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH).props['data-kind'], 'warning')
  assert.match(textOf(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH)), /listModels/)
  assert.notEqual(byAttr(renderer, 'data-dma-stale'), undefined)
  assert.match(textOf(byAttr(renderer, 'data-dma-stale')), /1/)

  await unmount(renderer)
})

test('a catalog refresh failure after a successful save warns instead of claiming the alias is ineffective', async () => {
  const { remote, state } = makeRemote()
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  state.failCatalogNext = true
  await typeInto(renderer, OFFICIAL_FLASH, 'Saved Name')
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)
  assert.equal(state.mutateCalls.length, 1)
  assert.equal(state.ns.value.aliases[OFFICIAL_FLASH], 'Saved Name')
  assert.equal(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH).props['data-kind'], 'warning')
  assert.match(textOf(byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH)), /刷新模型目录失败/)
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.value, 'Saved Name')

  // Explicit refresh picks up the alias that the Host actually saved.
  await press(renderer, 'data-dma-refresh', '')
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), 'Saved Name')
  assert.equal(hasAttr(renderer, 'data-dma-stale'), false)

  await unmount(renderer)
})

test('a pre-existing alias that does not show up in the catalog raises the stale banner on load', async () => {
  const { remote } = makeRemote({
    ignoreAliases: true,
    aliases: { [OFFICIAL_FLASH]: 'Old Alias', [ACCOUNT_FLASH]: '账号别名' },
  })
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), 'DeepSeek-V4.1-Flash')
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', ACCOUNT_FLASH)), 'DeepSeek-V4.1-Flash')
  assert.match(textOf(byAttr(renderer, 'data-dma-stale')), /2/)
  assert.notEqual(byAttr(renderer, 'data-dma-custom', OFFICIAL_FLASH), undefined)
  assert.equal(byAttr(renderer, 'data-dma-restore', OFFICIAL_FLASH).props.disabled, false)

  await unmount(renderer)
})

test('aliases are rendered as plain text and Enter submits the input', async () => {
  const { remote, state } = makeRemote()
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  const html = '<b>Bold</b>'
  await typeInto(renderer, OFFICIAL_FLASH, html)
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)
  const current = byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)
  assert.deepEqual(current.children, [html])
  const row = byAttr(renderer, 'data-dma-row', OFFICIAL_FLASH)
  assert.equal(row.findAll((node) => node.type === 'b').length, 0)
  assert.equal(row.findAll((node) => node.type === 'script').length, 0)

  await typeInto(renderer, OFFICIAL_FLASH, 'Enter Saved')
  let prevented = false
  await act(async () => {
    byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.onKeyDown({
      key: 'Enter',
      isComposing: true,
      preventDefault() { prevented = true },
    })
  })
  await flush()
  assert.equal(prevented, false, 'IME composition Enter must not be hijacked')
  assert.equal(state.mutateCalls.length, 1, 'IME composition Enter must not save')

  await act(async () => {
    byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.onKeyDown({
      key: 'Enter',
      nativeEvent: { isComposing: true, keyCode: 229 },
      preventDefault() { prevented = true },
    })
  })
  await flush()
  assert.equal(prevented, false)
  assert.equal(state.mutateCalls.length, 1)

  await act(async () => {
    byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.onKeyDown({ key: 'Enter', preventDefault() {} })
  })
  await flush()
  assert.equal(state.mutateCalls.length, 2)
  assert.equal(state.mutateCalls[1].ops[0].value, 'Enter Saved')
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), 'Enter Saved')

  await unmount(renderer)
})

test('a saved alias that violates the current rules is flagged instead of silently disappearing', async () => {
  const { remote } = makeRemote({ maxLength: 5, aliases: { [OFFICIAL_FLASH]: '123456' } })
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), 'DeepSeek-V4.1-Flash')
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.value, '123456')
  const message = byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH)
  assert.equal(message.props['data-kind'], 'warning')
  assert.match(textOf(message), /不符合当前规则/)
  assert.match(textOf(message), /5/)
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props['aria-invalid'], 'true')
  assert.match(textOf(byAttr(renderer, 'data-dma-stale', '')), /1/)

  await unmount(renderer)
})

test('a conflict whose follow-up refresh fails asks for a manual refresh and still recovers', async () => {
  const { remote, state } = makeRemote()
  const { entry } = mount(remote)
  const renderer = await renderPanel(entry)

  state.mutationFails = { code: 'settings/conflict', message: 'settings namespace changed since it was read' }
  state.describeFailures = 1
  await typeInto(renderer, OFFICIAL_FLASH, 'Retry Me')
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)

  assert.equal(state.mutateCalls.length, 1)
  assert.equal(byAttr(renderer, 'data-dma-input', OFFICIAL_FLASH).props.value, '')
  const message = byAttr(renderer, 'data-dma-message', OFFICIAL_FLASH)
  assert.equal(message.props['data-kind'], 'error')
  assert.match(textOf(message), /刷新最新内容失败/)
  assert.equal(state.ns.revision, 1)

  await press(renderer, 'data-dma-refresh', '')
  await typeInto(renderer, OFFICIAL_FLASH, 'Retry Me')
  await press(renderer, 'data-dma-save', OFFICIAL_FLASH)
  assert.equal(state.mutateCalls.length, 2)
  assert.equal(state.mutateCalls[1].revision, 1)
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), 'Retry Me')
  assert.equal(state.ns.revision, 2)

  await unmount(renderer)
})

test('English locale renders English copy', async () => {
  const { remote } = makeRemote()
  const { entry } = mount(remote, 'en')
  const renderer = await renderPanel(entry)
  assert.equal(textOf(byAttr(renderer, 'data-dma-current', OFFICIAL_FLASH)), 'DeepSeek-V4.1-Flash')
  const title = renderer.root.find((node) => node.type === 'h2')
  assert.equal(textOf(title), 'Official model aliases')
  await unmount(renderer)
})
