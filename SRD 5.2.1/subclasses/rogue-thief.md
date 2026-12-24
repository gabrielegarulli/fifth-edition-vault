---
title: Thief
class: Rogue
source: SRD 5.2.1
edition: SRD 5.2.1
type: subclass
subclass_title: Rogue Subclass
tags:
  - subclass
  - subclass/rogue
  - srd-5-2-1
aliases:
  - Thief
  - "Rogue: Thief"
  - Thief (Rogue)
export_hash: sha256-fadf91587463
---

# Thief
*Subclass for [[rogue|Rogue]] (Rogue Subclass) | Source: SRD 5.2.1*

### Archetype Feature Milestones

| Level | Features Unlocked |
| :---: | :--- |
| **3rd** | Fast Hands, Second-Story Work, Thief |
| **9th** | Supreme Sneak |
| **13th** | Use Magic Device |
| **17th** | Thief's Reflexes |

## Subclass Features

### Level 3: Fast Hands

As a Bonus Action, you can do one of the following.

#### Sleight of Hand

Make a Dexterity (Sleight of Hand) check to pick a lock or disarm a trap with Thieves' Tools or to pick a pocket.

#### Use an Object

Take the Utilize action, or take the Magic action to use a magic item that requires that action.

### Level 3: Second-Story Work

You've trained to get into especially hard-to-reach places, granting you these benefits.

#### Climber

You gain a Climb Speed equal to your Speed.

#### Jumper

You can determine your jump distance using your Dexterity rather than your Strength.

### Level 3: Thief

*Hunt for Treasure as a Classic Adventurer*

A mix of burglar, treasure hunter, and explorer, you are the epitome of an adventurer. In addition to improving your agility and stealth, you gain abilities useful for delving into ruins and getting maximum benefit from the magic items you find there.

*See Subclass Feature: **Fast Hands***

*See Subclass Feature: **Second-Story Work***

### Level 9: Supreme Sneak

You gain the following Cunning Strike option.

#### Stealth Attack (Cost: 1d6)

If you have the Hide action's [[Invisible]] condition, this attack doesn't end that condition on you if you end the turn behind Three-Quarters Cover or Total Cover.

### Level 13: Use Magic Device

You've learned how to maximize use of magic items, granting you the following benefits.

**Attunement.** You can attune to up to four magic items at once.

**Charges.** Whenever you use a magic item property that expends charges, roll 1d6. On a roll of 6, you use the property without expending the charges.

**Scrolls.** You can use any Spell Scroll, using Intelligence as your spellcasting ability for the spell. If the spell is a cantrip or a level 1 spell, you can cast it reliably. If the scroll contains a higher-level spell, you must first succeed on an Intelligence (Arcana) check (DC 10 plus the spell's level). On a successful check, you cast the spell from the scroll. On a failed check, the scroll disintegrates.

### Level 17: Thief's Reflexes

You are adept at laying ambushes and quickly escaping danger. You can take two turns during the first round of any combat. You take your first turn at your normal Initiative and your second turn at your Initiative minus 10.

```vault-subclass
name: Thief
short_name: Thief
class_name: Rogue
class_source: SRD 5.2.1
source: SRD 5.2.1
data:
  subclassFeatures:
    - Thief|Rogue|SRD|Thief|SRD|3
    - Supreme Sneak|Rogue|SRD|Thief|SRD|9
    - Use Magic Device|Rogue|SRD|Thief|SRD|13
    - Thief's Reflexes|Rogue|SRD|Thief|SRD|17
features:
  - name: Fast Hands
    level: 3
    description: |-
      As a Bonus Action, you can do one of the following.

      #### Sleight of Hand

      Make a Dexterity (Sleight of Hand) check to pick a lock or disarm a trap with Thieves' Tools or to pick a pocket.

      #### Use an Object

      Take the Utilize action, or take the Magic action to use a magic item that requires that action.
  - name: Second-Story Work
    level: 3
    description: |-
      You've trained to get into especially hard-to-reach places, granting you these benefits.

      #### Climber

      You gain a Climb Speed equal to your Speed.

      #### Jumper

      You can determine your jump distance using your Dexterity rather than your Strength.
    data:
      effects:
        - type: speed
          mode: climb
          equalsWalk: true
  - name: Thief
    level: 3
    description: |-
      *Hunt for Treasure as a Classic Adventurer*

      A mix of burglar, treasure hunter, and explorer, you are the epitome of an adventurer. In addition to improving your agility and stealth, you gain abilities useful for delving into ruins and getting maximum benefit from the magic items you find there.

      *See Subclass Feature: **Fast Hands***

      *See Subclass Feature: **Second-Story Work***
  - name: Supreme Sneak
    level: 9
    description: |-
      You gain the following Cunning Strike option.

      #### Stealth Attack (Cost: 1d6)

      If you have the Hide action's Invisible condition, this attack doesn't end that condition on you if you end the turn behind Three-Quarters Cover or Total Cover.
  - name: Use Magic Device
    level: 13
    description: |-
      You've learned how to maximize use of magic items, granting you the following benefits.

      **Attunement.** You can attune to up to four magic items at once.

      **Charges.** Whenever you use a magic item property that expends charges, roll 1d6. On a roll of 6, you use the property without expending the charges.

      **Scrolls.** You can use any Spell Scroll, using Intelligence as your spellcasting ability for the spell. If the spell is a cantrip or a level 1 spell, you can cast it reliably. If the scroll contains a higher-level spell, you must first succeed on an Intelligence (Arcana) check (DC 10 plus the spell's level). On a successful check, you cast the spell from the scroll. On a failed check, the scroll disintegrates.
    data:
      effects:
        - type: attunement_limit
          amount: 4
  - name: Thief's Reflexes
    level: 17
    description: You are adept at laying ambushes and quickly escaping danger. You can take two turns during the first round of any combat. You take your first turn at your normal Initiative and your second turn at your Initiative minus 10.
```
