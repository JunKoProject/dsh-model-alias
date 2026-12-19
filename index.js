/**
 * Host half of dsh-model-alias.
 *
 * Wraps `ctx.llm.listModels()` for display names only. Official DeepSeek
 * providers are the only routes touched; every other provider gets the
 * original function's result unchanged. The wrapper is an own property of the
 * live `llm` service instance and is removed again when this plugin unloads.
 */
import z from '@deepseek-ai/schemastery'
import {
  DEFAULT_MAX_LENGTH,
  MAX_MAX_LENGTH,
  MIN_MAX_LENGTH,
  OFFICIAL_PROVIDERS,
  applyAliasesToModels,
  buildAliasIndex,
  resolveMaxLength,
} from './lib/alias-core.js'

export const inject = ['llm']

/** Only these two fields are written through the Settings UI. */
export const Config = z.object({
  aliases: z.dict(z.string()).default({}).volatile(),
  maxLength: z.natural().min(MIN_MAX_LENGTH).max(MAX_MAX_LENGTH).default(DEFAULT_MAX_LENGTH).volatile(),
})

/** Marks our wrapper so a duplicate activation does not stack on itself. */
const WRAPPER_MARK = Symbol.for('dsh-model-alias.listModels')
/** Cordis' symbol for the raw object behind a traceable service proxy. */
const CORDIS_ORIGINAL = Symbol.for('cordis.original')

/**
 * @param {any} ctx
 * @param {string} message
 */
function warn(ctx, message) {
  const line = `[dsh-model-alias] ${message}`
  try {
    if (ctx.logger !== undefined && typeof ctx.logger.warn === 'function') ctx.logger.warn(line)
    else console.warn(line)
  } catch {
    /* Diagnostics must never take model listing down. */
  }
}

/**
 * Read the live volatile config references, tolerating plain values in tests
 * and odd hand-edited YAML.
 * @param {any} config
 * @returns {{ aliases: Record<string, unknown>, maxLength: number }}
 */
function readConfig(config) {
  const rawAliases = config !== null && config !== undefined && typeof config.aliases?.get === 'function'
    ? config.aliases.get()
    : config?.aliases
  const rawMax = config !== null && config !== undefined && typeof config.maxLength?.get === 'function'
    ? config.maxLength.get()
    : config?.maxLength
  const aliases = rawAliases !== null && typeof rawAliases === 'object' && !Array.isArray(rawAliases)
    ? rawAliases
    : {}
  return { aliases, maxLength: resolveMaxLength(rawMax) }
}

/**
 * @param {{ aliases: Record<string, unknown>, maxLength: number }} value
 * @returns {string}
 */
function signature(value) {
  try {
    return JSON.stringify([value.aliases, value.maxLength])
  } catch {
    return ''
  }
}

/**
 * Wrap `llm.listModels()` for the lifetime of this plugin.
 * @param {any} ctx
 * @param {any} config validated Config from Cordis
 */
export function apply(ctx, config) {
  // We ship our own panel at the bottom of the Models page; no generated form.
  try {
    if (typeof ctx.inject === 'function') {
      ctx.inject(['settings'], (child) => {
        child.effect(() => child.settings.configure({ auto: false }, ctx.fiber))
      })
    }
  } catch {
    /* Settings is optional for the wrapper itself. */
  }

  /** @type {{ raw: any, original: Function, wrapped: Function } | null} */
  let installed = null

  ctx.effect(() => {
    let llm
    try {
      llm = ctx.llm
    } catch (error) {
      warn(ctx, `无法访问 llm 服务，别名功能未启用：${error instanceof Error ? error.message : String(error)}`)
      return
    }
    const raw = llm !== null && typeof llm === 'object' && llm[CORDIS_ORIGINAL] !== undefined
      ? llm[CORDIS_ORIGINAL]
      : llm
    if (raw === null || raw === undefined || typeof raw.listModels !== 'function') {
      warn(ctx, 'llm.listModels 不存在，别名功能未启用。')
      return
    }
    const existing = Object.getOwnPropertyDescriptor(raw, 'listModels')
    if (existing !== undefined) {
      if (existing.value !== undefined && existing.value[WRAPPER_MARK] === true) {
        warn(ctx, '检测到 dsh-model-alias 的包装已经存在（重复加载），本次不叠加。')
      } else {
        warn(ctx, '检测到另一个插件已经包装了 llm.listModels，为避免叠加冲突，本插件的别名未启用。请停用其中一个包装插件后重新加载。')
      }
      return
    }

    const original = raw.listModels
    const wrapped = async function dshModelAliasListModels(provider) {
      const models = await original.call(raw, provider)
      // Deactivated while another wrapper stacked above us still calls through:
      // pass the original catalog through unchanged.
      if (installed === null || installed.wrapped !== wrapped) return models
      try {
        const { aliases, maxLength } = readConfig(config)
        const index = buildAliasIndex(aliases, maxLength)
        return applyAliasesToModels(models, provider, index)
      } catch (error) {
        // A malformed config entry must never break the model catalog.
        warn(ctx, `应用显示名失败，本次返回官方目录：${error instanceof Error ? error.message : String(error)}`)
        return models
      }
    }
    Object.defineProperty(wrapped, WRAPPER_MARK, { value: true })
    raw.listModels = wrapped
    installed = { raw, original, wrapped }
    return () => {
      const current = installed
      // Logical deactivation comes first, so a later wrapper that kept a
      // reference to ours cannot keep applying aliases after we unload.
      installed = null
      if (current === null) return
      if (current.raw.listModels === current.wrapped) {
        try {
          delete current.raw.listModels
        } catch {
          /* Best-effort restore. */
        }
      } else if (Object.prototype.hasOwnProperty.call(current.raw, 'listModels')) {
        warn(ctx, '另一个包装层在本插件之后接管了 llm.listModels；本插件已停用别名逻辑，但上层包装仍在。请同时停用上层插件的包装，或重新加载 DSH。')
      }
    }
  }, 'dsh-model-alias: wrap llm.listModels')

  let last = signature(readConfig(config))
  ctx.on('loader/volatile-update', () => {
    try {
      const current = readConfig(config)
      const next = signature(current)
      if (next === last) return
      last = next
      if (installed === null) return
      for (const provider of OFFICIAL_PROVIDERS) {
        try {
          ctx.emit('llm/models-updated', provider)
        } catch (error) {
          // One broken listener must not stop the other provider's broadcast.
          warn(ctx, `广播模型更新失败（${provider}）：${error instanceof Error ? error.message : String(error)}`)
        }
      }
    } catch (error) {
      warn(ctx, `广播模型更新失败：${error instanceof Error ? error.message : String(error)}`)
    }
  })
}
