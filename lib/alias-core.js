/**
 * Pure logic for dsh-model-alias.
 *
 * No Cordis, Node or browser imports live here: the Host half wraps
 * `llm.listModels()` with these helpers, and the offline tests exercise the
 * same code. The browser half keeps an equivalent normalizer because a
 * ModuleLoader bundle cannot import this file.
 */

/** Provider routes that are official DeepSeek model sources. */
export const OFFICIAL_PROVIDERS = Object.freeze(['deepseek-official', 'deepseek-account'])

/** Default alias length limit, counted in Unicode code points. */
export const DEFAULT_MAX_LENGTH = 80
export const MIN_MAX_LENGTH = 1
export const MAX_MAX_LENGTH = 200

const OFFICIAL = new Set(OFFICIAL_PROVIDERS)

/**
 * Control characters, line separators and bidi embedding / override /
 * isolate controls. Everything else — letters in any script, punctuation,
 * symbols, emoji — is allowed.
 */
const FORBIDDEN = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/u

/**
 * Whether a provider route is one of the official DeepSeek sources.
 * @param {unknown} provider
 * @returns {boolean}
 */
export function isOfficialProvider(provider) {
  return typeof provider === 'string' && OFFICIAL.has(provider)
}

/**
 * Canonical alias key: `provider/modelId`.
 * @param {string} provider
 * @param {string} modelId
 * @returns {string}
 */
export function aliasKey(provider, modelId) {
  return `${provider}/${modelId}`
}

/**
 * Split an alias key at its first slash. The rest belongs to the model id, so
 * model ids that themselves contain slashes still round-trip.
 * @param {unknown} key
 * @returns {{ provider: string, modelId: string } | null}
 */
export function parseAliasKey(key) {
  if (typeof key !== 'string') return null
  const slash = key.indexOf('/')
  if (slash <= 0 || slash === key.length - 1) return null
  return { provider: key.slice(0, slash), modelId: key.slice(slash + 1) }
}

/**
 * Coerce a configured length limit into the supported integer range.
 * @param {unknown} value
 * @returns {number}
 */
export function resolveMaxLength(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_MAX_LENGTH
  const integer = Math.trunc(value)
  if (integer < MIN_MAX_LENGTH) return MIN_MAX_LENGTH
  if (integer > MAX_MAX_LENGTH) return MAX_MAX_LENGTH
  return integer
}

/**
 * Normalize one user-supplied alias.
 *
 * - leading / trailing whitespace is trimmed;
 * - an empty result means "remove the alias" (`alias: null`);
 * - control characters and line breaks are refused;
 * - the limit is counted in Unicode code points, not UTF-16 code units.
 *
 * @param {unknown} value raw alias text
 * @param {number} [maxLength]
 * @returns {{ ok: true, alias: string | null } | { ok: false, code: 'type' | 'control' | 'too-long', limit?: number }}
 */
export function normalizeAlias(value, maxLength = DEFAULT_MAX_LENGTH) {
  const limit = resolveMaxLength(maxLength)
  if (typeof value !== 'string') return { ok: false, code: 'type' }
  const alias = value.trim()
  if (alias === '') return { ok: true, alias: null }
  if (FORBIDDEN.test(alias)) return { ok: false, code: 'control' }
  if (Array.from(alias).length > limit) return { ok: false, code: 'too-long', limit }
  return { ok: true, alias }
}

/**
 * Build a validated map of `provider/modelId` → alias from raw plugin config.
 * Only official providers with a valid, non-empty alias survive.
 * @param {unknown} aliases raw config value
 * @param {number} [maxLength]
 * @returns {Map<string, string>}
 */
export function buildAliasIndex(aliases, maxLength = DEFAULT_MAX_LENGTH) {
  const index = new Map()
  if (aliases === null || typeof aliases !== 'object' || Array.isArray(aliases)) return index
  const limit = resolveMaxLength(maxLength)
  for (const [key, raw] of Object.entries(aliases)) {
    const parsed = parseAliasKey(key)
    if (parsed === null || !isOfficialProvider(parsed.provider)) continue
    const normalized = normalizeAlias(raw, limit)
    if (!normalized.ok || normalized.alias === null) continue
    index.set(key, normalized.alias)
  }
  return index
}

/**
 * Return the catalog with display names replaced for aliased official models.
 * Never mutates the array or any model object; non-official providers are
 * returned untouched. Other fields (id, provider, description, badge, input
 * modalities, …) ride through unchanged on the shallow copy.
 * @template T extends { id: string, name: string }
 * @param {T[]} models
 * @param {string} provider
 * @param {Map<string, string>} index
 * @returns {T[]}
 */
export function applyAliasesToModels(models, provider, index) {
  if (!isOfficialProvider(provider) || !Array.isArray(models) || index.size === 0) return models
  let changed = false
  const next = models.map((model) => {
    if (model === null || typeof model !== 'object' || typeof model.id !== 'string') return model
    const alias = index.get(aliasKey(provider, model.id))
    if (alias === undefined || alias === model.name) return model
    changed = true
    return { ...model, name: alias }
  })
  return changed ? next : models
}
