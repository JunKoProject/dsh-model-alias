import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, Config, inject } from '../index.js'

class FakeLlm {
  constructor(models) {
    this.calls = []
    this.models = models ?? {
      'deepseek-official': [
        { provider: 'deepseek-official', id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', description: 'd', inputModalities: ['text'], badge: { text: 'New', tone: 'info' } },
        { provider: 'deepseek-official', id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      ],
      'deepseek-account': [
        { provider: 'deepseek-account', id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' },
      ],
      'third-party': [
        { provider: 'third-party', id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' },
      ],
    }
  }

  async listModels(provider) {
    this.calls.push(provider)
    return this.models[provider] ?? []
  }
}

function makeHarness(llm, options = {}) {
  const cleanups = []
  const listeners = new Map()
  const emitted = []
  const warnings = []
  const configureCalls = []
  let settings = null
  if (options.settings) {
    settings = {
      configure(policy, owner) {
        configureCalls.push({ policy, owner })
        return () => {}
      },
    }
  }
  const ctx = {
    llm,
    fiber: options.fiber ?? { name: 'fake-fiber' },
    logger: { warn: (line) => warnings.push(String(line)) },
    effect(callback) {
      const dispose = callback()
      if (typeof dispose === 'function') cleanups.push(dispose)
      return () => {}
    },
    on(event, listener) {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {}
    },
    emit(event, ...args) {
      emitted.push([event, ...args])
    },
    inject(deps, callback) {
      if (settings !== null && deps.includes('settings')) {
        callback({
          effect(callback2) {
            const dispose = callback2()
            if (typeof dispose === 'function') cleanups.push(dispose)
            return () => {}
          },
          settings,
        })
      }
    },
  }
  function fire(event, ...args) {
    for (const listener of listeners.get(event) ?? []) listener(...args)
  }
  function dispose() {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  }
  return { ctx, warnings, emitted, configureCalls, fire, dispose }
}

function liveConfig(initial) {
  let state = {
    aliases: initial.aliases ?? {},
    maxLength: initial.maxLength ?? 80,
  }
  return {
    config: {
      aliases: { get: () => state.aliases },
      maxLength: { get: () => state.maxLength },
    },
    set(next) {
      state = {
        aliases: next.aliases === undefined ? state.aliases : next.aliases,
        maxLength: next.maxLength === undefined ? state.maxLength : next.maxLength,
      }
    },
  }
}

test('host plugin advertises the llm dependency and a volatile-only Config', () => {
  assert.deepEqual(inject, ['llm'])
  const json = Config.toJSON()
  const refs = json.refs
  const fields = Object.values(refs).find((node) => node && node.dict !== undefined)
  assert.deepEqual(Object.keys(fields.dict).sort(), ['aliases', 'maxLength'])
  const nodes = Object.values(fields.dict).map((id) => refs[String(id)])
  assert.equal(nodes.find((node) => node.type === 'dict').meta.volatile, true)
  assert.deepEqual(nodes.find((node) => node.type === 'dict').meta.default, {})
  const number = nodes.find((node) => node.type === 'number')
  assert.equal(number.meta.volatile, true)
  assert.equal(number.meta.default, 80)
  assert.equal(number.meta.min, 1)
  assert.equal(number.meta.max, 200)
})

test('wraps listModels for official providers only and restores on dispose', async () => {
  const llm = new FakeLlm()
  const proto = Object.getPrototypeOf(llm)
  const pristine = proto.listModels
  const live = liveConfig({
    aliases: {
      'deepseek-official/deepseek-flash': '  DeepSeek-V4.1-疾风骤雨·Ⅰ  ',
      'deepseek-account/deepseek-flash': '账号 Flash',
      'third-party/deepseek-flash': '不该生效',
    },
  })
  const h = makeHarness(llm)
  apply(h.ctx, live.config)
  assert.equal(Object.hasOwn(llm, 'listModels'), true)
  assert.notEqual(llm.listModels, pristine)
  assert.equal(proto.listModels, pristine, 'prototype stays pristine')

  const official = await llm.listModels('deepseek-official')
  assert.equal(official[0].name, 'DeepSeek-V4.1-疾风骤雨·Ⅰ')
  assert.equal(official[0].id, 'deepseek-flash')
  assert.equal(official[0].provider, 'deepseek-official')
  assert.equal(official[0].description, 'd')
  assert.deepEqual(official[0].inputModalities, ['text'])
  assert.deepEqual(official[0].badge, { text: 'New', tone: 'info' })
  assert.equal(official[1].name, 'DeepSeek-V4-Pro')
  assert.equal(llm.models['deepseek-official'][0].name, 'DeepSeek-V4.1-Flash', 'source objects untouched')

  const account = await llm.listModels('deepseek-account')
  assert.equal(account[0].name, '账号 Flash')
  assert.equal(account[0].id, 'deepseek-flash')

  const third = await llm.listModels('third-party')
  assert.equal(third, llm.models['third-party'], 'third-party array is returned as-is')
  assert.equal(third[0].name, 'DeepSeek-V4.1-Flash')
  assert.deepEqual(llm.calls, ['deepseek-official', 'deepseek-account', 'third-party'])

  h.dispose()
  assert.equal(Object.hasOwn(llm, 'listModels'), false)
  assert.equal(llm.listModels, pristine)
  assert.equal((await llm.listModels('deepseek-official'))[0].name, 'DeepSeek-V4.1-Flash')
})

test('a foreign listModels wrapper is detected, reported and never replaced or stacked', async () => {
  const llm = new FakeLlm()
  let otherCalls = 0
  const other = async function foreignWrapper(provider) {
    otherCalls += 1
    return [{ provider, id: 'deepseek-flash', name: `Other ${provider}` }]
  }
  llm.listModels = other
  const h = makeHarness(llm)
  apply(h.ctx, liveConfig({ aliases: { 'deepseek-official/deepseek-flash': 'Mine' } }).config)
  assert.equal(llm.listModels, other)
  assert.equal(h.warnings.length, 1)
  assert.match(h.warnings[0], /另一个插件/)
  assert.match(h.warnings[0], /listModels/)
  assert.equal(h.configureCalls.length, 0)

  const out = await llm.listModels('deepseek-official')
  assert.equal(out[0].name, 'Other deepseek-official')
  assert.equal(otherCalls, 1)

  h.dispose()
  assert.equal(llm.listModels, other, 'disposing our skipped activation leaves the other wrapper')
  await llm.listModels('deepseek-official')
  assert.equal(otherCalls, 2)
})

test('a duplicate activation of this plugin does not stack on itself', async () => {
  const llm = new FakeLlm()
  const live = liveConfig({ aliases: { 'deepseek-official/deepseek-flash': 'Mine' } })
  const first = makeHarness(llm)
  apply(first.ctx, live.config)
  const firstWrapper = llm.listModels
  const second = makeHarness(llm)
  apply(second.ctx, live.config)
  assert.equal(llm.listModels, firstWrapper)
  assert.match(second.warnings[0], /重复加载|已经存在/)
  assert.equal(llm.calls.length, 0)
  assert.equal((await llm.listModels('deepseek-official'))[0].name, 'Mine')
  assert.equal(llm.calls.length, 1)

  second.dispose()
  assert.equal(llm.listModels, firstWrapper, 'the skipped duplicate must not delete the live wrapper')
  first.dispose()
  assert.equal(Object.hasOwn(llm, 'listModels'), false)
  assert.equal((await llm.listModels('deepseek-official'))[0].name, 'DeepSeek-V4.1-Flash')
})

test('live config is read on every call and a volatile update announces both official providers', async () => {
  const llm = new FakeLlm()
  const live = liveConfig({ aliases: { 'deepseek-official/deepseek-flash': 'A' } })
  const h = makeHarness(llm)
  apply(h.ctx, live.config)
  assert.equal((await llm.listModels('deepseek-official'))[0].name, 'A')

  live.set({ aliases: { 'deepseek-official/deepseek-flash': 'B' } })
  assert.equal((await llm.listModels('deepseek-official'))[0].name, 'B')

  h.fire('loader/volatile-update', [['aliases']])
  assert.deepEqual(h.emitted, [
    ['llm/models-updated', 'deepseek-official'],
    ['llm/models-updated', 'deepseek-account'],
  ])

  h.fire('loader/volatile-update', [['unrelated']])
  assert.equal(h.emitted.length, 2, 'an unchanged signature does not broadcast again')

  live.set({ aliases: { 'deepseek-official/deepseek-flash': 'Too long for two' }, maxLength: 2 })
  assert.equal((await llm.listModels('deepseek-official'))[0].name, 'DeepSeek-V4.1-Flash')
  h.fire('loader/volatile-update', [['aliases'], ['maxLength']])
  assert.equal(h.emitted.length, 4)

  live.set({ aliases: { 'deepseek-official/deepseek-flash': 'bad\nname' }, maxLength: 80 })
  assert.equal((await llm.listModels('deepseek-official'))[0].name, 'DeepSeek-V4.1-Flash')
  h.dispose()
})

test('a wrapper stacked after ours stops applying aliases once this plugin is disposed', async () => {
  const llm = new FakeLlm()
  const live = liveConfig({ aliases: { 'deepseek-official/deepseek-flash': 'Alias' } })
  const h = makeHarness(llm)
  apply(h.ctx, live.config)
  const ours = llm.listModels
  const foreign = async function foreign(provider) {
    const models = await ours(provider)
    return models.map((model) => ({ ...model, name: `${model.name} [foreign]` }))
  }
  llm.listModels = foreign
  assert.equal((await llm.listModels('deepseek-official'))[0].name, 'Alias [foreign]')

  h.dispose()
  assert.equal(llm.listModels, foreign, 'the upper wrapper itself is left in place')
  const after = await llm.listModels('deepseek-official')
  assert.equal(after[0].name, 'DeepSeek-V4.1-Flash [foreign]', 'our alias logic must be off after disposal')
  assert.match(after[0].name, /^DeepSeek-V4\.1-Flash/, 'the official name is visible again')
  assert.ok(h.warnings.some((line) => /包装层/.test(line)), 'the still-stacked upper wrapper is reported')
})

test('a throwing listener on the first provider does not stop the second provider broadcast', async () => {
  const llm = new FakeLlm()
  const live = liveConfig({ aliases: {} })
  const h = makeHarness(llm)
  apply(h.ctx, live.config)
  let calls = 0
  const originalEmit = h.ctx.emit
  h.ctx.emit = (event, ...args) => {
    calls += 1
    if (calls === 1) throw new Error('listener failed')
    originalEmit(event, ...args)
  }
  live.set({ aliases: { 'deepseek-official/deepseek-flash': 'X' } })
  h.fire('loader/volatile-update', [['aliases']])
  assert.equal(calls, 2)
  assert.deepEqual(h.emitted, [['llm/models-updated', 'deepseek-account']])
  assert.ok(h.warnings.some((line) => /deepseek-official/.test(line) && /listener failed/.test(line)))
  h.dispose()
})

test('aliases still work from a plain non-volatile config object', async () => {
  const llm = new FakeLlm()
  const h = makeHarness(llm)
  apply(h.ctx, { aliases: { 'deepseek-account/deepseek-flash': 'Plain' } })
  assert.equal((await llm.listModels('deepseek-account'))[0].name, 'Plain')
  assert.equal((await llm.listModels('deepseek-official'))[0].name, 'DeepSeek-V4.1-Flash')
  h.dispose()
})

test('failures from the original adapter propagate unchanged', async () => {
  class BrokenLlm extends FakeLlm {
    async listModels() { throw new Error('adapter exploded') }
  }
  const llm = new BrokenLlm()
  const h = makeHarness(llm)
  apply(h.ctx, liveConfig({ aliases: { 'deepseek-official/deepseek-flash': 'Mine' } }).config)
  assert.equal(Object.hasOwn(llm, 'listModels'), true, 'the wrapper was installed over a prototype method')
  await assert.rejects(() => llm.listModels('deepseek-official'), /adapter exploded/)
  h.dispose()
  assert.equal(Object.hasOwn(llm, 'listModels'), false)
})

test('the generated settings form is switched off for this entry', () => {
  const llm = new FakeLlm()
  const fiber = { name: 'owner-fiber' }
  const h = makeHarness(llm, { settings: true, fiber })
  apply(h.ctx, liveConfig({}).config)
  assert.equal(h.configureCalls.length, 1)
  assert.deepEqual(h.configureCalls[0].policy, { auto: false })
  assert.equal(h.configureCalls[0].owner, fiber)
  h.dispose()
})
