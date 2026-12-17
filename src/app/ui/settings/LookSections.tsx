// The settings modal's Look group (MYDND-357): Theme & colours, and Icons & art.
import { useId, useState } from 'react'

import {
  ART_STYLES,
  type ArtOverride,
  type ArtSet,
  type ArtStyle,
  CONDITION_ART,
  DAMAGE_ART,
  DESTINATIONS,
  DISPLAY_FONTS,
  type DisplayFont,
  failingColours,
  GAME_ART,
  GAME_COLOURS,
  type IconRef,
  RARITY_ART,
  SET_LABELS,
  THEME_BASES,
  type ThemeBase,
} from '../../../platform'
import { ArtMark, ColourField, markIcon, SCHOOL_ART, useLook, type SchoolIconName } from '../../../platform/host'
import { NativeRows, useNativeSettings } from './native'
import { Section, SettingRow, Switch } from './primitives'

const THEME_LABELS: Record<ThemeBase, { name: string; sub: string }> = {
  obsidian: { name: 'The plugin’s own', sub: 'Its dark and light palettes, following Obsidian’s mode.' },
  vault: { name: 'The Vault look', sub: 'The web app’s frame: a coloured field, the page as a sheet on it.' },
  parchment: { name: 'Parchment', sub: 'Ink on paper in light mode; paper by candlelight in dark.' },
}

const FONT_LABELS: Record<DisplayFont, string> = {
  plex: 'IBM Plex Sans, the plugin’s',
  serif: 'A serif',
  theme: 'Obsidian’s interface font',
}

const STYLE_LABELS: Record<ArtStyle, string> = { splatter: 'Ink splatter', disc: 'Disc', glyph: 'Glyph only' }

/** Theme & colours: the base look, the accent, the embers, the title font and the game's colours. */
export function ThemeSection({ narrow }: { narrow: boolean }) {
  const { look, pages, host } = useLook()
  const id = useId()
  const failing = failingColours(look, pages)
  const overriding = DESTINATIONS.filter(d => pages[d.path]?.accent)

  return (
    <Section id="look:theme" title="Theme & colours" file="look" narrow={narrow}>
      {failing.length ? (
        <p role="status" className="bst-st-problem">
          {failing.length === 1 ? 'One colour does' : `${failing.length} colours do`} not read on this theme and{' '}
          {failing.length === 1 ? 'is' : 'are'} drawn in the built-in one instead: {failing.join(', ')}.
        </p>
      ) : null}

      <fieldset className="lk-group">
        <legend className="lk-group__title">Base look</legend>
        {THEME_BASES.map(theme => (
          <label key={theme} className="lk-choice">
            <input type="radio" name={`${id}-theme`} checked={look.theme === theme} onChange={() => host.setLook({ theme })} />
            <span className="lk-choice__text">
              <strong>{THEME_LABELS[theme].name}</strong>
              <span className="bst-note">{THEME_LABELS[theme].sub}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="lk-group">
        <ColourField
          label="Accent"
          value={look.accent}
          fallback={null}
          resetLabel="Follow theme"
          theme={look.theme}
          onChange={accent => host.setLook({ accent })}
        />
        <p className="bst-note">
          The accent marks what rolls and what is chosen. Text drawn in it is made darker or lighter until it reads.
        </p>
      </div>

      <SettingRow name="Fire background" description="Embers rising behind every page. The Vault look hides them.">
        <Switch label="Fire background" checked={look.embers} onChange={embers => host.setLook({ embers })} />
      </SettingRow>

      <fieldset className="lk-group">
        <legend className="lk-group__title">Titles</legend>
        {DISPLAY_FONTS.map(font => (
          <label key={font} className="lk-choice">
            <input
              type="radio"
              name={`${id}-font`}
              checked={look.displayFont === font}
              onChange={() => host.setLook({ displayFont: font })}
            />
            <span className={`lk-choice__text lk-font-sample lk-font-sample--${font}`}>{FONT_LABELS[font]}</span>
          </label>
        ))}
      </fieldset>

      <div className="lk-group">
        <h3 className="lk-group__title">Game colours</h3>
        {GAME_COLOURS.map(key => (
          <ColourField
            key={key}
            label={GAME_ART[key].label}
            value={look.game[key] ?? null}
            fallback={GAME_ART[key].color}
            theme={look.theme}
            onChange={hex => {
              const game = { ...look.game }
              if (hex) game[key] = hex
              else delete game[key]
              host.setLook({ game })
            }}
          />
        ))}
        <p className="bst-note">The rarities are under Icons &amp; art.</p>
      </div>

      <div className="lk-group">
        <h3 className="lk-group__title">Pages with their own accent</h3>
        {overriding.length ? (
          <ul className="lk-list">
            {overriding.map(d => (
              <li key={d.path} className="lk-list__row">
                <span aria-hidden="true" className="lk-colour__current" style={{ background: pages[d.path]?.accent }} />
                <span>{d.label}</span>
                <button type="button" className="bst-plain bst-btn-secondary bst-btn-sm" onClick={() => host.setPage(d.path, { accent: undefined })}>
                  Follow theme
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bst-note">None: every page follows the accent above. A page&rsquo;s own is set from its Page settings.</p>
        )}
      </div>
    </Section>
  )
}

type Tab = ArtSet | 'tokens'
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'schools', label: SET_LABELS.schools },
  { id: 'tokens', label: 'Creature tokens' },
  { id: 'damage', label: SET_LABELS.damage },
  { id: 'conditions', label: SET_LABELS.conditions },
  { id: 'rarity', label: SET_LABELS.rarity },
]

const SCHOOLS = Object.keys(SCHOOL_ART) as SchoolIconName[]
const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Icons & art, a tab per set. */
export function IconsArtSection({ narrow }: { narrow: boolean }) {
  const { look, host } = useLook()
  const [tab, setTab] = useState<Tab>('schools')
  const id = useId()
  const native = useNativeSettings()

  return (
    <Section id="look:icons" title="Icons & art" file="look" narrow={narrow}>
      {/* A view switch: plain buttons, the one in use `aria-current` (frame.md, MYDND-166). */}
      <div role="group" aria-label="Which art" className="lk-tabs">
        {TABS.map(t => (
          <button
            key={t.id}
            type="button"
            className="bst-plain lk-tabs__tab"
            aria-current={tab === t.id ? 'true' : undefined}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'schools' || tab === 'damage' || tab === 'conditions' ? (
        <fieldset className="lk-group">
          <legend className="lk-group__title">One style for all</legend>
          <div className="lk-seg">
            {ART_STYLES.map(style => (
              <label key={style} className="lk-seg__item">
                <input
                  type="radio"
                  name={`${id}-style`}
                  checked={look.artStyle === style}
                  onChange={() => host.setLook({ artStyle: style })}
                />
                <span>{STYLE_LABELS[style]}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      {tab === 'schools' ? (
        <>
          <SchoolPreview />
          {SCHOOLS.map(name => (
            <ArtRow key={name} set="schools" entryKey={name} label={titleCase(name)} builtInColour={SCHOOL_ART[name].color} />
          ))}
        </>
      ) : null}
      {tab === 'damage'
        ? DAMAGE_ART.map(e => <ArtRow key={e.key} set="damage" entryKey={e.key} label={e.label} builtInColour={e.color} builtInIcon={e.icon} />)
        : null}
      {tab === 'conditions'
        ? CONDITION_ART.map(e => (
            <ArtRow key={e.key} set="conditions" entryKey={e.key} label={e.label} builtInColour={e.color} builtInIcon={e.icon} />
          ))
        : null}
      {tab === 'rarity' ? (
        <>
          <p className="bst-note">A rarity is a colour: its dot, its tile and the tint behind its name.</p>
          {RARITY_ART.map(e => (
            <ArtRow key={e.key} set="rarity" entryKey={e.key} label={e.label} builtInColour={e.color} colourOnly />
          ))}
        </>
      ) : null}
      {tab === 'tokens' ? (
        native?.sections.includes('tokens') ? (
          <NativeRows section="tokens" />
        ) : (
          <p className="bst-note">
            A creature type&rsquo;s token is an image in the GM&rsquo;s vault, set in the Obsidian plugin.
          </p>
        )
      ) : null}
    </Section>
  )
}

/** A spell row and a filter chip as they will look: what the canvas's preview drew. */
function SchoolPreview() {
  const { look } = useLook()
  const art = (name: SchoolIconName) => {
    const o = look.art.schools?.[name]
    return { color: o?.color ?? SCHOOL_ART[name].color, icon: markIcon(o?.icon, { kind: 'path', d: SCHOOL_ART[name].glyph }) }
  }
  const evocation = art('evocation')
  const abjuration = art('abjuration')
  return (
    <div className="lk-preview" aria-label="Preview" role="group">
      <div className="lk-preview__row">
        <ArtMark color={evocation.color} style={look.artStyle} icon={evocation.icon} className="bst-school" />
        <span>
          <strong>Fireball</strong>
          <span className="bst-note"> · 3rd-level evocation</span>
        </span>
      </div>
      <span className="lk-preview__chip">
        <ArtMark color={abjuration.color} style={look.artStyle} icon={abjuration.icon} className="bst-school bst-school--xs" />
        Abjuration
      </span>
    </div>
  )
}

/** Lucide icons offered by name; any other Lucide name typed in works too. */
const LUCIDE_SUGGESTIONS = [
  'flame', 'snowflake', 'zap', 'droplets', 'skull', 'sun', 'moon', 'star', 'sparkles', 'heart', 'shield', 'sword',
  'swords', 'wand', 'wand-sparkles', 'eye', 'eye-off', 'brain', 'ghost', 'feather', 'leaf', 'mountain', 'waves',
  'wind', 'cloud-lightning', 'hammer', 'crosshair', 'flask-conical', 'hand', 'link', 'lock', 'book-open', 'scroll',
  'gem', 'crown', 'key', 'anchor', 'bone', 'bug', 'cat', 'dog', 'bird', 'fish', 'axe', 'shell', 'hourglass',
]

/**
 * One entry of a set: its mark as it is drawn now, and a disclosure opening
 * its colour, its icon and a reset. Closed by default, so a set of fifteen
 * fits on a screen.
 */
function ArtRow({
  set,
  entryKey,
  label,
  builtInColour,
  builtInIcon,
  colourOnly = false,
}: {
  set: ArtSet
  entryKey: string
  label: string
  builtInColour: string
  builtInIcon?: string
  colourOnly?: boolean
}) {
  const { look, host } = useLook()
  const [open, setOpen] = useState(false)
  const panel = useId()
  const override: ArtOverride = look.art[set]?.[entryKey] ?? {}
  const color = override.color ?? builtInColour
  const fallbackIcon =
    set === 'schools'
      ? ({ kind: 'path', d: SCHOOL_ART[entryKey as SchoolIconName].glyph } as const)
      : builtInIcon
        ? ({ kind: 'lucide', name: builtInIcon } as const)
        : undefined
  const glyph = set === 'schools' && look.artStyle !== 'glyph'

  const change = (patch: Partial<ArtOverride>) => {
    const next: ArtOverride = { ...override, ...patch }
    if (!next.color) delete next.color
    if (!next.icon || next.icon.kind === 'builtin') delete next.icon
    const entries = { ...look.art[set] }
    if (next.color || next.icon) entries[entryKey] = next
    else delete entries[entryKey]
    host.setLook({ art: { ...look.art, [set]: entries } })
  }

  return (
    <div className="lk-artrow">
      <div className="lk-artrow__head">
        {colourOnly ? (
          <span aria-hidden="true" className="lk-colour__current lk-colour__current--big" style={{ background: color }} />
        ) : (
          <ArtMark color={color} style={look.artStyle} icon={markIcon(override.icon, fallbackIcon)} className="bst-school" />
        )}
        <span className="lk-artrow__name">
          {label}
          {override.color || override.icon ? <span className="bst-note"> · changed</span> : null}
        </span>
        <button
          type="button"
          className="bst-plain bst-btn-secondary bst-btn-sm"
          aria-expanded={open}
          aria-controls={open ? panel : undefined}
          onClick={() => setOpen(o => !o)}
        >
          {open ? 'Done' : 'Change'}
          <span className="sr-only"> {label}</span>
        </button>
      </div>
      {open ? (
        <div id={panel} className="lk-artrow__panel">
          <ColourField
            label={`${label} colour`}
            value={override.color ?? null}
            fallback={builtInColour}
            theme={look.theme}
            glyph={glyph}
            onChange={hex => change({ color: hex ?? undefined })}
          />
          {colourOnly ? null : <IconSource label={label} value={override.icon} onChange={icon => change({ icon })} />}
          {override.color || override.icon ? (
            <button type="button" className="bst-plain bst-btn-secondary bst-btn-sm" onClick={() => change({ color: undefined, icon: undefined })}>
              Reset {label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** Where an icon comes from: built in, a Lucide icon by name, or an image in the vault (the plugin's only). */
function IconSource({ label, value, onChange }: { label: string; value: IconRef | undefined; onChange: (icon: IconRef | undefined) => void }) {
  const { host } = useLook()
  const id = useId()
  const kind = value?.kind ?? 'builtin'
  const [name, setName] = useState(value?.kind === 'lucide' ? value.name : '')
  const [path, setPath] = useState(value?.kind === 'vault' ? value.path : '')
  const pick = host.pickImage

  return (
    <fieldset className="lk-group">
      <legend className="lk-group__title">{label} icon</legend>
      <label className="lk-field">
        <span>Comes from</span>
        <select
          className="bst-select"
          value={kind}
          onChange={e => {
            const next = e.target.value
            if (next === 'builtin') onChange(undefined)
            else if (next === 'lucide' && name.trim()) onChange({ kind: 'lucide', name: name.trim().toLowerCase() })
            else if (next === 'vault' && path.trim()) onChange({ kind: 'vault', path: path.trim() })
            else onChange(next === 'lucide' ? { kind: 'lucide', name: 'star' } : undefined)
          }}
        >
          <option value="builtin">Built in</option>
          <option value="lucide">A Lucide icon</option>
          {pick || kind === 'vault' ? <option value="vault">An image in the vault</option> : null}
        </select>
      </label>
      {kind === 'lucide' ? (
        <label className="lk-field">
          <span>Icon name</span>
          <input
            className="bst-input"
            list={`${id}-lucide`}
            value={name}
            spellCheck={false}
            onChange={e => {
              setName(e.target.value)
              if (e.target.value.trim()) onChange({ kind: 'lucide', name: e.target.value.trim().toLowerCase() })
            }}
          />
          <datalist id={`${id}-lucide`}>
            {LUCIDE_SUGGESTIONS.map(n => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
      ) : null}
      {kind === 'vault' ? (
        <div className="lk-field">
          <label htmlFor={`${id}-path`}>Image path</label>
          <input
            id={`${id}-path`}
            className="bst-input"
            value={path}
            spellCheck={false}
            onChange={e => {
              setPath(e.target.value)
              if (e.target.value.trim()) onChange({ kind: 'vault', path: e.target.value.trim() })
            }}
          />
          {pick ? (
            <button
              type="button"
              className="bst-plain bst-btn-secondary bst-btn-sm"
              onClick={() =>
                void pick(`Pick the ${label.toLowerCase()} icon`).then(picked => {
                  if (picked) {
                    setPath(picked)
                    onChange({ kind: 'vault', path: picked })
                  }
                })
              }
            >
              Choose…
            </button>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  )
}
