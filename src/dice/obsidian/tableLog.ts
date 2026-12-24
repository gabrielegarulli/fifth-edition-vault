// What players roll in Atlas Online itself, written to the session log
// (MYDND-435).

import { Notice, type App, type Plugin } from 'obsidian'

import { rollActivity } from '../model/rollLog'
import { tableRoll } from '../model/tableRoll'
import { noteName, resolveTableChat, statblockOfToken, type TableChat, type TableEntry } from './atlas'
import { reasonOf, reported } from '../../platform'

export interface TableLogHost {
  append: (campaign: string, line: ReturnType<typeof rollActivity>) => Promise<unknown>
  /** The campaign in play. With none there is no log, as for a roll made here. */
  campaign: () => string | null
}

/**
 * Listens to the table's log for as long as the plugin runs, through Atlas's
 * own door for other plugins. It asks no server anything, and hears nothing
 * where no table runs.
 *
 * **Atlas may load after this, and may be reloaded under it** (it updates
 * itself), and each time its log is a new object. So the listener is put on
 * whichever is there whenever the workspace changes, which opening the map does.
 */
export function registerTableLog(plugin: Pick<Plugin, 'app' | 'registerEvent' | 'register'>, host: TableLogHost): void {
  const { app } = plugin
  /** An entry comes again when it is edited or reacted to. */
  const seen = new Set<string>()
  let attached: { chat: TableChat; stop: () => void } | null = null

  const heard = (entry: TableEntry): void => {
    if (seen.has(entry.id)) return
    const roll = tableRoll(entry, characterOf(app, entry), typeof entry.at === 'number' ? entry.at : Date.now())
    if (!roll) return
    seen.add(entry.id)
    const campaign = host.campaign()
    if (!campaign) return
    host.append(campaign, rollActivity(roll)).catch((error: unknown) => {
      new Notice(reported('E5KGBS', `Could not write a roll from the table to the session log: ${reasonOf(error)}`, error))
    })
  }

  const attach = (): void => {
    const chat = resolveTableChat(app)
    if (chat === (attached?.chat ?? null)) return
    attached?.stop()
    attached = chat && { chat, stop: chat.onEntry(heard) }
  }

  app.workspace.onLayoutReady(attach)
  plugin.registerEvent(app.workspace.on('layout-change', attach))
  plugin.register(() => attached?.stop())
}

/**
 * Who rolled: the character behind the token the GM's log names, else the
 * token's own name, else nobody, and then the player's name is used.
 */
function characterOf(app: App, entry: TableEntry): string | null {
  const token = entry.face?.name ?? entry.speaker?.name
  if (!token) return null
  const path = statblockOfToken(app, token)
  return (path && noteName(app, path)) ?? token
}
