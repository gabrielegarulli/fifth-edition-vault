// The builder's Class step: the classes by book, a confirm dialog, then a card
// per class with its features and their questions under it (MYDND-216).

import { useState, type ReactNode } from 'react'

import {
  featureRows,
  multiclassProblems,
  totalLevelOf,
  withClass,
  withExtraClass,
  type BuilderDraft,
  type ClassContext,
  type FeatData,
} from '../../choices'
import { sourceLabel, type ClassFence, type ClassRow, type SubclassRow } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { Markdown, ReadFailed, useDetail } from '../../platform/host'
import { Banner, Message, type FeaturesStepProps, type SetDraft } from '../../choices/host'
import { stripPreamble } from '../../platform'
import { ClassCard } from './ClassCard'
import { visibleFeatures, type ToolHolder } from './ClassPicks'
import { ConfirmDialog, firstParagraph, firstSentence } from './ConfirmDialog'
import { ShelfList } from './ShelfList'

export { ordinal } from './ClassPicks'

/**
 * The Class step, as D&D Beyond draws it (MYDND-216).
 *
 * - **No class yet, or "Add another class"**: every class on shelves by book
 *   (`ShelfList`), and a row opens a confirm dialog — its facts and its level-1
 *   features — before the class is added.
 * - **Then a card per class**: its name, a Level select and a remove ✕, and
 *   under it one section per feature up to that level, the feature's question
 *   inside it. These are the questions the Features step asked until MYDND-216.
 *   An unanswered one shows the warning icon, an amber border, and opens by
 *   default. The class's skills and its subclass are sections too.
 *
 * **Multiclass** follows the web builder: the first class alone sets saves and
 * skills. The ability prerequisites are asked of the new class **and of every
 * class already held** (MYDND-402), and one the scores do not meet is *warned*,
 * not refused: the table knows no homebrew, and a game may waive the rule.
 */
export function ClassStep({
  draft,
  setDraft,
  rows,
  subclasses,
  fences,
  contexts,
  feats,
  features,
  summary,
  background = null,
}: {
  draft: BuilderDraft
  setDraft: SetDraft
  rows: readonly ClassRow[]
  subclasses: readonly SubclassRow[]
  /** By `draft.classes` index. */
  fences: ReadonlyArray<ClassFence | null>
  contexts: readonly ClassContext[]
  feats: readonly FeatData[]
  /** What each feature's question is drawn with: the Features step's props. */
  features: FeaturesStepProps
  /** Character level, Max HP and Hit Dice, above the cards. */
  summary: ReactNode
  /** The picked background with its tools: what a class tool pick must not repeat (MYDND-280). */
  background?: ToolHolder | null
}) {
  const compendium = useCompendium()
  const [adding, setAdding] = useState(false)
  const [pending, setPending] = useState<{ row: ClassRow; from: HTMLElement } | null>(null)
  const { detail, error } = useDetail(compendium.classes, pending?.row.id ?? null)
  const picked = draft.classes.filter(c => c.id)
  const listing = picked.length === 0 || adding
  const total = totalLevelOf(draft)
  const offered = rows.filter(r => !draft.classes.some(c => c.id === r.id))

  const add = (row: ClassRow) => {
    const blank = draft.classes.findIndex(c => !c.id)
    const index = blank >= 0 ? blank : draft.classes.length
    // The class's fence is not loaded yet; nothing the pick does needs it. The
    // saves and the hit die come from the fence in `toVaultJson`, at save time.
    setDraft(d => {
      const withRow = blank >= 0 ? d : withExtraClass(d)
      return withClass(withRow, { row, fence: null }, index)
    })
    setAdding(false)
    setPending(null)
  }

  return (
    <>
      {listing ? (
        <>
          <h2 className="bst-cb-h1">{picked.length > 0 ? 'Add another class' : 'Choose a class'}</h2>
          <p className="bst-cb-lede">Grouped by where each class comes from. Picking one shows it before it is added.</p>
          {picked.length === 0 ? <Banner kind="error">A class is needed before the character can be saved.</Banner> : null}
          {adding ? (
            <p className="bst-cb-back">
              <button type="button" className="bst-plain bst-cb-link" onClick={() => setAdding(false)}>
                ‹ Back to your classes
              </button>
            </p>
          ) : null}
          <ShelfList noun="class" rows={offered} onOpen={(row, from) => setPending({ row, from })} />
        </>
      ) : (
        <>
          {summary}
          {draft.classes.map((c, i) =>
            c.id ? (
              <ClassCard
                key={`${c.id}-${i}`}
                index={i}
                draft={draft}
                setDraft={setDraft}
                row={rows.find(r => r.id === c.id) ?? null}
                rows={rows}
                subclasses={subclasses}
                fence={fences[i] ?? null}
                fences={fences}
                background={background}
                context={contexts[i] ?? null}
                feats={feats}
                features={features}
                removable={picked.length === 1 || i > 0}
              />
            ) : null,
          )}
          <button type="button" className="bst-plain bst-cb-addclass" disabled={total >= 20} onClick={() => setAdding(true)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Add another class
          </button>
          {total >= 20 ? <p className="bst-cb-note">The levels already add up to 20.</p> : null}
        </>
      )}

      {pending ? (
        <ConfirmDialog
          title="Add class"
          name={pending.row.name}
          book={pending.row.source ? sourceLabel(pending.row.source) : 'No book named'}
          pitch={detail ? firstSentence(stripPreamble(detail.prose)) : null}
          facts={[
            ...(pending.row.primaryAbility ? [{ label: 'Primary ability', value: pending.row.primaryAbility }] : []),
            ...(pending.row.hitDie || detail?.fence?.hit_die
              ? [{ label: 'Hit Point Die', value: pending.row.hitDie ?? `d${detail?.fence?.hit_die}` }]
              : []),
            ...(pending.row.savingThrows.length > 0 ? [{ label: 'Saves', value: pending.row.savingThrows.join(' & ') }] : []),
          ]}
          listTitle="Level 1 features"
          confirmText="Add class"
          onConfirm={() => add(pending.row)}
          onClose={() => setPending(null)}
          returnTo={pending.from}
        >
          {multiclassProblems(draft, feats, pending.row.name).map(p => (
            <Message key={p.className} kind="warning">
              {p.text}.
            </Message>
          ))}
          {error ? (
            <ReadFailed error={error} canvas />
          ) : detail === null ? (
            <p className="bst-cb-note">Reading the note…</p>
          ) : (
            <ul className="bst-cb-dlg-feats">
              {visibleFeatures(featureRows(pending.row.id, detail.fence?.features), 1).map(f => (
                <li key={f.id}>
                  <span className="bst-cb-dlg-fn">{f.name}</span>
                  {f.description ? (
                    <Markdown markdown={firstParagraph(f.description)} sourcePath={pending.row.path} className="bst-cb-dlg-ft" />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </ConfirmDialog>
      ) : null}
    </>
  )
}
