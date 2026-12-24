---
title: Human
source: SRD 5.2.1
edition: SRD 5.2.1
size: Small or Medium
speed: 30 ft.
creature_type: humanoid
tags:
  - species
  - size/small
  - size/medium
  - srd-5-2-1
aliases:
  - Human
export_hash: sha256-46c960310d5d
---

# Human

*Small or Medium, 30 ft. | Source: SRD 5.2.1*

**Resourceful.** You gain Heroic Inspiration whenever you finish a Long Rest.

**Skillful.** You gain proficiency in one skill of your choice.

**Versatile.** You gain an Origin feat of your choice (see "Feats"). Skilled is recommended.

```vault-species
traits:
  - key: resourceful
    name: Resourceful
    text: You gain Heroic Inspiration whenever you finish a Long Rest.
    effects:
      - type: rest_recovery
        rest: long_rest
        recovers: heroic_inspiration
  - key: skillful
    name: Skillful
    text: You gain proficiency in one skill of your choice.
  - key: versatile
    name: Versatile
    text: You gain an Origin feat of your choice (see "Feats"). Skilled is recommended.
proficiencies:
  - kind: skill
    key: skill
    count: 1
feat:
  count: 1
  kinds:
    - origin
```
