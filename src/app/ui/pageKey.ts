import {
  BUILDER_EDIT_PREFIX,
  CHARACTER_SHEET_PREFIX,
  CONVERT_PREFIX,
  NOTE_BUILDER_PREFIX,
  NOTE_EDIT_PREFIX,
} from '../../platform'

/**
 * Which entry of the pages' table a path is. The exact match first, then the
 * parameterised routes. A character sheet is addressed by its note's *path* —
 * characters are identified by frontmatter and may live anywhere, so there is
 * no folder to make a slug unique against. The page reads the pathname itself;
 * see its own note on why not `useParams`.
 *
 * The builder's edit route and the conversion review share the sheet's prefix,
 * so they are matched first. Both editions have the review: it takes a saved
 * file where it cannot fetch (MYDND-257).
 */
export function pageKey(pathname: string, pages: Record<string, unknown>): string {
  if (Object.hasOwn(pages, pathname)) return pathname
  if (pathname.startsWith(BUILDER_EDIT_PREFIX)) return 'builder'
  if (pathname.startsWith(CONVERT_PREFIX)) return 'convert'
  if (pathname.startsWith(CHARACTER_SHEET_PREFIX)) return 'sheet'
  if (pathname.startsWith(NOTE_BUILDER_PREFIX) || pathname.startsWith(NOTE_EDIT_PREFIX)) return 'noteBuilder'
  return pathname
}
