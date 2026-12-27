import { isUnknownArray } from './mapperHelpers'
import { EDITION_MARK, type FiveEToolsRecord } from '../types'

/** As every rules note spells it. */
export type Edition = '5.5e' | '5.0e'

const RULES_2024_PUBLISHED = '2024-09-17'

/** One block of source codes, upper-cased, as a set. */
const codes = (list: string): ReadonlySet<string> => new Set(list.trim().split(/\s+/))

/**
 * The 2024-rules sources, for an import with no `books.json` in reach: every
 * one dated in 5etools' data on 2026-12-25, then three it gives no date
 * (`MisMV2`, the *Dragon Delves* charms and a *Heroes' Feast* deck). A newer
 * book is placed by its date, or named in the import's Notice.
 */
const SOURCES_2024 = codes(`
  ABH AU AUD BQDD BQGT CABOMP DDE DRDE-ACFAS DRDE-BD DRDE-BTS DRDE-DAS DRDE-DOTSC DRDE-FWTVC
  DRDE-SD DRDE-TDON DRDE-TFV DRDE-TWOO EFA FFOTR FRAIF FRHOF HBTD HFLOTT HOTB ICC LFL NF PL RHW
  RWG SCOEE SOS UTHFTLH WOW WTTHC XDMG XMM XPHB XSAC XSCREEN XSCREENRHW XSCREENWOW
  DRDE HFDOMM MISMV2
`)

/**
 * The 2014-rules sources, dated and then undated. Being here changes no
 * edition, `5.0e` being the default: it is what keeps a known book out of the
 * Notice when its dates are not in reach.
 */
const SOURCES_2014 = codes(`
  AAG AATM AI AITFR-AVT AITFR-DN AITFR-FCD AITFR-ISF AITFR-THP AL AWM AZFYT BAM BGDIA BGG BMT CM
  COA COS CRCOTN DC DD DIP DITLCOT DMG DMTCRG DOD DOSI DSOTDQ EFR EGW ERLW FS FTD GGR GOS GOTSF
  HAT-TG HF HFFOTM HFSTCM HFTT HOL HOTDQ IDROTF IMR JTTRC KFTGV KKW LK LLK LMOP LOX LR LRDT MABJOV
  MCV1SC MCV4EC MGELFT MM MOT MPMM MPP MTF NRH-ASS NRH-AT NRH-AVITW NRH-AWOL NRH-COI NRH-TCMC
  NRH-TLT OGA OOTA OOW PABTSO PAF PHB PIP POTA PSA PSD PSI PSK PSX PSZ QFTIS RMBRE RMR ROT RTG SAC
  SATO SCAG SCC SCC-ARIR SCC-CK SCC-HFMT SCC-TMM SCREEN SCREENDUNGEONKIT SCREENSPELLJAMMER
  SCREENWILDERNESSKIT SDW SJA SKT SLW TCE TD TFTYP-ATG TFTYP-DIT TFTYP-TFOF TFTYP-THSOT TFTYP-TOH
  TFTYP-TSC TFTYP-WPM TLK TOA TOFW TOR TTP US VEOR VGM VNOTEE VRGR WBTW WDH WDMM XGE XMTS
  EEPC EET ESK HAT-LMI MCV2DC MCV3MC MFF MISMV1 ROTOS SADS SRD TFTYP UATHEMYSTICCLASS VD
`)

/** `YYYY-MM-DD` by upper-cased source code. */
export type PublicationDates = ReadonlyMap<string, string>

/**
 * Reads the dates out of a parsed `books.json` (`book`) or `adventures.json`
 * (`adventure`). An entry with no source or no date is left out.
 *
 * @param data A parsed JSON file.
 * @returns Source code and date pairs, none when the file is something else.
 */
export function publicationDatesIn(data: unknown): [string, string][] {
  if (!data || typeof data !== 'object') return []
  const { book, adventure } = data as Record<string, unknown>
  return [book, adventure].flatMap(list => isUnknownArray(list) ? list : []).flatMap((entry: unknown): [string, string][] => {
    if (!entry || typeof entry !== 'object') return []
    const { source, published } = entry as Record<string, unknown>
    if (typeof source !== 'string' || typeof published !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(published)) return []
    return [[source.trim().toUpperCase(), published]]
  })
}

/**
 * 5etools' own mark, on a record or in a homebrew file's `_meta.edition`.
 *
 * @param mark `one`, `classic`, or anything else.
 * @returns The edition it states, or `null`.
 */
export function markedEdition(mark: unknown): Edition | null {
  if (mark === 'one') return '5.5e'
  return mark === 'classic' ? '5.0e' : null
}

/**
 * The edition of a book, by its date and then by the built-in lists.
 *
 * @param source The 5etools source code, such as `XPHB`, in any case.
 * @param dates The dates the import could read, if any.
 * @returns The edition, or `null` for a book nothing places.
 */
export function bookEdition(source: string, dates?: PublicationDates): Edition | null {
  const code = source.trim().toUpperCase()
  const published = dates?.get(code)
  if (published) return published >= RULES_2024_PUBLISHED ? '5.5e' : '5.0e'
  if (SOURCES_2024.has(code)) return '5.5e'
  return SOURCES_2014.has(code) ? '5.0e' : null
}

/**
 * The edition a record's note states: the one the coordinator worked out, or,
 * for a record mapped on its own, its mark and the built-in lists. The class
 * and species readers compare the value between notes, so it is always one of
 * the two (MYDND-287).
 *
 * @param record A resolved record.
 * @returns `5.5e` or `5.0e`.
 */
export function editionOf(record: FiveEToolsRecord): Edition {
  const known = record[EDITION_MARK]
  if (known === '5.5e' || known === '5.0e') return known
  return markedEdition(record.edition) ?? bookEdition(typeof record.source === 'string' ? record.source : '') ?? '5.0e'
}
