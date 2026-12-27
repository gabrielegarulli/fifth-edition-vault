import type { ReactNode } from 'react'

import { stripPreamble, type Catalog, type CatalogRow } from '../../platform'
import { useDetail, openNote, useObsidian, Markdown, ReadFailed } from '../../platform/host'
import { EditNoteButton } from './EditNoteButton'
import { CloseButton } from './ShelfCatalog'

/**
 * One species, background, condition or language, opened from a shelf (MYDND-306).
 *
 * Header: the name, a line under it, and the frontmatter as chips. Body: what
 * the note says, rendered by Obsidian, with the exporter's preamble taken off
 * (the header has drawn it). Footer: open the note, and edit it where a
 * homebrew builder can.
 *
 * A background keeps its property list (`keepProperties`): its tools and its
 * equipment are written there and in no frontmatter key.
 */
export function LoreDetail<R extends CatalogRow, F>({
  catalog,
  row,
  sub,
  chips,
  chipsLabel,
  keepProperties = false,
  problems,
  edit,
  onClose,
}: {
  catalog: Catalog<R, F>
  row: R
  sub: string
  chips: readonly string[]
  /** The chip list's name for a screen reader: `Size and senses`. */
  chipsLabel: string
  keepProperties?: boolean
  /** `NoteProblems` for this kind, given the fence once it is read. */
  problems?: (fence: F | null) => ReactNode
  /** The homebrew builder's kind and noun, where there is one. */
  edit?: { kind: string; label: string }
  onClose: () => void
}) {
  const app = useObsidian()
  const { detail, loading, error } = useDetail(catalog, row.id)
  const prose = detail ? stripPreamble(detail.prose, { keepProperties }) : ''

  return (
    <>
      <div className="bst-detail-head">
        <div className="bst-detail-id">
          <div className="bst-detail-names">
            <h2 className="bst-detail-name">{row.name}</h2>
            <span className="bst-detail-sub">{sub}</span>
          </div>
          <CloseButton onClose={onClose} />
        </div>

        {chips.length > 0 && (
          <ul aria-label={chipsLabel} className="bst-chips">
            {chips.map(chip => (
              <li key={chip} className="bst-chip">
                {chip}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="my-dnd-vault__scroll bst-detail-scroll">
        {problems?.(detail?.fence ?? null)}
        {error ? (
          <ReadFailed error={error} canvas />
        ) : loading ? (
          <p className="bst-prose">Reading the note…</p>
        ) : prose ? (
          <Markdown markdown={prose} sourcePath={row.path} className="bst-prose bst-entry-desc bst-spell-prose" />
        ) : (
          <p className="bst-prose bst-muted">The note says nothing more.</p>
        )}
      </div>

      <div className="bst-detail-foot">
        <div className="bst-foot-row">
          <button type="button" className="bst-plain bst-btn-secondary bst-grow" onClick={() => openNote(app, row.path)}>
            Open note
          </button>
          {edit ? <EditNoteButton kind={edit.kind} path={row.path} label={edit.label} /> : null}
        </div>
      </div>
    </>
  )
}
