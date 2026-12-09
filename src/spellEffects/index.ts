// The spellEffects domain's pure surface (MYDND-319): what other domains import
// from model/. React and the Obsidian edges are host.ts.
// Rules: scripts/eslint-domain-order.mjs.

export {
  DELIVERIES,
  LOOKS,
  SCENE_EFFECTS_KEY,
  defaultEffect,
  describeEffect,
  effectFor,
  effectKey,
  parseSceneEffect,
  sceneEffectsOf,
  withSceneEffect,
  type Delivery,
  type EffectKind,
  type SceneEffect,
} from './model/sceneEffect'
export { toppleDc } from './model/condition'
export { describeAnimation, spellAnimation, type SpellAnimation } from './model/animation'
export { DEFAULT_CLIP_FOLDER, type ClipEntry } from './model/clip'

export {
  effectiveSpeeds,
  hexVertices,
  isHexGrid,
  normaliseGridKind,
  pointInPolygon,
  reachableCells,
  type DiagonalRule,
  type EffectiveMovement,
  type GridKind,
  type RawMapFeature,
  type ReachableCell,
  type ReachableResult,
} from './model/movement'
