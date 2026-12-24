// What the gm keys by a campaign's name (MYDND-384): the running encounter and
// its saved presets, which a campaign's rename moves with it.

import type { CampaignDependant } from '../../campaign'
import { ENCOUNTERS_FOLDER } from './encounter'
import { ENCOUNTER_PRESETS_FOLDER } from './encounterPresets'

/**
 * The encounter (`encounters/<campaign>.md`) and the saved encounters
 * (`encounters/presets/<campaign>.md`), for `campaign`'s `renameCampaign`.
 * `campaign` sits below `gm` and so cannot name them; the plugin hands these
 * in beside the log.
 */
export const GM_CAMPAIGN_DEPENDANTS: readonly CampaignDependant[] = [
  { label: 'the encounter', path: campaignId => `${ENCOUNTERS_FOLDER}/${campaignId}.md` },
  { label: 'the saved encounters', path: campaignId => `${ENCOUNTER_PRESETS_FOLDER}/${campaignId}.md` },
]
