import path from 'node:path'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

/**
 * **`src/derive/` imports only `src/derive/`** (MYDND-383).
 *
 * The rules library is pure and the bottom of the domain order, which until
 * MYDND-383 was a convention: `domains/order` ran on `.ts`/`.tsx` only, so a
 * derive module could import `../platform`, `obsidian` or a package and lint
 * passed. These cases lint a planted file at a path under `src/derive/` with
 * the repository's own `eslint.config.mjs`, so they hold the config's glob as
 * well as the rule: dropping `src/derive/**\/*.js` from the domain block fails
 * them, as does dropping the rule's derive check.
 */
const root = path.resolve(__dirname, '..')
const eslint = new ESLint({ cwd: root })

async function fenceMessages(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) })
  return result.messages.filter(m => m.ruleId === 'domains/order').map(m => m.message)
}

const PLANTED = 'src/derive/__fence_probe__.js'

describe('src/derive/ imports only itself', () => {
  it.each([
    ['another domain, relative', "import { slugify } from '../platform/index.ts'\nexport const a = slugify"],
    ['obsidian', "import { Notice } from 'obsidian'\nexport const a = Notice"],
    ['React', "import { useState } from 'react'\nexport const a = useState"],
    ['a package', "import YAML from 'yaml'\nexport const a = YAML"],
    ['a folder outside the domains', "import { x } from '../__verify__/helpers.ts'\nexport const a = x"],
    ['a dynamic import of another domain', "export const a = () => import('../compendium/index.ts')"],
    ['a re-export of another domain', "export { slugify } from '../platform/index.ts'"],
  ])('refuses %s', async (_what, code) => {
    const messages = await fenceMessages(PLANTED, code)
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain('src/derive/ is the rules library')
  }, 30_000)

  it('refuses it from a module in a sub-folder too', async () => {
    const messages = await fenceMessages('src/derive/effects/__fence_probe__.js', "import { x } from '../../platform/index.ts'\nexport const a = x")
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain('src/derive/ is the rules library')
  }, 30_000)

  it('lets a module import derive, relatively or through the alias', async () => {
    const code = [
      "import { abilityMod } from './dnd5e.js'",
      "import { describeEffect } from './effects/describe.js'",
      "import { xpForLevel } from '@vault/derive/xpTable.js'",
      'export const a = [abilityMod, describeEffect, xpForLevel]',
    ].join('\n')
    expect(await fenceMessages(PLANTED, code)).toEqual([])
  }, 30_000)

  it("leaves derive's own tests alone: they read node:fs and fixtures", async () => {
    const code = "import fs from 'node:fs'\nimport { x } from '../platform/index.ts'\nexport const a = [fs, x]"
    expect(await fenceMessages('src/derive/__fence_probe__.test.js', code)).toEqual([])
  }, 30_000)

  it('leaves the other domains as they were: any of them may read derive', async () => {
    const code = "import { xpForLevel } from '@vault/derive/xpTable.js'\nexport const a = xpForLevel"
    expect(await fenceMessages('src/platform/model/__fence_probe__.ts', code)).toEqual([])
  }, 30_000)
})
