import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * **No write reads a fence with a reader's parser** (ADR 0003 rule 2, MYDND-369).
 *
 * Each fence has a lenient parser for the readers, which reads a block it
 * cannot parse as empty, and a strict `*ForWrite` one for the stores, which
 * throws. A write that used the lenient one would save the empty value over
 * the block: a bare `-` in a bag lost every item that way. This makes the rule
 * structural, as `StateVault` makes "one mutation is one write" structural.
 *
 * It parses every non-test `src/<domain>/store/*.ts` and finds each callback
 * passed as the second argument of a `.write(…)` call, then every function in
 * the same file that callback calls, transitively. None of those may call a
 * name in `LENIENT`. A function whose own name ends in `ForWrite` is the
 * strict variant: it validates first and then hands the text to the lenient
 * parser to build the value, so it is not descended into.
 *
 * It cannot see a call into another file's function (`withAtlasMirror` from
 * `characters.ts`) or a parser reached through a variable. Those are left to
 * review; the names are the ones a store reaches for.
 */

const root = path.resolve(__dirname, '..')

/** The readers' parsers for the fences a store writes back. */
const LENIENT = new Set([
  'extractInventoryFromNote',
  'parseInventory',
  'extractVitalsFromNote',
  'parseVitals',
  'extractEncounterFromNote',
  'parseEncounter',
  'parseEntries',
  'extractEncounterPresetsFromNote',
  'parseEncounterPresets',
])

/**
 * Lenient reads inside a write that never write their result back as the fence.
 * Key: `<file>#<enclosing function>#<parser>`. Each needs its reason.
 */
const DERIVED_ONLY: Record<string, string> = {
  'src/characters/store/atlasMirror.ts#withAtlasMirror#extractVitalsFromNote':
    "Atlas' frontmatter copy of the sheet. A broken fence mirrors as unhurt until it is fixed; the fence itself is untouched.",
  'src/characters/store/atlasMirror.ts#withAtlasMirror#extractInventoryFromNote':
    "Atlas' frontmatter copy of the purse. The same: frontmatter only, rewritten whole on the next write.",
  'src/characters/store/inventory.ts#withSheetProjection#extractVitalsFromNote':
    'Active effects for the projected AC in the charsheet. The vitals fence is not written by this transform.',
}

interface Finding {
  key: string
  where: string
}

const nameOf = (node: ts.Node): string | null => {
  if (ts.isFunctionDeclaration(node) && node.name) return node.name.text
  if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) {
    return node.parent.name.text
  }
  return null
}

const isFunction = (node: ts.Node): node is ts.FunctionLikeDeclaration =>
  ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node)

/** Lenient calls reachable from a `.write(path, fn)` callback in one source file. */
function lenientCallsInWrites(file: string, text: string): Finding[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const named = new Map<string, ts.FunctionLikeDeclaration>()
  const callbacks: ts.Node[] = []

  const index = (node: ts.Node): void => {
    if (isFunction(node)) {
      const name = nameOf(node)
      if (name && !named.has(name)) named.set(name, node)
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'write' &&
      node.arguments.length >= 2 &&
      isFunction(node.arguments[1])
    ) {
      callbacks.push(node.arguments[1])
    }
    ts.forEachChild(node, index)
  }
  index(source)

  const findings: Finding[] = []
  const visited = new Set<ts.Node>()
  const enclosing = (node: ts.Node): string => {
    for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
      if (isFunction(at)) {
        const name = nameOf(at)
        if (name) return name
      }
    }
    return '<callback>'
  }

  const scan = (fn: ts.Node): void => {
    if (visited.has(fn)) return
    visited.add(fn)
    const walk = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const callee = node.expression.text
        if (LENIENT.has(callee)) {
          const { line } = source.getLineAndCharacterOfPosition(node.getStart())
          findings.push({ key: `${file}#${enclosing(node)}#${callee}`, where: `${file}:${line + 1}` })
        } else {
          const target = named.get(callee)
          if (target && !callee.endsWith('ForWrite')) scan(target)
        }
      }
      ts.forEachChild(node, walk)
    }
    walk(fn)
  }
  for (const callback of callbacks) scan(callback)
  return findings
}

const storeFiles = (): string[] =>
  fs
    .readdirSync(path.join(root, 'src'), { withFileTypes: true })
    .filter(d => d.isDirectory())
    .flatMap(d => {
      const dir = path.join(root, 'src', d.name, 'store')
      if (!fs.existsSync(dir)) return []
      return fs
        .readdirSync(dir)
        .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'))
        .map(f => `src/${d.name}/store/${f}`)
    })
    .sort()

describe('store writes read fences strictly', () => {
  const files = storeFiles()
  const findings = files.flatMap(file => lenientCallsInWrites(file, fs.readFileSync(path.join(root, file), 'utf8')))

  it('scans the stores that write fences', () => {
    for (const store of [
      'src/characters/store/inventory.ts',
      'src/characters/store/vitals.ts',
      'src/characters/store/characters.ts',
      'src/gm/store/encounter.ts',
      'src/campaign/store/activity.ts',
    ]) {
      expect(files).toContain(store)
    }
  })

  it('no write calls a reader’s parser, except the derived-only reads named here', () => {
    const unexpected = findings.filter(f => !(f.key in DERIVED_ONLY)).map(f => `${f.where} ${f.key}`)
    expect(unexpected).toEqual([])
  })

  it('every derived-only exemption still matches a call', () => {
    const seen = new Set(findings.map(f => f.key))
    expect(Object.keys(DERIVED_ONLY).filter(key => !seen.has(key))).toEqual([])
  })
})

describe('lenientCallsInWrites', () => {
  it('finds a lenient call in a callback, and through a same-file helper', () => {
    const text = [
      'function helper(md: string) { return extractInventoryFromNote(md) }',
      'const strictForWrite = (md: string) => parseInventory(md)',
      'export async function a(vault: any) {',
      '  await vault.write("p", (md: string) => helper(md))',
      '  await vault.write("p", (md: string) => { strictForWrite(md); return parseEntries(md) })',
      '  await vault.read("p").then((md: string) => parseVitals(md))',
      '}',
    ].join('\n')
    expect(lenientCallsInWrites('x.ts', text).map(f => f.key)).toEqual(['x.ts#helper#extractInventoryFromNote', 'x.ts#a#parseEntries'])
  })
})
