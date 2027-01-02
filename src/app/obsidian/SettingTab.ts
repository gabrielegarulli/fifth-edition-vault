// The plugin's tab in Obsidian's settings: its rows as settings-search
// definitions, and the walker that draws them on Obsidian before 1.13.
import { type App, Notice, PluginSettingTab, requireApiVersion, SettingGroup, type TextComponent } from 'obsidian'

import {
  DEFAULT_NOTE_FOLDERS,
  homebrewFolder,
  normaliseFolder,
  reasonOf,
  reported,
  resolveRuleFolder,
  RULE_FOLDER_KEYS,
  type RuleFolderKey,
} from '../../platform'
import { saveWhenTyped, type SettingRow, type SettingsGroup } from '../../platform/host'

import type MyDndVaultPlugin from '../../main'
import type { NativeSection } from '../ui/settings/native'
import { VAULT_SHEET_TEMPLATE_ID } from '../../characters'
import { pickVaultImage } from '../../characters/host'
import { TYPE_TOKEN_KEYS, type TypeTokenKey } from '../../catalogs'

/**
 * The plugin's settings tab — the D&D Beyond import, absorbed with the plugin
 * that owned it (MYDND-7).
 *
 * ## Why these are here and the campaign rules are not
 *
 * The plugin has two kinds of setting and they live in two places, on one line:
 *
 * - **`data.json` config** — the import folders, the relay, the Atlas toggle.
 *   Facts about *this install*, not about the campaign. Obsidian's own settings
 *   tab is where a user looks for them, so that is where they are.
 * - **Campaign rules** — the loadout system, quirk costs, the magic economy.
 *   Facts about the *campaign*, stored in its own note, edited on the React
 *   `/settings` page inside the pane (MYDND-5, ADR 0003).
 *
 * Putting the first group on the React page would hide them from the place
 * plugin settings belong; putting the second group here would put vault data
 * behind a per-install UI. The line is which file the value ends up in.
 *
 * ## One list, drawn two ways (MYDND-210)
 *
 * Obsidian 1.13 draws a tab from `getSettingDefinitions()`, and only what is
 * declared there is found by its settings search. The plugin still supports
 * 1.11.4, which never calls it and calls `display()`. So the tab is one list
 * of groups of rows, and:
 *
 * - **1.13 and later** draws and indexes it, and does not call `display()`
 *   while the list is non-empty — it never is. No version check is needed:
 *   each Obsidian calls the method it knows.
 * - **Before 1.13**, `display()` walks the same list into a `SettingGroup`
 *   each (1.11.0), so the two cannot drift.
 *
 * Each row is a `render` that adds its controls to a `Setting` already named
 * and described, which keeps the setters and their side effects as they were.
 * Obsidian's built-in `control` rows (its folder picker among them) would
 * need those moved into `setControlValue`; not done.
 */
export class MyDndVaultSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: MyDndVaultPlugin,
  ) {
    super(app, plugin)
  }

  getSettingDefinitions(): SettingsGroup[] {
    const sections = this.sectionGroups(this.refresh)
    return NATIVE_ORDER.flatMap(section => sections[section])
  }

  /**
   * The tab's groups, by the settings modal's section (MYDND-357). The modal
   * draws a section at a time from here (`nativeSettings`), so its rows and
   * this tab's are one list; `redraw` is what a row calls when the rows
   * themselves change.
   */
  sectionGroups(redraw: () => void): Record<NativeSection | 'appearance', SettingsGroup[]> {
    // The network half — portraits, the relay and its test, the web sign-in —
    // is `Online`'s, and the SRD edition has none (MYDND-133).
    const online = this.plugin.online?.settingDefinitions(redraw)
    return {
      characters: [
        {
          type: 'group',
          heading: online ? 'D&D Beyond import' : 'Characters',
          items: [...this.characterRows(online !== undefined), ...(online?.importRows ?? [])],
        },
      ],
      // The three rows about how a character note meets Atlas, apart from where
      // the notes are and how they arrive (MYDND-299).
      atlas: [{ type: 'group', heading: 'Atlas VTT', items: this.atlasRows(redraw) }],
      sync: online ? [online.webSync] : [],
      folders: this.noteFolderGroups(),
      // The SRD edition's own notes, written into the folders just above (MYDND-185).
      srdNotes: this.plugin.srdNotes ? [this.plugin.srdNotes.settingsGroup()] : [],
      // Its update check and What's new (MYDND-215); the full plugin has neither.
      updates: this.plugin.updates ? [this.plugin.updates.settingsGroup()] : [],
      tokens: [{ type: 'group', heading: 'Monster tokens', items: this.typeTokenRows() }],
      appearance: [{ type: 'group', heading: 'Appearance', items: this.appearanceRows() }],
    }
  }

  /** Obsidian before 1.13 only; see the class comment. */
  display(): void {
    this.draw()
  }

  private draw(): void {
    const { containerEl } = this
    containerEl.empty()
    drawSettingGroups(containerEl, this.getSettingDefinitions())
  }

  /**
   * Redraws the tab after a change to the rows themselves: a sign-in or out,
   * the template written. `update()` is 1.13's, and asks for the definitions
   * again; before it the tab is ours to draw. `requireApiVersion` is the guard
   * obsidianmd's `no-unsupported-api` documents (MYDND-218): the directory's
   * scanner did not accept the `typeof this.update` test this replaced.
   */
  private readonly refresh = (): void => {
    if (requireApiVersion('1.13.0')) this.update()
    else this.draw()
  }

  private characterRows(online: boolean): SettingRow[] {
    const { plugin } = this
    return [
      {
        name: 'Character folder',
        desc: online
          ? 'Where character notes are: a new one is written here, and characters are found in it and ' +
            'its subfolders. One already there is re-synced where it sits — it is identified by its ' +
            'D&D Beyond id, not by its file name. Spell it as the folder is, capitals included.'
          : 'Where character notes are: a new one is written here, and characters are found in it and its ' +
            'subfolders. Spell it as the folder is, capitals included.',
        render: s => {
          s.addText(t =>
            saveWhenTyped(t.setValue(plugin.settings.ddb.folder), v =>
              plugin.setDdbSettings({ folder: v.trim() || 'characters' }),
            ),
          )
        },
      },
    ]
  }

  /** Each character note's statblock flag and template, and the button that applies both now. */
  private atlasRows(redraw: () => void): SettingRow[] {
    const { plugin } = this
    return [
      ...([]),
      {
        name: 'Make characters linkable from Atlas VTT',
        desc:
          'Writes "statblock: true" into each character note. This is what lets an Atlas token ' +
          'link to the sheet and take its name and hit points. If you use Fantasy Statblocks, ' +
          "it also puts the character in that plugin's bestiary. Turning it off breaks token linking.",
        aliases: ['statblock', 'token'],
        render: s => {
          s.addToggle(t =>
            t.setValue(plugin.settings.ddb.exposeToAtlas).onChange(async v => {
              await plugin.setDdbSettings({ exposeToAtlas: v })
            }),
          )
        },
      },
      {
        name: 'Atlas statblock template',
        desc:
          'The id of an Atlas template to draw character cards with. "Use this plugin\'s sheet" ' +
          `writes our own template (${VAULT_SHEET_TEMPLATE_ID}) into atlas-vtt/statblock-templates ` +
          "and chooses it: the card then draws this plugin's sheet, and hit points, slots and uses " +
          'spent there are kept. Any other template, such as the "5e (2024) Character Sheet" (its id ' +
          'is the "id" line of the .atlastemplate file), gets a copy of the sheet in its fields. Slots, ' +
          'uses, hit dice, death saves and Inspiration spent on that card reach the sheet; hit points ' +
          'and anything else changed there do not. Uses are shown on the feature itself where the ' +
          'template draws them there, and otherwise in its list of counters. A spell or feature list you typed yourself is left ' +
          'alone. Leave empty for the plain link.',
        aliases: ['character sheet', 'card'],
        render: s => {
          s.addText(t =>
            saveWhenTyped(
              t.setPlaceholder('5e-2024-character-sheet-…').setValue(plugin.settings.ddb.atlasTemplateId),
              v => plugin.setDdbSettings({ atlasTemplateId: v.trim() }),
            ),
          ).addButton(b =>
            b.setButtonText("Use this plugin's sheet").onClick(async () => {
              b.setDisabled(true)
              try {
                const outcome = await plugin.useVaultSheetTemplate()
                new Notice(
                  `${outcome === 'created' ? 'Template written' : outcome === 'updated' ? 'Template updated' : 'Template already current'}. ` +
                    'Press Apply below to bring every character in step now.',
                )
                redraw()
              } catch (err) {
                new Notice(reported('P32AW6', `Could not write the template: ${reasonOf(err)}`, err), 20000)
                b.setDisabled(false)
              }
            }),
          )
        },
      },
      {
        name: 'Apply to every character now',
        desc:
          'Notes follow the two settings above the next time they are imported or saved. This brings ' +
          'every character note in step at once: the template on or off, and the statblock flag.',
        aliases: ['Atlas', 'statblock'],
        render: s => {
          s.addButton(b =>
            b.setButtonText('Apply').onClick(async () => {
              b.setDisabled(true)
              try {
                const { changed, kept } = await plugin.applyAtlasSettings()
                const updated = changed === 1 ? '1 character note updated.' : `${changed} character notes updated.`
                new Notice(
                  kept.length === 0
                    ? updated
                    : `${updated} Your own text was kept in:\n${kept.map(k => `${k.path}: ${k.lists.join(', ')}`).join('\n')}\n` +
                        'To have the plugin fill a field, delete it from the note and press Apply again.',
                  kept.length === 0 ? undefined : 20000,
                )
              } catch (err) {
                new Notice(reported('GUT28Q', `Could not update every character: ${reasonOf(err)}`, err), 20000)
              } finally {
                b.setDisabled(false)
              }
            }),
          )
        },
      },
    ]
  }

  /**
   * Where the plugin looks for each kind of note (MYDND-184).
   *
   * A field saves when its typing is finished (`saveWhenTyped`, MYDND-460), and
   * the open panes re-read then: on every key they read folders that do not
   * exist. A catalog's placeholder is where it is read from while its field is blank, so
   * it is redrawn in place when the rules folder changes — never by redrawing
   * the tab, which would take the focus out of the field just moved to. The
   * fields register themselves as they are drawn, so the map holds the ones on
   * screen.
   */
  private noteFolderGroups(): SettingsGroup[] {
    const { plugin } = this
    const folders = () => plugin.settings.folders
    const overrideInputs = new Map<RuleFolderKey, TextComponent>()
    const defaultFor = (key: RuleFolderKey) => resolveRuleFolder(key, { ...folders(), overrides: {} })
    const showDefaults = () => {
      for (const [key, input] of overrideInputs) input.setPlaceholder(defaultFor(key))
    }

    return [
      {
        type: 'group',
        heading: 'Note folders',
        items: [
          intro(
            'Where the plugin reads and creates its notes, as paths from the top of the vault. ' +
              'Changing a folder here does not move any note: move the notes yourself, in Obsidian.',
          ),
          {
            name: 'Rules folder',
            desc:
              'The folder that holds the rules: spells, bestiary, classes and the rest, one folder each. ' +
              (DEFAULT_NOTE_FOLDERS.rulesRoot
                ? `Leave blank for "${DEFAULT_NOTE_FOLDERS.rulesRoot}". `
                : 'Leave blank if they are at the top of the vault. ') +
              'A rules folder that is not found here is looked for at the top of the vault.',
            aliases: ['note folders', 'compendium'],
            render: s => {
              s.addText(t =>
                saveWhenTyped(
                  t
                    .setPlaceholder(DEFAULT_NOTE_FOLDERS.rulesRoot || 'Top of the vault')
                    .setValue(folders().rulesRoot === DEFAULT_NOTE_FOLDERS.rulesRoot ? '' : folders().rulesRoot),
                  async v => {
                    await plugin.setNoteFolders({ rulesRoot: normaliseFolder(v) || DEFAULT_NOTE_FOLDERS.rulesRoot })
                    showDefaults()
                  },
                ),
              )
            },
          },
          {
            name: 'Campaigns folder',
            desc: 'Where campaign notes are read from, and where a new campaign is created.',
            aliases: ['note folders'],
            render: s => {
              s.addText(t =>
                saveWhenTyped(t.setPlaceholder(DEFAULT_NOTE_FOLDERS.campaigns).setValue(folders().campaigns), v =>
                  plugin.setNoteFolders({ campaigns: v }),
                ),
              )
            },
          },
          {
            name: 'Sessions folder',
            desc: 'Where session notes are read from, and where a new one is created.',
            aliases: ['note folders'],
            render: s => {
              s.addText(t =>
                saveWhenTyped(t.setPlaceholder(DEFAULT_NOTE_FOLDERS.sessions).setValue(folders().sessions), v =>
                  plugin.setNoteFolders({ sessions: v }),
                ),
              )
            },
          },
          {
            name: 'Homebrew folder',
            desc:
              'Where your own spells, feats, monsters and other rules notes go, in subfolders if you like. ' +
              'Each note is listed by its tag: tag a spell "spell", a feat "feat", a magic item "magic-item". ' +
              'A note named like one from the rules folder is hidden behind it, and its catalog page says so.',
            aliases: ['note folders', 'homebrew', 'custom content'],
            render: s => {
              s.addText(t =>
                saveWhenTyped(
                  t
                    .setPlaceholder(DEFAULT_NOTE_FOLDERS.homebrew)
                    .setValue(folders().homebrew === DEFAULT_NOTE_FOLDERS.homebrew ? '' : folders().homebrew),
                  v => plugin.setNoteFolders({ homebrew: v }),
                ),
              )
            },
          },
        ],
      },
      {
        type: 'group',
        heading: 'One folder at a time',
        items: [
          intro(
            'Give a folder its own path when it is not inside the rules folder. Blank uses the path shown. ' +
              'A folder set here is the only place that kind of note is read from.',
          ),
          ...RULE_FOLDER_KEYS.map(
            (key): SettingRow => ({
              name: RULE_FOLDER_LABELS[key],
              aliases: ['note folders'],
              render: s => {
                s.addText(t => {
                  overrideInputs.set(key, t)
                  saveWhenTyped(t.setPlaceholder(defaultFor(key)).setValue(folders().overrides[key] ?? ''), v =>
                    plugin.setNoteFolders({ overrides: { ...folders().overrides, [key]: v } }),
                  )
                })
              },
            }),
          ),
        ],
      },
    ]
  }

  /**
   * The image each creature type's default token is made from (MYDND-290).
   * The Bestiary's "Give them type tokens" copies it beside every monster of
   * that type with no art. A field left empty uses the plugin's own token.
   *
   * The path can be typed, so it can name an image anywhere in the vault. **Choose…** lists only named folders (ADR 0013): the bestiary, the
   * homebrew folder, the portraits folder and Atlas VTT's own.
   */
  private typeTokenRows(): SettingRow[] {
    const { plugin } = this
    const folders = (): string[] =>
      [
        resolveRuleFolder('bestiary', plugin.settings.folders),
        homebrewFolder(plugin.settings.folders),
        plugin.settings.ddb.tokenFolder,
        'atlas-vtt',
      ].filter(f => f !== '')
    return [
      intro(
        "The image each creature type's token is made from when the Bestiary gives a monster " +
          'with no art its type token. Any image in the vault will do. Leave a type empty to use ' +
          "this plugin's own token for it.",
      ),
      ...TYPE_TOKEN_KEYS.map(
        (key): SettingRow => ({
          name: TYPE_TOKEN_LABELS[key],
          desc: key === 'other' ? 'A creature of no type, or of a type outside the fourteen.' : '',
          aliases: ['token', 'monster', 'icon', 'creature type'],
          render: s => {
            let input: TextComponent | null = null
            s.addText(t => {
              input = t
              saveWhenTyped(t.setPlaceholder("This plugin's token").setValue(plugin.settings.typeTokens[key] ?? ''), v =>
                plugin.setTypeToken(key, v.trim()),
              )
            }).addButton(b =>
              b.setButtonText('Choose…').onClick(async () => {
                const picked = await pickVaultImage(this.app, folders, `Pick the ${TYPE_TOKEN_LABELS[key].toLowerCase()} token`)
                if (picked === null) return
                input?.setValue(picked)
                await plugin.setTypeToken(key, picked)
              }),
            )
          },
        }),
      ),
    ]
  }

  private appearanceRows(): SettingRow[] {
    const { plugin } = this
    return [
      {
        name: 'The Vault look',
        desc:
          'Draws the pane the way the Vault web app does: a coloured frame with the page as a sheet ' +
          "inset in it, in the web app's blue. Off, the pane keeps the plugin's own palette.",
        aliases: ['theme', 'colour', 'color'],
        render: s => {
          s.addToggle(t =>
            t.setValue(plugin.settings.look.theme === 'vault').onChange(async v => {
              await plugin.setVaultLook(v)
            }),
          )
        },
      },
      {
        name: 'Fire background',
        desc: 'Draws embers rising behind every page. The Vault look hides them while it is on.',
        aliases: ['embers', 'animation'],
        render: s => {
          s.addToggle(t =>
            t.setValue(plugin.settings.look.embers).onChange(async v => {
              await plugin.setEmbers(v)
            }),
          )
        },
      },
    ]
  }
}

/**
 * Draws the tab's definitions as Obsidian before 1.13 must: a `SettingGroup`
 * per group, a `Setting` per row, named and described before its `render`
 * adds the controls — what 1.13 does with the same list. Exported for its test.
 */
export function drawSettingGroups(containerEl: HTMLElement, groups: SettingsGroup[]): void {
  for (const group of groups) {
    if (!shown(group.visible)) continue
    const settingGroup = new SettingGroup(containerEl)
    if (group.heading) settingGroup.setHeading(group.heading)
    if (group.cls) settingGroup.addClass(group.cls)
    for (const row of group.items) {
      if (!shown(row.visible)) continue
      settingGroup.addSetting(setting => {
        setting.setName(row.name)
        if (row.desc) setting.setDesc(row.desc)
        row.render?.(setting, settingGroup)
      })
    }
  }
}

function intro(desc: string): SettingRow {
  return { name: '', desc, searchable: false, render: () => {} }
}

/** The tab's sections in the order the tab draws them. `appearance` is the tab's only: the modal draws the look itself. */
const NATIVE_ORDER: readonly (NativeSection | 'appearance')[] = [
  'characters',
  'atlas',
  'sync',
  'folders',
  'srdNotes',
  'updates',
  'tokens',
  'appearance',
]

function shown(visible: boolean | (() => boolean) | undefined): boolean {
  return typeof visible === 'function' ? visible() : visible !== false
}

/** What each type token row is called. */
const TYPE_TOKEN_LABELS: Record<TypeTokenKey, string> = {
  aberration: 'Aberration',
  beast: 'Beast',
  celestial: 'Celestial',
  construct: 'Construct',
  dragon: 'Dragon',
  elemental: 'Elemental',
  fey: 'Fey',
  fiend: 'Fiend',
  giant: 'Giant',
  humanoid: 'Humanoid',
  monstrosity: 'Monstrosity',
  ooze: 'Ooze',
  plant: 'Plant',
  undead: 'Undead',
  other: 'Other creatures',
}

/** What each rules folder is called in the settings tab. */
const RULE_FOLDER_LABELS: Record<RuleFolderKey, string> = {
  spells: 'Spells folder',
  bestiary: 'Bestiary folder',
  classes: 'Classes folder',
  subclasses: 'Subclasses folder',
  species: 'Species folder',
  backgrounds: 'Backgrounds folder',
  feats: 'Feats folder',
  items: 'Items folder',
  'magic-items': 'Magic items folder',
  conditions: 'Conditions folder',
  diseases: 'Diseases folder',
  'variant-rules': 'Variant rules folder',
  'optional-features': 'Optional features folder',
  languages: 'Languages folder',
}
