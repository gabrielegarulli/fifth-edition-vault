import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

import { REPORT_CODE } from './platform/model/reported'

/**
 * **Every failure somebody can see has a report code, and every code names one
 * place** (MYDND-443). A code used twice sends a bug report to the wrong line,
 * one built at runtime cannot be searched for, and a failure without one is
 * back to guessing. None of the three shows until somebody quotes it.
 *
 * Parsed, not matched: a `catch` clause or the callback of a `.catch(…)` must
 * pass its `new Notice(…)` text through `reported`, and any `set…(…)` that
 * hands the caught error to the page too. It cannot see a failure that is
 * returned rather than thrown (`{ error }`), nor one reported by a function the
 * `catch` calls. Those are left to review.
 */

const root = path.resolve(__dirname, '..')
const HELPER = 'src/platform/model/reported.ts'

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return ['__verify__', 'test-support', '__fixtures__'].includes(entry.name) ? [] : walk(full)
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : []
  })

const isReported = (node: ts.Node | undefined): boolean =>
  !!node && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'reported'

const contains = (node: ts.Node, test: (n: ts.Node) => boolean): boolean =>
  test(node) || !!ts.forEachChild(node, child => contains(child, test) || undefined)

/** The codes `text` passes to `reported`, and the failures it shows without one. */
function survey(file: string, text: string) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const at = (node: ts.Node) => `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
  const codes: { at: string; code: string }[] = []
  const bare: string[] = []

  const visit = (node: ts.Node, caught: string | null) => {
    let inside = caught
    if (ts.isCatchClause(node)) inside = node.variableDeclaration?.name.getText() ?? ''
    if (ts.isCallExpression(node)) {
      if (isReported(node)) {
        const code = node.arguments[0]
        codes.push({ at: at(node), code: code && ts.isStringLiteral(code) ? code.text : `not a literal: ${code?.getText()}` })
      }
      if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'catch') {
        visit(node.expression, caught)
        for (const handler of node.arguments) {
          visit(handler, ts.isArrowFunction(handler) || ts.isFunctionExpression(handler) ? (handler.parameters[0]?.name.getText() ?? '') : '')
        }
        return
      }
      if (inside && ts.isIdentifier(node.expression) && /^set[A-Z]/.test(node.expression.text)) {
        const shows = node.arguments.some(arg => contains(arg, n => ts.isIdentifier(n) && n.text === inside))
        if (shows && !node.arguments.some(arg => contains(arg, isReported))) bare.push(at(node))
      }
    }
    if (inside !== null && ts.isNewExpression(node) && node.expression.getText() === 'Notice' && !isReported(node.arguments?.[0])) {
      bare.push(at(node))
    }
    ts.forEachChild(node, child => visit(child, inside))
  }
  visit(source, null)
  return { codes, bare }
}

const found = ['src', 'web']
  .map(folder => path.join(root, folder))
  .filter(folder => fs.existsSync(folder)) // `web/` is not in the public repository.
  .flatMap(walk)
  .map(full => ({ full, file: path.relative(root, full).replaceAll('\\', '/') }))
  .filter(({ file }) => file !== HELPER)
  .map(({ full, file }) => survey(file, fs.readFileSync(full, 'utf8')))
const codes = found.flatMap(f => f.codes)

/** A code nobody uses, for the failure message. */
function freeCode(): string {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
  for (;;) {
    const code = Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('')
    if (REPORT_CODE.test(code) && !codes.some(c => c.code === code)) return code
  }
}

describe('report codes', () => {
  it('are on every failure shown from a catch', () => {
    expect(codes.length).toBeGreaterThan(20)
    expect(found.flatMap(f => f.bare), `wrap the text: reported('${freeCode()}', …, error)`).toEqual([])
  })

  it('are six-character literals', () => {
    const bad = codes.filter(c => !REPORT_CODE.test(c.code)).map(c => `${c.at} ${c.code}`)
    expect(bad, `a free code: ${freeCode()}`).toEqual([])
  })

  it('are used at one place each', () => {
    const twice = codes.filter(c => codes.some(other => other !== c && other.code === c.code)).map(c => `${c.at} ${c.code}`)
    expect(twice, `a free code: ${freeCode()}`).toEqual([])
  })
})

describe('the survey', () => {
  it('sees both kinds of catch, a page alert, and what comes before the catch', () => {
    const { bare } = survey(
      'a.ts',
      [
        'try { go() } catch (e) { new Notice(`no: ${e}`) }',
        'go().catch(() => new Notice("no"))',
        'go().catch((e: unknown) => { setError(String(e)); setBusy(false) })',
        'go().then(() => new Notice("done")).catch(e => new Notice(reported("K7P2QX", "no", e)))',
        'new Notice("fine")',
      ].join('\n'),
    )
    expect(bare).toEqual(['a.ts:1', 'a.ts:2', 'a.ts:3'])
  })
})
