// The spellEffects domain's host surface (MYDND-201): what other domains import from
// ui/ and obsidian/ — React, and the Obsidian edges. The pure half is index.ts.
// Rules: scripts/eslint-domain-order.mjs.

export { CastButton, type CastOption, castOptions } from './ui/CastButton'
export { PushButton } from './ui/PushButton'
export { EffectPicker, SceneEffectsProvider, type SceneEffects } from './ui/EffectPicker'
export { ReactionPrompt } from './ui/ReactionPrompt'
export { ClipLibraryProvider } from './ui/ClipBrowser'
export { SpellAnimationsProvider, useSpellAnimations } from './ui/SpellAnimations'
export { MapPicksProvider } from './ui/MapPicks'
export { registerMapCleanup } from './obsidian/onTheMap'
export { registerTokensFollowSheets } from './obsidian/followSheet'
export { vaultClipLibrary, type ClipLibrary } from './obsidian/clips'
export { StrikeButton } from './ui/StrikeButton'
export { MovementRangeProvider, MovementSpeed, MovementSpeedCell, useMovementRange } from './ui/MovementRange'
