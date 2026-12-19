import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_MAX_LENGTH,
  MAX_MAX_LENGTH,
  MIN_MAX_LENGTH,
  OFFICIAL_PROVIDERS,
  aliasKey,
  applyAliasesToModels,
  buildAliasIndex,
  isOfficialProvider,
  normalizeAlias,
  parseAliasKey,
  resolveMaxLength,
} from '../lib/alias-core.js'

test('only the two official routes are whitelisted', () => {
  assert.deepEqual([...OFFICIAL_PROVIDERS], ['deepseek-official', 'deepseek-account'])
  assert.equal(isOfficialProvider('deepseek-official'), true)
  assert.equal(isOfficialProvider('deepseek-account'), true)
  assert.equal(isOfficialProvider('third-party'), false)
  assert.equal(isOfficialProvider('deepseek-official '), false)
  assert.equal(isOfficialProvider(undefined), false)
  assert.equal(isOfficialProvider(42), false)
})

test('alias keys split at the first slash and reject malformed keys', () => {
  assert.deepEqual(parseAliasKey('deepseek-official/deepseek-flash'), {
    provider: 'deepseek-official',
    modelId: 'deepseek-flash',
  })
  assert.deepEqual(parseAliasKey('deepseek-account/vendor/model'), {
    provider: 'deepseek-account',
    modelId: 'vendor/model',
  })
  for (const bad of ['', 'deepseek-flash', '/deepseek-flash', 'deepseek-official/', null, undefined, 7]) {
    assert.equal(parseAliasKey(bad), null)
  }
  assert.equal(aliasKey('deepseek-account', 'deepseek-v4-pro'), 'deepseek-account/deepseek-v4-pro')
})

test('normalizeAlias trims and treats blank text as removal', () => {
  assert.deepEqual(normalizeAlias('DeepSeek-V4.1-疾风骤雨·Ⅰ'), { ok: true, alias: 'DeepSeek-V4.1-疾风骤雨·Ⅰ' })
  assert.deepEqual(normalizeAlias('   DeepSeek   '), { ok: true, alias: 'DeepSeek' })
  assert.deepEqual(normalizeAlias('\u3000 名前 \u00a0'), { ok: true, alias: '名前' })
  assert.deepEqual(normalizeAlias(''), { ok: true, alias: null })
  assert.deepEqual(normalizeAlias('   \t\n  '), { ok: true, alias: null })
  assert.deepEqual(normalizeAlias(0), { ok: false, code: 'type' })
})

test('normalizeAlias accepts many scripts, punctuation, Roman numerals and emoji', () => {
  for (const sample of [
    'DeepSeek-V4.1-疾风骤雨·Ⅰ',
    '日本語のモデル・Ⅱ',
    '模型 Ⅲ — “引号” (v2.0)!',
    '🐟🐟 🎣',
    '👨‍👩‍👧‍👦 家族',
    'Ångström_ñ_ß',
    'مرحبا',
  ]) {
    const result = normalizeAlias(sample)
    assert.equal(result.ok, true, sample)
    assert.equal(result.alias, sample)
  }
})

test('length is counted in Unicode code points, with an 80 default and configurable limit', () => {
  assert.equal(DEFAULT_MAX_LENGTH, 80)
  assert.deepEqual(normalizeAlias('a'.repeat(80)), { ok: true, alias: 'a'.repeat(80) })
  assert.deepEqual(normalizeAlias('a'.repeat(81)), { ok: false, code: 'too-long', limit: 80 })

  // Each emoji is one code point, two UTF-16 code units: 80 emoji are legal.
  const eightyFish = '🐟'.repeat(80)
  assert.equal(eightyFish.length, 160)
  assert.deepEqual(normalizeAlias(eightyFish), { ok: true, alias: eightyFish })
  assert.deepEqual(normalizeAlias('🐟'.repeat(80) + '!'), { ok: false, code: 'too-long', limit: 80 })

  assert.deepEqual(normalizeAlias('12345', 5), { ok: true, alias: '12345' })
  assert.deepEqual(normalizeAlias('123456', 5), { ok: false, code: 'too-long', limit: 5 })

  assert.equal(MIN_MAX_LENGTH, 1)
  assert.equal(MAX_MAX_LENGTH, 200)
  assert.equal(resolveMaxLength(0), 1)
  assert.equal(resolveMaxLength(-9), 1)
  assert.equal(resolveMaxLength(999), 200)
  assert.equal(resolveMaxLength(12.9), 12)
  assert.equal(resolveMaxLength('12'), 80)
  assert.equal(resolveMaxLength(undefined), 80)
})

test('control characters, line breaks and bidi controls are refused', () => {
  for (const bad of [
    'two\nlines',
    'carriage\rreturn',
    'tab\tinside',
    'nul\u0000inside',
    'c1\u0085inside',
    'del\u007Finside',
    'line\u2028separator',
    'para\u2029separator',
    'bidi\u202Eoverride',
    'bidi\u202Aembedding',
    'iso\u2066late',
    'iso\u2069late',
  ]) {
    assert.deepEqual(normalizeAlias(bad), { ok: false, code: 'control' }, JSON.stringify(bad))
  }
  // Normal spaces inside the name are fine, and surrounding whitespace is trimmed first.
  assert.deepEqual(normalizeAlias('  DeepSeek  V4.1  '), { ok: true, alias: 'DeepSeek  V4.1' })
})

test('buildAliasIndex keeps only valid aliases for official providers', () => {
  const index = buildAliasIndex({
    'deepseek-official/deepseek-flash': '  DeepSeek-V4.1-疾风骤雨·Ⅰ  ',
    'deepseek-account/deepseek-flash': '账号 Flash',
    'third-party/deepseek-flash': '第三方不该生效',
    'deepseek-official/deepseek-v4-pro': '   ',
    'deepseek-official/another': 'bad\nname',
    'deepseek-official/too-long': 'a'.repeat(81),
    'broken-key': 'x',
    'deepseek-official/empty-model': '',
    'deepseek-official/not-a-string': 42,
  })
  assert.deepEqual([...index.entries()], [
    ['deepseek-official/deepseek-flash', 'DeepSeek-V4.1-疾风骤雨·Ⅰ'],
    ['deepseek-account/deepseek-flash', '账号 Flash'],
  ])
  assert.equal(buildAliasIndex(null).size, 0)
  assert.equal(buildAliasIndex([]).size, 0)
  assert.equal(buildAliasIndex('nope').size, 0)

  const short = buildAliasIndex({ 'deepseek-official/a': '12345', 'deepseek-official/b': '123456', 'deepseek-official/c': 'ok' }, 5)
  assert.deepEqual([...short.keys()], ['deepseek-official/a', 'deepseek-official/c'])
})

test('applyAliasesToModels only renames official models and never mutates the catalog', () => {
  const official = [
    { provider: 'deepseek-official', id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', description: 'd', inputModalities: ['text', 'image'], badge: { text: 'New', tone: 'info' } },
    { provider: 'deepseek-official', id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
  ]
  const account = [
    { provider: 'deepseek-account', id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' },
  ]
  const thirdParty = [
    { provider: 'third-party', id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' },
  ]
  const snapshot = structuredClone(official)
  const index = buildAliasIndex({
    'deepseek-official/deepseek-flash': 'DeepSeek-V4.1-疾风骤雨·Ⅰ',
    'deepseek-account/deepseek-flash': '账号 Flash',
    'third-party/deepseek-flash': '第三方不该生效',
  })

  const renamed = applyAliasesToModels(official, 'deepseek-official', index)
  assert.notEqual(renamed, official)
  assert.equal(renamed[0].name, 'DeepSeek-V4.1-疾风骤雨·Ⅰ')
  assert.equal(renamed[0].id, 'deepseek-flash')
  assert.equal(renamed[0].provider, 'deepseek-official')
  assert.equal(renamed[0].description, 'd')
  assert.deepEqual(renamed[0].inputModalities, ['text', 'image'])
  assert.deepEqual(renamed[0].badge, { text: 'New', tone: 'info' })
  assert.equal(renamed[1], official[1], 'unmatched model keeps its identity')
  assert.deepEqual(official, snapshot, 'source catalog untouched')
  assert.deepEqual(official[0].inputModalities, ['text', 'image'])

  const accountOut = applyAliasesToModels(account, 'deepseek-account', index)
  assert.equal(accountOut[0].name, '账号 Flash')
  assert.equal(accountOut[0].provider, 'deepseek-account')
  assert.equal(accountOut[0].id, 'deepseek-flash')

  const thirdOut = applyAliasesToModels(thirdParty, 'third-party', index)
  assert.equal(thirdOut, thirdParty, 'third-party returns the identical array')
  assert.equal(thirdOut[0].name, 'DeepSeek-V4.1-Flash')

  assert.equal(applyAliasesToModels(official, 'deepseek-official', buildAliasIndex({})), official)

  const sameName = applyAliasesToModels(official, 'deepseek-official', buildAliasIndex({
    'deepseek-official/deepseek-v4-pro': 'DeepSeek-V4-Pro',
  }))
  assert.equal(sameName, official)
})
