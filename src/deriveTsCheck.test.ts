import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * **Every non-test `.js` module under `src/` starts with `// @ts-check`** (MYDND-317).
 *
 * `tsconfig.json` keeps `checkJs: false` so `*.test.js` suites stay unchecked,
 * which makes `// @ts-check` on line 1 each module's own switch into strict
 * typechecking. Without a guard, a newly added module silently escapes `tsc`
 * and returns `any` to TypeScript callers.
 *
 * It walked `src/derive/` alone until MYDND-391 moved the book's rules out of
 * it, still JavaScript, into `src/crafting/model/rules/` and
 * `src/harvesting/model/rules/`. So it walks all of `src/`. It names only
 * derive's folder as a floor, because the public repository runs this suite
 * too and has no private domain.
 */
const root = path.resolve(__dirname, '..')
const srcDir = path.join(root, 'src')

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return walk(full)
    return entry.name.endsWith('.js') && !entry.name.endsWith('.test.js') ? [full] : []
  })

/** Whether `text` opens on line 1 with `// @ts-check`. */
const hasTsCheck = (text: string) => /^\/\/\s*@ts-check\b/.test(text)

const relative = (file: string) => path.relative(root, file).replaceAll('\\', '/')

function uncheckedModules(dir: string): string[] {
  return walk(dir)
    .filter(file => !hasTsCheck(fs.readFileSync(file, 'utf8')))
    .map(relative)
    .sort()
}

describe('src/ @ts-check coverage', () => {
  it('every non-test .js module in src/ opens with // @ts-check', () => {
    const modules = walk(srcDir).map(relative)
    expect(modules.some(m => m.startsWith('src/derive/'))).toBe(true)
    expect(uncheckedModules(srcDir)).toEqual([])
  })

  it('recognises // @ts-check on line 1 and rejects missing or late directives', () => {
    expect(hasTsCheck('// @ts-check\nexport const x = 1\n')).toBe(true)
    expect(hasTsCheck('//@ts-check\nexport const x = 1\n')).toBe(true)
    expect(hasTsCheck('\n// @ts-check\nexport const x = 1\n')).toBe(false)
    expect(hasTsCheck('export const x = 1\n// @ts-check\n')).toBe(false)
    expect(hasTsCheck('// comment\n// @ts-check\n')).toBe(false)
  })
})
