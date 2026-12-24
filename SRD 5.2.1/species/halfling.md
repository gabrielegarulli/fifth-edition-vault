---
title: Halfling
source: SRD 5.2.1
edition: SRD 5.2.1
size: Small
speed: 30 ft.
creature_type: humanoid
tags:
  - species
  - size/small
  - srd-5-2-1
aliases:
  - Halfling
export_hash: sha256-3473d95cd00f
---

# Halfling

*Small, 30 ft. | Source: SRD 5.2.1*

**Brave.** You have Advantage on saving throws you make to avoid or end the [[Frightened]] condition.

**Halfling Nimbleness.** You can move through the space of any creature that is a size larger than you, but you can't stop in the same space.

**Luck.** When you roll a 1 on the d20 of a D20 Test, you can reroll the die, and you must use the new roll.

**Naturally Stealthy.** You can take the Hide action even when you are obscured only by a creature that is at least one size larger than you.

```vault-species
traits:
  - key: brave
    name: Brave
    text: You have Advantage on saving throws you make to avoid or end the Frightened condition.
  - key: halfling_nimbleness
    name: Halfling Nimbleness
    text: You can move through the space of any creature that is a size larger than you, but you can't stop in the same space.
  - key: luck
    name: Luck
    text: When you roll a 1 on the d20 of a D20 Test, you can reroll the die, and you must use the new roll.
    effects:
      - type: dice_intervention
        mode: reroll
        sides: 20
        on:
          - 1
        scope:
          - attack
          - check
          - save
          - initiative
        prompt: "Luck: reroll the 1? You must use the new roll."
  - key: naturally_stealthy
    name: Naturally Stealthy
    text: You can take the Hide action even when you are obscured only by a creature that is at least one size larger than you.
```
