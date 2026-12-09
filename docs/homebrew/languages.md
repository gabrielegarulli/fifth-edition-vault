# Languages

[Back to the index](index.md)

A language note adds a language a character can learn. The character builder's
language pickers read your Languages folder and the Homebrew folder, so once the
note is saved it is offered wherever a species, a background, a class or a feat
lets a character choose one: a **Standard** language to a background's two picks,
any language to "one language of your choice". Like a condition, a language is
prose: the whole note is a `title` and a body, and the rest is what the
Languages page shows and filters on.

## The smallest language that works

<!-- template: language.minimal.md -->
````markdown
---
title: "Emberspeech"
source: "Homebrew"
tags:
  - "language"
---

# Emberspeech

A tongue of crackles and hisses, spoken by salamanders.
````

## Every key the plugin reads

<!-- template: language.full.md -->
````markdown
---
title: "Emberspeech"
source: "Homebrew"
edition: "5.5e"
type: "language"
language_type: "exotic"
script: "Ignan"
typical_speakers:
  - "Salamanders"
  - "Fire giants"
origin: "The Elemental Plane of Fire"
tags:
  - "language"
  - "homebrew"
aliases:
  - "Emberspeech"
---

# Emberspeech

*Exotic language*

A tongue of crackles and hisses, written in soot. Salamanders and fire giants
speak it; a character who knows Primordial can follow its gist.
````

- `language_type` is the table it is on: `standard`, `rare`, `exotic` or
  `secret`. Only a `standard` one is offered to a background's two picks;
  without one it is offered only where any language will do.
- `typical_speakers` is a list, one name per line.
- `script` and `origin` are shown on the Languages page and searched.

## Mistakes to avoid

- **No `title`, no language.** The note is skipped, as a template would be.
- **Do not name it after a language the rules already have.** A note called
  Elvish is offered once, the 2024 note first: yours would be the one hidden.
- **A language is never a secret one by its table alone.** Druidic and'
  Thieves' Cant are known only from a class feature, and the pickers never
  offer either, whatever its note says.
