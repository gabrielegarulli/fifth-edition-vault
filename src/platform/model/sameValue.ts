// Whether two JSON-shaped values hold the same thing.

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Structural equality over JSON-shaped values, key order ignored. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameValue(v, b[i]))
  }
  if (!isRecord(a) || !isRecord(b)) return false
  const keys = Object.keys(a).filter(k => a[k] !== undefined)
  const other = Object.keys(b).filter(k => b[k] !== undefined)
  return keys.length === other.length && keys.every(k => sameValue(a[k], b[k]))
}
