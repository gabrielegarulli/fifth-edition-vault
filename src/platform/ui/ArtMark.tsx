// One mark of art (MYDND-357): a school, a damage type or a condition, drawn in
// its colour and style with whichever icon the user chose.
import { checkColour, resolveArt, type ArtStyle, type IconRef } from '../model/look'
import { resourceUrl, useOptionalObsidian } from '../obsidian/ObsidianContext'
import { Icon } from './Icon'
import { useLook } from './look'
import { SCHOOL_CLIP, SCHOOL_SPLATTER } from './schoolIcons.generated'

/** What sits on the shape: a school's own glyph (an SVG path), a Lucide icon, or a vault image. */
export type MarkIcon = { kind: 'path'; d: string } | { kind: 'lucide'; name: string } | { kind: 'vault'; path: string }

const uris = new Map<string, string>()

/**
 * The shape behind a mark, with a school's glyph in it when it has one, as an
 * `<img>` source. Built once per colour, style and glyph and kept, so a list of
 * a thousand rows hands the browser a handful of images, not a thousand SVGs.
 * A `data:` URI, not a file: a release ships three files and nothing else.
 */
export function markUri(color: string, style: ArtStyle, glyph?: string): string {
  const key = `${color}|${style}|${glyph ?? ''}`
  const known = uris.get(key)
  if (known) return known
  const shape =
    style === 'splatter'
      ? `<g fill="${color}" clip-path="url(#c)">${SCHOOL_SPLATTER}</g>`
      : style === 'disc'
        ? `<circle cx="170" cy="170" r="150" fill="${color}"/>`
        : ''
  // The glyph is white on a shape, and the colour itself with none.
  const mark = glyph ? `<path fill="${style === 'glyph' ? color : '#F9FAFA'}" d="${glyph}"/>` : ''
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 340 340">' +
    shape +
    mark +
    `<defs><clipPath id="c"><path fill="#fff" d="${SCHOOL_CLIP}"/></clipPath></defs></svg>`
  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  uris.set(key, uri)
  return uri
}

/** `IconRef` as a `MarkIcon`, or `fallback` for the built-in one. */
export function markIcon(ref: IconRef | undefined, fallback: MarkIcon | undefined): MarkIcon | undefined {
  if (ref?.kind === 'lucide') return { kind: 'lucide', name: ref.name }
  if (ref?.kind === 'vault') return { kind: 'vault', path: ref.path }
  return fallback
}

/**
 * A mark: the shape in `color`, the icon on it. **Decorative unless given a
 * `label`**, which is how every mark is drawn today: each sits beside the name
 * it stands for, so a second name would be read twice. With a `label` it is an
 * image with that name. The colour is whatever the caller passes; a user's is
 * gated before it gets here (`checkColour`).
 */
export function ArtMark({
  color,
  style,
  icon,
  className = '',
  label,
}: {
  color: string
  style: ArtStyle
  icon?: MarkIcon
  className?: string
  label?: string
}) {
  const app = useOptionalObsidian()
  const glyph = icon?.kind === 'path' ? icon.d : undefined
  const named = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const }
  const showShape = style !== 'glyph' || glyph
  const url = icon?.kind === 'vault' && app ? resourceUrl(app, icon.path) : null
  return (
    <span
      {...named}
      className={`art-mark art-mark--${style} ${className}`.trim()}
      // A glyph-only Lucide icon is drawn in `currentColor`.
      style={style === 'glyph' ? { color } : undefined}
    >
      {showShape ? <img className="art-mark__shape" src={markUri(color, style, glyph)} alt="" /> : null}
      {icon?.kind === 'lucide' ? (
        <Icon
          name={icon.name}
          className={style === 'glyph' ? 'art-mark__icon art-mark__icon--tinted' : 'art-mark__icon'}
        />
      ) : null}
      {url ? <img className="art-mark__image" src={url} alt="" /> : null}
    </span>
  )
}

/**
 * A damage type's or a condition's mark, by its art key (`artKey`), with the
 * user's changes laid over it. `null` for a name with no art.
 */
export function SetMark({ set, artKey, className }: { set: 'damage' | 'conditions'; artKey: string | null; className?: string }) {
  const { look } = useLook()
  if (!artKey) return null
  const entry = resolveArt(look, set, artKey)
  const icon = markIcon(entry.iconRef, entry.icon ? { kind: 'lucide', name: entry.icon } : undefined)
  return <ArtMark color={entry.color} style={look.artStyle} icon={icon} className={className} />
}

/** A school's colour and icon as the user left them, for `SchoolIcon`. */
export function useSchoolArt(name: string, builtIn: { color: string; glyph: string }) {
  const { look } = useLook()
  const override = look.art.schools?.[name]
  const glyphStyle = look.artStyle !== 'glyph'
  const color =
    override?.color && checkColour(override.color, look.theme, { glyph: glyphStyle }).ok ? override.color : builtIn.color
  return { color, style: look.artStyle, icon: markIcon(override?.icon, { kind: 'path', d: builtIn.glyph }) }
}
