// The spellEffects domain's pure surface (MYDND-319): what other domains import
// from model/. React and the Obsidian edges are host.ts.
// Rules: scripts/eslint-domain-order.mjs.

export { SCENE_EFFECTS_KEY, sceneEffectsOf, withSceneEffect, type SceneEffect } from './model/sceneEffect'
export { toppleDc } from './model/condition'
export { describeAnimation, spellAnimation } from './model/animation'
export { DEFAULT_CLIP_FOLDER } from './model/clip'

export { effectiveSpeeds } from './model/movement'
