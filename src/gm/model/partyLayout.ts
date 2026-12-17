/**
 * Where `/gm/party` switches from the narrow board to the wide one, in px of
 * the page's own width (the pane is the viewport, so `useElementWidth`, never a
 * media query).
 *
 * **The wide board is a fixed grid beside a fixed aside**, so this is
 * arithmetic, not taste. `.bst-prow` in `styles/gm.css` is five columns, four
 * of them fixed, plus its gaps, padding and border; `.bst-party-main` pads it
 * on both sides; `.bst-party-aside` is 320px beside it. Their sum is 1104px,
 * and below it the rows scroll sideways (MYDND-360: it was 900, and from 900 to
 * 1103px every row overflowed its column). The second column, the HP bar and its
 * controls, is `minmax(0, 1fr)`: its buttons wrap, but its 84px amount input
 * does not shrink, so it needs 84px of its own, or the input spills over the
 * passives with nothing overflowing. That makes 1188px; the 12px above it
 * leaves room for a vertical scrollbar on the rows' scroller.
 *
 * `partyLayout.test.ts` reads those rules out of `styles/gm.css` and holds this
 * at or above their sum, so widening a column without moving this fails a test
 * rather than a screenshot.
 */
export const PARTY_WIDE_WIDTH = 1200
