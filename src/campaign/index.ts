// The campaign domain's pure surface (MYDND-384): the campaigns, the activity
// log and session notes, and what a campaign's rename moves. Out of `platform`,
// where they sat only because many domains need them. Nothing here reaches
// React or obsidian. Rules: scripts/eslint-domain-order.mjs.

export {
  ACTIVITY_KINDS,
  type ActivityEntry,
  type ActivityKind,
  createActivity,
  dayKey,
  logDay,
  type LoggedEntry,
  type SessionNoteRow,
} from './store/activity'
export { type CampaignDependant, reboundChoice } from './model/rename'
export {
  type ActiveCampaignRules,
  activeCampaignRules,
  type Campaign,
  CAMPAIGNS_FOLDER,
  createCampaigns,
  DEFAULT_CAMPAIGN_RULES,
  resolveCampaignId,
} from './store/campaigns'
export { LOG_DEPENDANT, renameCampaign } from './store/rename'
