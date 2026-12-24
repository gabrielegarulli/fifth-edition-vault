// The campaign domain's host surface (MYDND-384): its provider and hooks, and
// the rename watcher. The pure half is index.ts. Rules:
// scripts/eslint-domain-order.mjs.

export { CampaignProvider, useCampaignHost, useOptionalCampaignHost } from './ui/context'
export { registerCampaignRenames } from './obsidian/renames'
export { useActiveCampaign, useCampaigns, useMagicEconomy, useSourcesOff } from './ui/hooks/useCampaigns'
