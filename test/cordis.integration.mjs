/**
 * Real-Cordis integration check.
 *
 * Run with the running installation's Electron used as Node:
 *   ELECTRON_RUN_AS_NODE=1 "<DeepSeek Harness.exe>" test/cordis.integration.mjs
 *
 * It proves that the plugin's own Config schema produces live volatile
 * references on Cordis 0.3.0-rc.4's Cordis 4, that the wrapper intercepts
 * calls made through `ctx.llm.listModels`, and that disposal restores the
 * pristine prototype method.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const install = process.env.DSH_INSTALL_DIR
if (!install) {
  console.error('DSH_INSTALL_DIR is not set — run this with Electron-as-Node from a DSH session')
  process.exit(2)
}
const pkgRoot = path.dirname(install)
const imp = (file) => import(pathToFileURL(file).href)
const cordis = await imp(path.join(pkgRoot, 'cordis', 'lib', 'index.js'))
const llmMod = await imp(path.join(pkgRoot, 'dsh-llm', 'lib', 'index.js'))
const plugin = await import(new URL('../index.js', import.meta.url).href)

class FakeAdapter extends llmMod.LlmAdapter {
  providerInfo(provider) {
    return { id: provider, name: `Fake ${provider}` }
  }

  async listModels(provider) {
    return [
      {
        provider,
        id: 'deepseek-flash',
        name: 'DeepSeek-V4.1-Flash',
        description: 'd',
        inputModalities: ['text'],
        badge: { text: 'New', tone: 'info' },
      },
      { provider, id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
    ]
  }
}

// 1. Real Cordis + LlmRuntime: Config → volatile refs → wrapper → restore.
{
  const root = new cordis.Context()
  await root.plugin(llmMod.LlmRuntime)
  root.llm.registerAdapter(['deepseek-official', 'deepseek-account', 'third-party'], new FakeAdapter())
  const raw = root.llm[Symbol.for('cordis.original')] ?? root.llm
  const pristine = Object.getPrototypeOf(raw).listModels
  assert.equal(Object.hasOwn(raw, 'listModels'), false)

  const fiber = await root.plugin(plugin, {
    aliases: {
      'deepseek-official/deepseek-flash': '  DeepSeek-V4.1-疾风骤雨·Ⅰ  ',
      'deepseek-account/deepseek-flash': '账号里的 Flash',
      'third-party/deepseek-flash': '不该生效',
    },
    maxLength: 80,
  })
  assert.ok(Object.hasOwn(raw, 'listModels'), 'wrapper is installed as an own property')
  assert.equal(Object.getPrototypeOf(raw).listModels, pristine, 'prototype method is never patched')

  const official = await root.llm.listModels('deepseek-official')
  assert.equal(official[0].name, 'DeepSeek-V4.1-疾风骤雨·Ⅰ')
  assert.equal(official[0].id, 'deepseek-flash')
  assert.equal(official[0].provider, 'deepseek-official')
  assert.equal(official[0].description, 'd')
  assert.deepEqual(official[0].inputModalities, ['text'])
  assert.deepEqual(official[0].badge, { text: 'New', tone: 'info' })
  assert.equal(official[1].name, 'DeepSeek-V4-Pro')

  const account = await root.llm.listModels('deepseek-account')
  assert.equal(account[0].name, '账号里的 Flash')
  assert.equal(account[0].id, 'deepseek-flash')

  const third = await root.llm.listModels('third-party')
  assert.equal(third[0].name, 'DeepSeek-V4.1-Flash', 'third-party provider is untouched')
  assert.equal(third[1].name, 'DeepSeek-V4-Pro')

  await fiber.dispose()
  assert.equal(Object.hasOwn(raw, 'listModels'), false, 'own wrapper removed on unload')
  assert.equal(raw.listModels, pristine, 'pristine method is visible again')
  const restored = await root.llm.listModels('deepseek-official')
  assert.equal(restored[0].name, 'DeepSeek-V4.1-Flash')
  await root.fiber.dispose()
  console.log('ok 1 — real Cordis Config, wrapping, non-mutation and restore')
}

// 2. A foreign wrapper already on the instance is never replaced.
{
  const root = new cordis.Context()
  await root.plugin(llmMod.LlmRuntime)
  root.llm.registerAdapter(['deepseek-official'], new FakeAdapter())
  const raw = root.llm[Symbol.for('cordis.original')] ?? root.llm
  const foreign = async (provider) => [{ provider, id: 'deepseek-flash', name: `Foreign ${provider}` }]
  raw.listModels = foreign

  const fiber = await root.plugin(plugin, { aliases: { 'deepseek-official/deepseek-flash': 'Mine' }, maxLength: 80 })
  assert.equal(raw.listModels, foreign, 'foreign wrapper left in place')
  assert.equal((await root.llm.listModels('deepseek-official'))[0].name, 'Foreign deepseek-official')
  await fiber.dispose()
  assert.equal(raw.listModels, foreign, 'our skipped activation does not delete the foreign wrapper')
  await root.fiber.dispose()
  console.log('ok 2 — foreign wrapper conflict is not stacked or removed')
}

// 3. Direct fiber.update() keeps the alias map live (restart or in-place both acceptable).
{
  const root = new cordis.Context()
  await root.plugin(llmMod.LlmRuntime)
  root.llm.registerAdapter(['deepseek-official'], new FakeAdapter())
  const fiber = await root.plugin(plugin, { aliases: { 'deepseek-official/deepseek-flash': 'Before' }, maxLength: 80 })
  assert.equal((await root.llm.listModels('deepseek-official'))[0].name, 'Before')
  await fiber.update({ aliases: { 'deepseek-official/deepseek-flash': 'After' }, maxLength: 80 })
  assert.equal((await root.llm.listModels('deepseek-official'))[0].name, 'After')
  await root.fiber.dispose()
  console.log('ok 3 — config update keeps the display alias live')
}

console.log('cordis integration: all checks passed')
