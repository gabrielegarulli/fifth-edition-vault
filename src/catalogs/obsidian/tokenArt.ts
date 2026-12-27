// The Bestiary's token art in Obsidian: the art picker, the type tokens, the
// line Atlas VTT reads the art from, and the two ways into Atlas's own import.
import { type App, ItemView, Notice, normalizePath, TFile } from 'obsidian'

import { pickVaultImage } from '../../characters/host'
import { statblockArt } from '../../compendium'
import { createFolderOnDisk, ObsidianStateVault } from '../../platform/host'
import {
  artPath,
  type ArtTarget,
  TOKEN_SIZE,
  type TokenArtHost,
  type TypeArtReport,
  type TypeTokenImages,
  type TypeTokenKey,
  typeTokenKey,
  typeTokenSvg,
} from '../model/tokenArt'
import { completeMonsterImage, setMonsterImage } from '../store/monsterArt'
import { reported } from '../../platform'

/**
 * A monster's token art, in the vault (MYDND-290): the catalogs' `tokenArt`
 * slot, filled by the plugin in both editions.
 *
 * **Atlas VTT already makes the tokens.** Its "Import tokens from Fantasy
 * Statblocks" turns every stat-block note whose `image:` is a vault image into
 * a library token linked to the note, and it lists the rest as missing art. So
 * this gives a monster art, and hands over to that command through Obsidian's
 * command registry. Nothing here writes Atlas's files or reaches its code
 * (AGPL), and an Atlas release that changes its formats changes nothing here.
 *
 * Every image is written as `<note's folder>/images/<slug>.webp`, where the
 * exporter finds it on a re-export (`../model/tokenArt.ts`), then the note's
 * `image:` is set in one `Vault.process` (`../store/monsterArt.ts`), in its
 * properties and in its `statblock` block, the only place Atlas looks for it
 * without Fantasy Statblocks (MYDND-442). Nothing is fetched: the art is the
 * vault's own, or drawn here.
 *
 * **A type's token is the GM's to choose** (`typeImages`, the plugin's
 * settings, read when a pass starts): any image in the vault, such as icons a
 * GM saved from elsewhere for their own table. A type with none, or whose file
 * is gone, gets the token drawn in `../model/tokenArt.ts`, which is all the
 * plugin ships.
 */
export function obsidianTokenArt(app: App, typeImages: () => TypeTokenImages): TokenArtHost {
  const vault = new ObsidianStateVault(app)
  /** What each note's block said when it was last read, by its mtime then. */
  const read = new Map<string, { mtime: number; hidden: boolean }>()
  const isHidden = async ({ path }: ArtTarget): Promise<boolean> => {
    const file = app.vault.getFileByPath(path)
    if (!file || !hasImage(app, path)) return false
    const known = read.get(path)
    if (known?.mtime === file.stat.mtime) return known.hidden
    const { mtime } = file.stat
    const hidden = statblockArt(await app.vault.cachedRead(file)) === 'missing'
    read.set(path, { mtime, hidden })
    return hidden
  }
  return {
    async pickArt(monster, folders) {
      const picked = await pickVaultImage(app, () => folders, `Pick token art for ${monster.name}`)
      if (picked === null) return false
      const target = artPath(monster.path)
      try {
        if (picked !== target) {
          const source = app.vault.getFileByPath(picked)
          if (!source) throw new Error(`${picked} is no longer in the vault.`)
          const bytes = await app.vault.readBinary(source)
          await writeBinary(app, target, source.extension.toLowerCase() === 'webp' ? bytes : await toWebp(new Blob([bytes], { type: mimeOf(source.extension) })))
        }
        await setMonsterImage(vault, monster.path, target, { replace: true })
        new Notice(`${monster.name}'s token art is ${target}.`)
        return true
      } catch (error) {
        new Notice(reported('2UF482', `Could not set ${monster.name}'s token art: ${messageOf(error)}`, error), 10_000)
        return false
      }
    },

    async typeArt(monsters, { replace }) {
      const report: TypeArtReport = { written: 0, kept: 0, failed: [] }
      const drawn = new Map<TypeTokenKey, ArrayBuffer>()
      const chosen = typeImages()
      const notice = monsters.length > 1 ? new Notice(`Drawing type tokens… 0 of ${monsters.length}`, 0) : null
      for (const [n, monster] of monsters.entries()) {
        try {
          const outcome = await giveTypeArt(app, vault, monster, { drawn, chosen }, replace)
          report[outcome] += 1
        } catch (error) {
          report.failed.push({ name: monster.name, message: messageOf(error) })
        }
        if (notice && ((n + 1) % 25 === 0 || n + 1 === monsters.length)) notice.setMessage(`Drawing type tokens… ${n + 1} of ${monsters.length}`)
      }
      notice?.hide()
      if (report.failed.length > 0) new Notice(reported('Q5BE9N', describeReport(report), report.failed), 15_000)
      else new Notice(describeReport(report), 6_000)
      return report
    },

    async hiddenFromAtlas(monsters) {
      const out: ArtTarget[] = []
      for (let at = 0; at < monsters.length; at += READS) {
        const some = monsters.slice(at, at + READS)
        const hidden = await Promise.all(some.map(isHidden))
        out.push(...some.filter((_, n) => hidden[n]))
      }
      return out
    },

    async showToAtlas(monsters) {
      const report: TypeArtReport = { written: 0, kept: 0, failed: [] }
      for (const monster of monsters) {
        try {
          report[await completeMonsterImage(vault, monster.path)] += 1
        } catch (error) {
          report.failed.push({ name: monster.name, message: messageOf(error) })
        }
      }
      if (report.failed.length > 0) new Notice(reported('8DZV3M', describeShown(report), report.failed), 15_000)
      else new Notice(describeShown(report), 6_000)
      return report
    },

    atlasImportAvailable: () => atlasCommands(app)?.findCommand?.(ATLAS_IMPORT) != null,

    openAtlasImport() {
      if (!atlasCommands(app)?.executeCommandById?.(ATLAS_IMPORT)) {
        new Notice('Atlas VTT is not enabled, or this version has no token import.')
        return
      }
      new Notice('In Atlas’s dialog, press “Select all shown”, then “Add N to import”.', 8_000)
    },

    atlasOneClickAvailable: monster => atlasCommands(app)?.findCommand?.(ATLAS_ONE_TOKEN) != null && isStatblockNote(app, monster.path),

    async importToAtlas(monster) {
      const file = app.vault.getFileByPath(monster.path)
      if (!file) {
        new Notice(`${monster.path} is no longer in the vault.`)
        return false
      }
      try {
        // Its type token when it has no art; the line Atlas reads when it has
        // art given before MYDND-442, which is in the properties alone.
        await writeAndIndex(app, file, () =>
          hasImage(app, monster.path)
            ? completeMonsterImage(vault, monster.path)
            : giveTypeArt(app, vault, monster, { drawn: new Map(), chosen: typeImages() }, false),
        )
      } catch (error) {
        new Notice(reported('WSCRS4', `Could not write ${monster.name}'s token art: ${messageOf(error)}`, error), 10_000)
        return false
      }
      if (!(await runOnNote(app, file, ATLAS_ONE_TOKEN))) {
        new Notice(
          reported('U2TA7K', `Atlas VTT could not make ${monster.name}’s token: it is not enabled, or the note is not a stat block it knows.`),
          10_000,
        )
        return false
      }
      return true
    },
  }
}

/** How many notes are read at once while looking for art Atlas cannot see. */
const READS = 50

/** Atlas VTT's own command, "Import tokens from Fantasy Statblocks" (`registerCommands.ts`). */
export const ATLAS_IMPORT = 'atlas-vtt:import-statblock-tokens'

/**
 * Atlas VTT's "Create token from statblock image": no dialog, it imports the
 * **active** note's image as a library token linked to the note, and refuses a
 * note that already has one, each said in Atlas's own notice. It returns
 * nothing to its caller, so the outcome is Atlas's to say.
 */
export const ATLAS_ONE_TOKEN = 'atlas-vtt:create-token-from-statblock'

/** The command's own test (`statblock: true | inline`), so the button is drawn only where it acts. */
function isStatblockNote(app: App, path: string): boolean {
  const file = app.vault.getFileByPath(path)
  const statblock: unknown = file ? app.metadataCache.getFileCache(file)?.frontmatter?.statblock : undefined
  return statblock === true || statblock === 'true' || statblock === 'inline'
}

/**
 * Run a command that acts on the active note, on `file`, from the pane. The
 * note is opened in a tab beside the pane, made active without focus for as
 * long as the command's check takes, then closed and the pane made active
 * again. Atlas reads the path before its import goes async, so closing the tab
 * at once is safe.
 *
 * The note is held to the command's own test first: `executeCommandById`
 * answers `true` for a command that exists, also when its check declined.
 */
async function runOnNote(app: App, file: TFile, command: string): Promise<boolean> {
  const commands = atlasCommands(app)
  if (!commands?.executeCommandById || !isStatblockNote(app, file.path)) return false
  const back = app.workspace.getActiveViewOfType(ItemView)?.leaf ?? null
  const leaf = app.workspace.getLeaf('tab')
  try {
    await leaf.openFile(file, { active: false })
    app.workspace.setActiveLeaf(leaf, { focus: false })
    return commands.executeCommandById(command)
  } finally {
    leaf.detach()
    if (back) app.workspace.setActiveLeaf(back, { focus: true })
  }
}

/** How long a write waits for Obsidian to index the note again. */
const INDEXING = 3_000

/**
 * Write the note, and resolve once Obsidian has indexed it again. **Until then
 * its cached frontmatter is missing, not old**, and Atlas's command, which asks
 * the cache for `statblock:`, declines without a word: 2 imports in 12 did
 * nothing at all (MYDND-442). Listened for from before the write, so an index
 * that is quick is not missed. A note that needed nothing resolves at once.
 */
async function writeAndIndex(app: App, file: TFile, write: () => Promise<'written' | 'kept'>): Promise<void> {
  let indexed = () => {}
  const again = new Promise<void>(resolve => (indexed = resolve))
  const ref = app.metadataCache.on('changed', changed => {
    if (changed.path === file.path) indexed()
  })
  let timer: number | undefined
  try {
    if ((await write()) === 'kept') return
    await Promise.race([again, new Promise<void>(resolve => (timer = window.setTimeout(resolve, INDEXING)))])
  } finally {
    window.clearTimeout(timer)
    app.metadataCache.offref(ref)
  }
}

/**
 * Obsidian's command registry: on every `App`, though `obsidian.d.ts` does not
 * declare it. Read through a narrow type, never a cast to anything wider.
 */
interface CommandRegistry {
  findCommand?(id: string): unknown
  executeCommandById?(id: string): boolean
}
const atlasCommands = (app: App): CommandRegistry | undefined => (app as App & { commands?: CommandRegistry }).commands

/** One monster's pass: kept if it has art and `replace` is off; otherwise its type's token, written and named. */
async function giveTypeArt(
  app: App,
  vault: ObsidianStateVault,
  monster: ArtTarget,
  tokens: { drawn: Map<TypeTokenKey, ArrayBuffer>; chosen: TypeTokenImages },
  replace: boolean,
): Promise<'written' | 'kept'> {
  if (!replace && hasImage(app, monster.path)) return 'kept'
  const key = typeTokenKey(monster.creatureType)
  let bytes = tokens.drawn.get(key)
  if (!bytes) {
    bytes = await typeToken(app, key, tokens.chosen[key])
    tokens.drawn.set(key, bytes)
  }
  const target = artPath(monster.path)
  await writeBinary(app, target, bytes)
  return setMonsterImage(vault, monster.path, target, { replace })
}

/** A type's token as webp: the GM's image when it names a file, the drawn one otherwise. Once per type per pass. */
async function typeToken(app: App, key: TypeTokenKey, chosen: string | undefined): Promise<ArrayBuffer> {
  const file = chosen ? app.vault.getFileByPath(normalizePath(chosen)) : null
  if (!file) return toWebp(new Blob([typeTokenSvg(key)], { type: 'image/svg+xml' }))
  const bytes = await app.vault.readBinary(file)
  return file.extension.toLowerCase() === 'webp' ? bytes : toWebp(new Blob([bytes], { type: mimeOf(file.extension) }))
}

/**
 * Read from the metadata cache, so a note with art costs no file read and gets
 * no image written beside it. The store checks again inside its write.
 */
function hasImage(app: App, path: string): boolean {
  const file = app.vault.getFileByPath(path)
  const image: unknown = file ? app.metadataCache.getFileCache(file)?.frontmatter?.image : undefined
  return typeof image === 'string' && image.trim() !== ''
}

/** Larger art is scaled down to this on its longest side; a token is drawn at 256. */
const MAX_SIDE = 1024

/**
 * An image as webp, through a canvas. The source goes in as a blob URL, which
 * is same-origin, so the canvas is never tainted the way a vault resource URL
 * could leave it.
 */
async function toWebp(blob: Blob): Promise<ArrayBuffer> {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const natural = Math.max(image.naturalWidth, image.naturalHeight) || TOKEN_SIZE
    const scale = Math.min(1, MAX_SIDE / natural)
    const canvas = activeDocument.createElement('canvas')
    canvas.width = Math.round((image.naturalWidth || TOKEN_SIZE) * scale)
    canvas.height = Math.round((image.naturalHeight || TOKEN_SIZE) * scale)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This device cannot draw images.')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const webp = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.92))
    if (!webp) throw new Error('The image could not be converted to webp.')
    // Safari answers a PNG when it cannot encode webp; saved under `.webp` it
    // would be a file that says one thing and holds another.
    if (webp.type !== 'image/webp') throw new Error('This device cannot save webp images. Do this on desktop.')
    return await webp.arrayBuffer()
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Write bytes to `path`, its missing folders made first, one level at a time; over the file that is there, if one is. */
async function writeBinary(app: App, path: string, data: ArrayBuffer): Promise<void> {
  const target = normalizePath(path)
  const existing = app.vault.getAbstractFileByPath(target)
  if (existing instanceof TFile) {
    await app.vault.modifyBinary(existing, data)
    return
  }
  if (existing) throw new Error(`${target} is a folder.`)
  const folders = target.split('/').slice(0, -1)
  for (let i = 1; i <= folders.length; i += 1) await createFolderOnDisk(app, folders.slice(0, i).join('/'))
  await app.vault.createBinary(target, data)
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
}
const mimeOf = (extension: string): string => MIME[extension.toLowerCase()] ?? 'application/octet-stream'

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** `Gave type art to 412 monsters; 3 already had art.` and the failures, by name. */
export function describeReport({ written, kept, failed }: TypeArtReport): string {
  const parts = [written === 1 ? 'Gave type art to 1 monster' : `Gave type art to ${written} monsters`]
  if (kept > 0) parts.push(kept === 1 ? '1 already had art' : `${kept} already had art`)
  return withFailures(`${parts.join('; ')}.`, failed)
}

/** `Atlas can see the art of 336 monsters now.` and the failures, by name. */
export function describeShown({ written, failed }: TypeArtReport): string {
  return withFailures(`Atlas can see the art of ${written === 1 ? '1 monster' : `${written} monsters`} now.`, failed)
}

function withFailures(head: string, failed: TypeArtReport['failed']): string {
  if (failed.length === 0) return head
  const named = failed.slice(0, 3).map(f => `${f.name} (${f.message})`).join(', ')
  return `${head} ${failed.length} failed: ${named}${failed.length > 3 ? ', …' : ''}.`
}
