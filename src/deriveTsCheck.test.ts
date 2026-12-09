import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * **Every non-test module under `src/derive/` starts with `// @ts-check`** (MYDND-317).
 *
 * `tsconfig.json` keeps `checkJs: false` so `*.test.js` suites stay unchecked,
 * which makes `// @ts-check` on line 1 each module's own switch into strict
 * typechecking. Without a guard, a newly added module silently escapes `tsc`
 * and returns `any` to TypeScript callers.
 */
const root = path.resolve(__dirname, '..')
const deriveDir = path.join(root, 'src', 'derive')

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return walk(full)
    return entry.name.endsWith('.js') && !entry.name.endsWith('.test.js') ? [full] : []
  })

/** Whether `text` opens on line 1 with `// @ts-check`. */
const hasTsCheck = (text: string) => /^\/\/\s*@ts-check\b/.test(text)

function uncheckedModules(dir: string): string[] {
  return walk(dir)
    .filter(file => !hasTsCheck(fs.readFileSync(file, 'utf8')))
    .map(file => path.relative(root, file).replaceAll('\\', '/'))
    .sort()
}

describe('src/derive/ @ts-check coverage', () => {
  it('every non-test .js module in src/derive/ opens with // @ts-check', () => {
    const modules = walk(deriveDir)
    expect(modules.length).toBeGreaterThan(0)
    expect(uncheckedModules(deriveDir)).toEqual([])
  })

  it('recognises // @ts-check on line 1 and rejects missing or late directives', () => {
    expect(hasTsCheck('// @ts-check\nexport const x = 1\n')).toBe(true)
    expect(hasTsCheck('//@ts-check\nexport const x = 1\n')).toBe(true)
    expect(hasTsCheck('\n// @ts-check\nexport const x = 1\n')).toBe(false)
    expect(hasTsCheck('export const x = 1\n// @ts-check\n')).toBe(false)
    expect(hasTsCheck('// comment\n// @ts-check\n')).toBe(false)
  })
})
