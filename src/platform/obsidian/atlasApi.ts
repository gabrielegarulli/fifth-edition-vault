import type { App } from 'obsidian'

const ATLAS_PLUGIN_ID = 'atlas-vtt'

/**
 * Atlas VTT's public API (https://atlas-vtt.dev/docs/api), or `undefined` with
 * no Atlas running. The one place that finds it (MYDND-513).
 *
 * **Look it up each time it is used, never keep it.** Each load of Atlas makes
 * a new one, and an old one is dead after `atlas-vtt:api-unload`. Only the
 * Update Hub holds one, and it listens for that event.
 *
 * `unknown` on purpose: the caller checks for the calls it needs, by name and
 * not by version, in a small type of its own. Atlas's `atlas-api.d.ts` is
 * AGPL-3.0-only and Fifth Edition Vault is MIT, so nothing of it is copied.
 */
export function atlasApi(app: App): unknown {
  const { plugins } = app as unknown as { plugins?: { plugins?: Record<string, { api?: unknown } | undefined> } }
  return plugins?.plugins?.[ATLAS_PLUGIN_ID]?.api
}
