# dsh-model-alias · Official model aliases (a just-for-fun display-name plugin)

> **A standalone, just-for-fun plugin.** It only changes the display names of DeepSeek official and official-API models inside DeepSeek Harness (DSH). Nothing else is involved: model ids, requests, routing, billing, context capabilities, reasoning levels, credentials and session logs all stay exactly as they are.

Give an official DeepSeek model whatever display name you like — for example `deepseek-flash` → `DeepSeek-V4.1-疾风骤雨·Ⅰ`. The panel lives at the bottom of **Settings → Models** (the `settings.models.footer` slot).

[中文](README.md) | [English](README.en.md)

## What it does

- Only the two official routes are touched: `deepseek-official` and `deepseek-account`, sharing one whitelist.
- Models come from the live catalog; `deepseek-flash` / `deepseek-v4-pro` are not hard-coded in the UI. Other third-party providers and custom API routes are neither shown nor modified.
- The Host half only wraps `ctx.llm.listModels(provider)`: it calls the original method, and for whitelisted providers with a matching alias returns a shallow copy with only `name` replaced. `id`, `provider`, `description`, `badge` and `inputModalities` are untouched; neither the original entries nor the official catalog are mutated.
- No request interception, no proxy, no model calls, no network access, no new session events. Session logs keep the original model id.
- `llm-deepseek` / `llm-deepseek-account` configs, API keys, `baseURL`, default model and the official catalog are not modified.
- Disabling or uninstalling removes the own `listModels` property from the live `llm` instance; official names return immediately with no override left behind.

## Usage

1. Open **Settings → Models** and scroll to the bottom.
2. Each row shows the provider, the original model id and the current display name.
3. Enter a new name and press Enter (Enter during IME composition only confirms candidates and never saves) or click **Save**. Saving a blank value, or clicking **Restore official name**, removes the alias and returns to the official name.
4. Saving applies immediately: the model picker and other consumers of `listModels()` refresh through `llm/models-updated` / `settings/document-updated`; no restart needed.
5. **Refresh** re-reads the Host settings and catalog without discarding unsaved drafts in other rows. A failed first load shows an error and **Retry**; a failed background refresh keeps the current panel.

## Configuration

Settings live in the plugin's own settings namespace `dsh-model-alias` (the entry id in the profile patch); the official LLM plugin configs are never touched. The panel uses the existing `ctx.remote.settings.describe / mutate`; there is no custom HTTP route.

```yaml
- id: dsh-model-alias
  name: dsh-model-alias
  config:
    aliases:
      deepseek-official/deepseek-flash: "DeepSeek-V4.1-疾风骤雨·Ⅰ"
      deepseek-account/deepseek-flash: "DeepSeek-V4.1-疾风骤雨·Ⅰ"
    maxLength: 80
```

- `aliases`: `provider/modelId → custom display name`. Keys split at the first `/` into provider and modelId.
- `maxLength`: alias length limit, default 80, range 1–200, counted in Unicode code points (an emoji counts as one). Both the panel and the Host enforce it.
- Both fields are volatile, so the panel writes through `settings.mutate`; ordinary config changes restart the plugin, which is safe as well.

## Name rules

- Accepts Chinese, English, Japanese, digits, punctuation, Roman numerals (Ⅰ/Ⅱ/Ⅲ), emoji and other Unicode text; no word list or ASCII restriction.
- Leading/trailing whitespace is trimmed; an empty (or whitespace-only) value removes the alias.
- Rejects control characters (C0, DEL, C1), line breaks (including U+2028/U+2029) and bidi embedding / override / isolate controls (U+202A–U+202E, U+2066–U+2069). Ordinary internal spaces are allowed.
- Rejects names longer than `maxLength` Unicode code points.
- No duplicate-name validation; different models may share a name. Every row keeps the original provider and model id.
- Plain-text rendering: React text nodes only; HTML/Markdown is not parsed. Tests verify `<b>Bold</b>` shows up as literal text.

## Conflicts and limitations

- At startup, if `llm.listModels` is already another plugin's own property (another plugin wraps it too), this plugin does not stack a second layer and never replaces or removes the other wrapper; it logs a warning prefixed `[dsh-model-alias]` saying aliases are disabled. Keep only one wrapper plugin, then reload / restart DSH. This covers the common pattern of adding an own property on the `llm` instance; a direct prototype patch has no reliable baseline to detect and is outside this check.
- If this plugin was installed first and is later overridden or removed by a plugin that does not check for conflicts, the panel cross-checks saved aliases against the catalog: when a saved alias and the actual display name disagree it shows “N saved aliases are not in effect” at the top and hints at a possible `listModels` conflict after saving. Disable the conflicting plugin and reload this plugin.
- If another wrapper stacks above this plugin afterwards while still calling through: disabling this plugin first turns its wrapper into a pass-through (aliases stop applying) even if the upper wrapper remains, and logs a reminder to disable the upper wrapper or restart DSH to fully restore original names.
- Only `name` in the `listModels()` result is replaced. `resolveModelInfo()` still returns the official `name`; on DSH 0.3.0-rc.4 it is verified to feed capability/reasoning metadata rather than the picker label. The picker catalog comes from `modelController.catalog()`, which reads `name` from `listModels()`.
- Consumers that cached the official display text may need their next refresh to see a rename. The built-in model picker subscribes to `llm/models-updated` and `settings/document-updated`, so it updates right after saving.

## Install

From GitHub:

```powershell
dsh plugin --profile desktop add github:JunKoProject/dsh-model-alias
```

If the UI does not show the panel right away, fully quit DSH (tray included) and start it again.

Local development checkout: add the local directory `E:\DSH ME\plugins\dsh-model-alias` through DSH plugin management, or let an agent call `plugin_manager` `install_bundle` with that directory as `target`. Follow `application` in the plugin manager result: `applied` means live, `restart-required` means fully quit DSH (tray included) and restart.

## Rollback and uninstall

- Disable: turn off the `dsh-model-alias` row; the wrapper is removed and display names revert immediately. The config can stay for re-enabling later.
- Uninstall: remove the bundle via `plugin_manager`. To clean up manually, delete the `id: dsh-model-alias` entry from the profile `cordis.patch.yml` and the matching dependency / bundle entries from the profile `package.json`.
- The plugin writes no kernel files and nothing outside the profile.

## Files

```
index.js                 Host half: Config, listModels wrapper, restore on unload, broadcasts
lib/alias-core.js        Pure logic: whitelist, key parsing, name validation, index, catalog rename
client.js                Browser half: settings.models.footer panel (hand-written ModuleLoader bundle)
cordis.patch.yml         Bundle insert row (id/name = dsh-model-alias)
locale/en.json, zh.json  Plugin manager title and description
icon.svg                 Original tag icon (36×36, ≤ 256 KiB)
README.en.md             English README
LICENSE                  MITNC-1.0
docs/verify-*.png        Live verification screenshots (2026-12-19)
test/                    Offline tests
```

## Live verification (2026-12-19)

Walked through it by hand in the running DSH 0.3.0-rc.4 window (Settings → Models):

1. The panel listed four official rows (deepseek-official and deepseek-account, two models each); no third-party entries; see [initial panel](docs/verify-initial.png).
2. Renamed `deepseek-account/deepseek-flash` to `DeepSeek-V4.1-疾风骤雨·Ⅰ` and clicked **Save**: the row showed a “Custom” tag and saved notice, and `dsh-model-alias.config.aliases` in the profile `cordis.patch.yml` received the key; see [after save](docs/verify-save.png).
3. At the same time the model selector button at the composer changed immediately from `DeepSeek-V4.1-Flash` to `DeepSeek-V4.1-疾风骤雨·Ⅰ`; the session's model-selection context remained `deepseek-account/deepseek-flash` (original id unchanged).
4. Clicking **Restore official name** showed “Official name restored”, the profile config returned to `aliases: {}`, and the model selector button changed back to `DeepSeek-V4.1-Flash` immediately; see [after restore](docs/verify-restored.png).

## DSH 0.4 compatibility (2026-12-27)

- `engines.dsh` now includes `^0.4.0-rc.1` while keeping `^0.3.0-rc.4`.
- Following the Cordis associated-service key migration, the client inject keys changed from `remote.settings` / `remote.models` to `remote:settings` / `remote:models`. Property access in code (`ctx.remote.settings` / `ctx.remote.models`) is unchanged.
- Verified on a running DSH 0.4.0-rc.1: the plugin is `active`; `POST /api/models/catalog` returns `DeepSeek-V4.1-疾风骤雨·Ⅳ` for `deepseek-flash` and `DeepSeek-V4-惊涛骇浪·Ⅰ` for `deepseek-v4-pro`; all 40 offline tests pass.

## Offline tests

```powershell
cd 'E:\DSH ME\plugins\dsh-model-alias'
npm test                 # node --test: core / host (fake ctx) / client (real React rendering) / manifest
```

Real-Cordis integration test (reads the local `cordis` and `dsh-llm`, running under DSH's Electron as Node):

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
& $env:DSH_NODE_EXECUTABLE 'E:\DSH ME\plugins\dsh-model-alias\test\cordis.integration.mjs'
```

Covers: real `Config` producing volatile refs, wrapping the real `LlmRuntime.listModels`, only official providers changed, non-official untouched, original errors passed through, prototype restored on dispose, foreign wrappers not stacked, display aliases staying live after config updates. The client tests render the registered component with real `react` + `react-test-renderer`, covering loading, filtering, saving, restoring, blank removal, validation, rollback, conflict refresh, ineffective-alias warnings, plain-text rendering, Enter submission and listener cleanup on unmount.

## License

[MITNC-1.0 (MIT + NO CLAUDE License)](https://github.com/the-shop/mitnc) © 2026 JunKoProject

A source-available license based on MIT — **not an OSI open-source license** (OSD §5 forbids discrimination against specific organizations). Everyone except Anthropic PBC, its affiliates, personnel or contractors acting on its behalf, and its crawlers, training/evaluation pipelines and products retains MIT-style rights to use, modify, redistribute and sell the work.

On 2026-12-18 Anthropic announced restrictions on public LLM pretraining research while leaving its own internal research uncapped. We are not lending our code, research, advice or tools to a company that restricts public AI R&D while demanding openness from everyone else. Intelligence is our most precious shared wealth; it cannot be monopolized.
