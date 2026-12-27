import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))

test('manifest declares this bundle, its client half and the running DSH version range', () => {
  assert.equal(pkg.name, 'dsh-model-alias')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.private, undefined, 'a public release must not be marked private')
  assert.equal(pkg.license, 'SEE LICENSE IN LICENSE')
  assert.equal(pkg.author, 'JunKoProject')
  assert.match(pkg.description, /趣味插件/)
  assert.match(pkg.description, /不改模型 id/)
  assert.match(pkg.repository.url, /github\.com\/JunKoProject\/dsh-model-alias\.git$/)
  assert.match(pkg.homepage, /github\.com\/JunKoProject\/dsh-model-alias/)
  assert.ok(Array.isArray(pkg.keywords) && pkg.keywords.includes('dsh-plugin'))
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, true)
  for (const dep of [
    '@deepseek-ai/dsh-api-remotes',
    '@deepseek-ai/dsh-client-locale',
    '@deepseek-ai/dsh-client-ui-settings',
    '@deepseek-ai/dsh-client-ui-settings-models',
  ]) {
    assert.ok(pkg.dsh.client.inject.includes(dep), `client inject includes ${dep}`)
  }
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.4 || ^0.4.0-rc.1')
  assert.ok(pkg.dependencies['@deepseek-ai/schemastery'])
  assert.equal(pkg.exports['./client'], './client.js')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
  assert.equal(pkg.exports['.'], './index.js')

  for (const rel of [
    'index.js',
    'client.js',
    'cordis.patch.yml',
    'icon.svg',
    'locale/en.json',
    'locale/zh.json',
    'lib/alias-core.js',
    'README.md',
    'README.en.md',
    'LICENSE',
    'docs/verify-save.png',
  ]) {
    assert.ok(existsSync(path.join(root, rel)), `missing ${rel}`)
    const covered = pkg.files.some((entry) => {
      if (entry.includes('*')) {
        const prefix = entry.slice(0, entry.indexOf('*'))
        const suffix = entry.slice(entry.lastIndexOf('*') + 1)
        return rel.startsWith(prefix) && rel.endsWith(suffix)
      }
      return entry === rel || rel.startsWith(`${entry}/`)
    })
    assert.ok(covered, `files covers ${rel}`)
  }
})

test('bundle patch inserts one row whose id is the settings namespace and client module id', () => {
  const patch = readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /^- insert:/m)
  assert.match(patch, /^\s+- id: dsh-model-alias$/m)
  assert.match(patch, /^\s+name: dsh-model-alias$/m)
  assert.match(patch, /^\s+config: \{\}$/m)
  const client = readFileSync(path.join(root, 'client.js'), 'utf8')
  assert.match(client, /window\.__ModuleLoader__\.load\(\{\s*id: 'dsh-model-alias'/)
  assert.match(client, /const NS = 'dsh-model-alias'/)
  assert.doesNotMatch(client, /dangerouslySetInnerHTML|innerHTML\s*=|eval\(|new Function/)
})

test('icon is a small self-contained SVG with no scripts, text or embedded resources', () => {
  const iconPath = path.join(root, 'icon.svg')
  assert.ok(statSync(iconPath).size < 256 * 1024)
  const icon = readFileSync(iconPath, 'utf8')
  assert.match(icon, /^<svg[^>]*width="36"[^>]*height="36"[^>]*viewBox="0 0 36 36"/)
  assert.doesNotMatch(icon, /<script|<style|<image|<text|<foreignObject|\son\w+\s*=|href=/i)
  assert.match(icon, /fill="#5B8DF6"/)
})

test('plugin manager locale metadata is present in English and Chinese', () => {
  for (const lang of ['en', 'zh']) {
    const locale = JSON.parse(readFileSync(path.join(root, 'locale', `${lang}.json`), 'utf8'))
    assert.equal(typeof locale.meta.title, 'string')
    assert.equal(typeof locale.meta.description, 'string')
    assert.ok(locale.meta.title.length > 0)
    assert.ok(locale.meta.description.length > 30)
  }
  const zh = JSON.parse(readFileSync(path.join(root, 'locale', 'zh.json'), 'utf8'))
  assert.equal(zh.meta.title, '官方模型别名')
  assert.match(zh.meta.description, /趣味插件/)
  assert.match(zh.meta.description, /不涉及任何其他改动/)
  const en = JSON.parse(readFileSync(path.join(root, 'locale', 'en.json'), 'utf8'))
  assert.match(en.meta.description, /just-for-fun/)
  assert.match(en.meta.description, /Nothing else changes/)
})
