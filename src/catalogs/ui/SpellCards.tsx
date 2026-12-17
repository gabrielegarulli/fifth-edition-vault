import {
  cardLine,
  componentPips,
  diceLabel,
  spellFlagsOf,
  kindLine,
  shortDuration,
  shortRange,
  shortTime,
  schoolLabel,
} from '../../compendium'
import type { SpellRow } from '../../compendium'
import { Chevron } from './BestiaryCards'
import { ArtMark, SCHOOL_ART, type SchoolIconName, useSchoolArt } from '../../platform/host'
import { usePageView } from './PageSheet'

/**
 * The spell catalog's list shapes (MYDND-66): a card on a shelf when the pane is
 * wide (design A), a row in a group when it is narrow (design C). Both are
 * `<button>`s, announced as something to open, and both are drawn in the
 * canvas's own palette — `.bst-*` in `styles/` — inside the page's
 * `.bst` root, as the Bestiary and Feats are.
 */

/** `Evocation` → `evocation`, when there is an icon for it. A stray code has none. */
export function schoolIconName(school: string | null): SchoolIconName | null {
  const key = schoolLabel(school).toLowerCase()
  return key in SCHOOL_ART ? (key as SchoolIconName) : null
}

/**
 * The school's icon: the shared splatter in the school's colour with its white
 * glyph (MYDND-66), or as the user restyled it (MYDND-357): their colour, a
 * disc or the glyph alone, a Lucide icon or a vault image in place of the
 * glyph. For a school with no icon (a stray code like `EN`), the canvas's own
 * drawing: its first two letters in a circle.
 */
export function SchoolIcon({ school, size }: { school: string | null; size?: 'xs' | 'sm' | 'lg' }) {
  const name = schoolIconName(school)
  const sized = size ? ` bst-school--${size}` : ''
  if (name) return <KnownSchoolIcon name={name} className={`bst-school${sized}`} />
  const code = schoolLabel(school).replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || '—'
  return (
    <span aria-hidden="true" className={`bst-token bst-token--code${size ? ` bst-token--${size}` : ''}`}>
      {code}
    </span>
  )
}

function KnownSchoolIcon({ name, className }: { name: SchoolIconName; className: string }) {
  const { color, style, icon } = useSchoolArt(name, SCHOOL_ART[name])
  return <ArtMark color={color} style={style} icon={icon} className={className} />
}

export function SpellCard({ spell, selected, onOpen }: { spell: SpellRow; selected: boolean; onOpen: () => void }) {
  const school = schoolLabel(spell.school)
  const line = cardLine(spell)
  const pips = componentPips(spell.components)
  const lit = pips.filter(p => p.on).map(p => p.label)
  const cast = [shortTime(spell.castingTime), shortRange(spell.range)].filter(Boolean).join(' · ')
  // The fields the Spells page's sheet leaves on (MYDND-357); all of them by default.
  const { shows } = usePageView()
  const kind = kindLine({ ...spell, classes: shows('classes') ? spell.classes : [] }, shows('kind') ? school : '')
  return (
    <button type="button" onClick={onOpen} aria-pressed={selected} className="bst-plain bst-card bst-card--spell">
      {/* The header: icon, then the name over the school and classes, ruled off
          from the rest of the card (MYDND-69). */}
      <span className="bst-card-top bst-card-head">
        {shows('school') ? <SchoolIcon school={spell.school} /> : null}
        <span className="bst-card-names">
          <span className="bst-card-name">{spell.name}</span>
          {kind ? <span className="bst-card-kind">{kind}</span> : null}
        </span>
      </span>
      {shows('facts') && cast ? <span className="bst-card-cast">{cast}</span> : null}
      {shows('facts') && line ? <span className="bst-card-stats">{line}</span> : null}
      <span className="bst-card-foot">
        {shows('components') ? (
        <span role="img" aria-label={lit.length ? `Components: ${lit.join(', ')}` : 'No components'} className="bst-pips">
          {pips.map(p => (
            <span key={p.label} aria-hidden="true" className={p.on ? 'bst-pip bst-pip--comp bst-pip--on' : 'bst-pip bst-pip--comp'}>
              {p.label}
            </span>
          ))}
        </span>
        ) : null}
        <span className="bst-spacer" />
        {spellFlagsOf(spell).map(f => (
          <span key={f.text} className={`bst-flag bst-flag--${f.tone}`}>
            {f.text}
          </span>
        ))}
      </span>
    </button>
  )
}

/**
 * Design C's row: icon, name, `Evocation · 120 ft · 1d10 fire` (the duration
 * when it rolls nothing), the casting time and `CONC RIT`.
 */
export function SpellListRow({ spell, selected, onOpen }: { spell: SpellRow; selected: boolean; onOpen: () => void }) {
  const second = [schoolLabel(spell.school), shortRange(spell.range), diceLabel(spell) ?? shortDuration(spell.duration)]
    .filter(Boolean)
    .join(' · ')
  const flags = [spell.concentration ? 'CONC' : null, spell.ritual ? 'RIT' : null].filter(Boolean).join(' ')
  return (
    <button type="button" onClick={onOpen} aria-pressed={selected} className="bst-plain bst-row">
      <SchoolIcon school={spell.school} size="sm" />
      <span className="bst-row-main">
        <span className="bst-row-name">{spell.name}</span>
        <span className="bst-row-kind">{second}</span>
      </span>
      <span className="bst-row-cr">
        <span className="bst-row-crv">{shortTime(spell.castingTime) ?? '—'}</span>
        {flags && <span className="bst-row-moves">{flags}</span>}
      </span>
      <Chevron />
    </button>
  )
}
