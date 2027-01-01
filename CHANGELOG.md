# Changelog

## 0.9.0 - Limited uses on the features of an Atlas card, whole feature texts, and safer token imports
2027-01-01

### New

**On a character's Atlas VTT card, with Atlas 0.25 or later**

- With version 6 of the community "5e (2024) Character Sheet" template, uses that come back on a long rest sit on the class feature, species trait or feat they belong to. A press on the card reaches the sheet, and a use spent on the sheet reaches the card. Uses that a short rest gives back stay in the counters block
- The same template shows a counter for free casts, such as Mystic Arcanum or a feat's free spell, and the saving throws
- Long feature texts are no longer cut short. To bring every card up to date at once, press Apply beside "Apply to every character now" in the settings

**Import to Atlas, with Atlas 0.24 or later**

- A monster that already has a token in Atlas's library gets no second one, and a notice names the collection it is in
- When a monster's art is newer than its token's, it offers to give the token the new art
- A notice says so when Atlas makes no token

**For other plugins**

- Another plugin can give a rest or Exhaustion to your characters, and undo it. ARCHITECTURE.md in this plugin's repository describes how

### Changed

- If you use the same vault on two computers, update Atlas VTT on both. An Atlas older than 0.25 shows a blank card for a character with long texts, until you update it or save the character there. No text is lost

### Fixed

- On the sheet's Combat tab, a weapon's text stays readable in a narrow pane: its buttons move to a line of their own

## 0.8.0 - Timers and legendary actions on the Encounter page, and a place in Atlas VTT's updates window
2026-12-28

### New

**On the Encounter page**

- Timer on any row of a running fight counts down a condition, a spell or anything you name, to the start or end of a turn. When time is up it asks End or Keep, and nothing ends by itself
- Legendary actions and resistances are counted on the monster's row. The actions come back at the start of its turn, and "In its lair" uses the lair numbers. A monster already in a fight gets its counter once you add it again

**On the character sheet**

- "Recharge at dawn", under Items in the Inventory tab, rolls the charges of every spent item in one press

**With Atlas VTT 0.25 or later**

- Atlas's updates window lists Fifth Edition Vault with these notes, and tells you when a new version is out. The plugin's own hourly check stops while Atlas does it. Switch off "Check for updates" in the settings to stay out of that window

### Changed

- The session log's day starts at 5 in the morning, so a game that runs past midnight stays on one page
- "+ Party" on the Encounter page skips anyone already in the fight

### Fixed

**Characters**

- Saving in the builder, at a level up or in the sheet's editors keeps a choice made in the note since you opened it, and says so when both changed the same one
- A note with a code block that has a title or options on its first line no longer loses track of the hit points below it

**At the table**

- When XP or a rest fails for one character, the others still get it, and the Party page names who missed it, with Try again
- Removing the last combatant on its own turn starts the next round
- Voice control finds the Recharge and CR buttons by the words on them

## 0.7.0 - A full character card in Atlas VTT, attack spells that roll to hit, and many fixes
2026-12-27

### New

**On the Atlas VTT card**

- With the "5e (2024) Character Sheet" template, the spell tabs fill with your cantrips and prepared spells, and the lists fill with your class features, species traits and feats, homebrew included
- A list you typed or edited in Atlas is left alone, and Apply in the settings names it
- Spell slots, class resources, Hit Dice, death saves and Heroic Inspiration spent on the card now reach your sheet
- Atlas's Short rest gives back class resources too

**Spells on an Atlas VTT map**

- Every spell that attacks as it is cast rolls to hit against the target's AC, can be a critical hit, and takes its damage off the token. Poison Spray, Ice Knife, Acid Arrow, Arcane Sword and Conjure Fey are the new ones in the SRD, and homebrew spells are read from their text
- Vampiric Touch asks for its target

### Changed

- An update of the SRD notes now reaches a note whose properties alone were corrected. If you skipped the thirteen spells from 0.6.0, there is nothing to delete: run "Install or update SRD 5.2.1 rules notes" again. A property you changed, added or removed stays as you left it
- Pages read their notes again only when a note they use changes, so saving another note or rolling dice no longer makes them pause
- The Shop pays half price for mundane gear, and full value for gems, art objects and trade goods
- The Party check counts each monster's resistances, immunities and vulnerabilities, so some fights now rate harder

### Fixed

**The SRD notes**

- Five monsters have a missing legendary action back, the Lich's Frightening Gaze among them
- 23 monsters no longer list their spells twice
- Dwarves have their Resistance to Poison damage. Update the notes, then press Rebuild sheet on a Dwarf made before this version
- The Giant Fly, the Seahorse and the Shrieker Fungus are worth 0 XP, Goodberry has a range of Self, and the Priest shows its spell save DC

**Characters**

- A species' own resistances and its climb, swim, burrow and fly speeds reach the sheet
- An Incapacitated character, or one at 0 hit points, cannot start concentrating
- A level always gives at least 1 hit point
- A character killed outright shows three failed death saves on its Atlas card
- Swapping Lessons of the First Ones away at a level up takes its feat with it
- Damage and healing you typed stay in the box until they are saved
- In the builder, picking one companion and then another keeps the second, and a feat keeps its answers when a save fails

**Homebrew and imported spells**

- A spell rolls the damage it deals as it is cast. Damage that comes on a later turn waits for it
- A save where success and failure deal different dice gives each target its own, with its own condition
- "Up to three creatures" asks for up to three targets

**The 5etools importer**

- Books with the 2024 rules are no longer labelled 5.0e. Import them again to correct the notes you have
- A monster keeps every subtype, "Typically" before its alignment, and its own XP
- A legendary monster keeps the XP for its lair, which newer 5etools files write another way
- Class tables, multiclassing and backgrounds no longer show raw tags like {@item}
- More spells get their damage dice, from books that do not mark them

**Pages**

- On the Encounter page, the + Condition menu works with the keyboard on Windows
- Hit points written as "66 (12d8+12)" are read as 66 in the turn order
- The Party check names a monster whose hit points it cannot read, instead of giving it 1
- A page that cannot read your characters says so
- Languages have an Edit button, and the Monsters page and the search find subtypes
- A new campaign never replaces a note with the same name

## 0.6.0 - The 2024 rules at the table, spells that land on the map, and a search that knows your features
2026-12-24

### New

**On the sheet**

- Rerolls are offered after the roll: Heroic Inspiration, Indomitable and Halfling Luck. Reliable Talent raises a low die by itself, and the log says so
- Dying follows the rules: damage at 0 hit points marks a failed death save, two on a critical hit, massive damage kills outright, and a death save rolls with your bonuses and writes its own result
- A multiclass caster has a spell list, limits, ability and save DC for each class, and a Warlock's Pact slots are counted apart
- Every spell row shows its save DC or its attack bonus
- New rows and counters for Divine Spark, Cunning Strike, Patient Defense, Step of the Wind, Relentless Rage, Wild Resurgence, Tactical Mind, Memorize Spell and Nature Magician
- Innate Sorcery is a switch, with Advantage on Sorcerer spell attacks and +1 to the save DC
- A Druid learns its Known Forms, and Wild Shape offers those
- "Bloodied" is written beside the hit points at half or fewer
- Carrying capacity, when the campaign's settings turn it on

**Spells and strikes on an Atlas VTT map**

- A hit on a character's token reaches the character's note, after its resistances, and the token follows the sheet's hit points however they change
- Sacred Flame, Hellish Rebuke, Disintegrate and other single-target spells roll the target's save and take the right hit points
- Chain Lightning, and spells such as Hold Person cast with a higher slot, ask for every target, each with its own save
- Every smite takes its damage off the creature that was hit, with a switch for a critical hit
- An Emanation moves with its caster. Cover, Evasion, Magic Resistance and Counterspell count
- A public roll a player makes in Atlas Online gets a line in the campaign's log

**Search**

- Class, subclass and species features, such as Sneak Attack or Stonecunning, with their text and the level they come at
- Weapon masteries and properties with the weapons that have them, the rules glossary, and your saved encounters

**The Encounter page**

- Initiative rolls count the sheet's bonuses and conditions, and a combatant can be marked surprised
- Swap two places in the turn order, for a tie or for Alert

**Campaigns**

- Magic item prices: choose the plugin's own list or the 2024 DMG's, in the campaign's settings
- A consumable magic item is worth half its rarity's price

**Narrow panes**

- Every catalog filter is in a Filters menu, and a page can keep its cards or compact rows at any width, by SainHT

**Homebrew and errors**

- The Monsters page offers to repair, in one click, monsters whose art Atlas VTT could not see
- An error on screen ends in a six-character report code. Send it with a bug report and we can find the exact place

### Changed

- To get the corrected rules notes, run "Install or update SRD 5.2.1 rules notes". A note you have edited is left alone
- Thirteen spell notes changed only in their properties, which an update does not touch: Acid Arrow, Arcane Hand, Conjure Elemental, Fire Shield, Flame Strike, Forbiddance, Ice Knife, Ice Storm, Meteor Swarm, Prismatic Spray, Prismatic Wall, Spirit Guardians and Storm of Vengeance. Delete those notes, then run the command again to get them
- Press Rebuild sheet once on a character made before this version, after updating the notes, to give it the new counters, rerolls and Pact slots
- The builder checks multiclass and feat prerequisites and says which are not met. They are warnings, never a block
- Two features that are not in the SRD are gone from the Barbarian and Ranger notes

### Fixed

**Rules**

- A Short Rest keeps temporary hit points, and any healing clears the death saves
- Invisible gives Advantage on Initiative and Incapacitated gives Disadvantage. Incapacitated also ends concentration
- Paladin and Ranger levels round up for a multiclass character's spell slots
- A repeatable feat taken twice counts twice, and Resilient gives its saving throw
- Levelling up keeps the languages you pick and the feat from Lessons of the First Ones
- Dart uses the better of Strength and Dexterity, Unarmed Strike shows its save DC, and a Heavy weapon has Disadvantage below 13
- A Druid is offered no flying form before level 8
- A shield you are not trained with gives no AC, and costs nothing else
- The XP bar starts from the level you have reached

**Spells**

- Flame Strike, Ice Storm and Meteor Swarm roll both kinds of damage
- Acid Arrow, Conjure Elemental and other spells roll their extra dice from a higher slot
- Web, Sleet Storm, Spike Growth and other lasting areas no longer hurt everyone as they are cast
- Turning the plugin off, or closing the map or the sheet, clears what it drew and cancels a spell still waiting for a target

**Characters and items**

- Saving, levelling up or rebuilding a character writes its AC and attacks for Atlas VTT with the gear it wears
- A character whose gear raises its hit points drops at 0 on the sheet, and not before
- Removing or giving away worn gear takes its AC and attacks with it
- Saving a starting kit again after a failure no longer hands the items out twice

**Monsters**

- Monsters imported from 5etools keep their spell slots, vulnerabilities, mythic actions, bonus actions and alignment
- An AC with a note, like "18 (natural armor)", is read as 18
- An open monster keeps its buttons on screen

**Pages**

- A note that cannot be read says so, instead of leaving the page loading
- A saved encounter asks before it is deleted, and the Shop and Party pages keep what you typed when a save fails
- Clear filters forgets every filter, and a box in the settings saves once, when you finish typing

## 0.5.0 - A menu down the side, one window for settings, and a fuller Encounter page
2026-12-17

### New

**A menu down the side, and one place for settings**

- Over 760px wide, every page is one click away in a rail down the left, expanded or slim. ≡ collapses it, and on a slim pane it opens as a drawer
- On a phone, the bottom tabs are the menu's first sections, and a section of several pages opens as a sheet
- Settings › Menu: add, rename, re-icon, reorder and delete sections, and put every page where you want it
- Every setting is in one window over the pane, with a search, opened from the bar, the menu or /settings
- Pick a base look (including the new Parchment), an accent, the titles font, the colours of damage, healing and temporary HP, and the icon and colour of each spell school, creature type, damage type, condition and rarity. Export a look to share it, and import one

**Search from anywhere**

- Ctrl/Cmd+K focuses the search while a plugin tab is active
- A "Search the vault" command, with no default hotkey, so you can bind one that works anywhere in Obsidian
- Ctrl/Cmd-click a result to open it in a new tab, a split or a window

**The Encounter page**

- Conditions and concentration on every combatant. Damage to a concentrating creature asks for its Constitution save
- A character's hit points and conditions stay in step with their sheet
- Save an encounter as a preset and load it into the tracker in one click
- A creature added mid-fight, or whose initiative you correct, takes its place in the turn order
- The Party check, by Kerem Er: the fight played out from the sheets and stat blocks, attack by attack, with how many rounds it lasts, what share of the party's hit points it costs, who can drop in one turn, and a challenge rating from the monsters' own numbers. A second verdict counts the party's healing and damage reduction

**The Shop**

- Sell mundane gear from the Items catalog alongside magic items, at book price
- Ring up any custom good or service at a price you set

**Homebrew monsters**

- New homebrew monster, with Edit, on the Monsters page. The note opens with a stat block Atlas VTT can read

**Characters**

- Exhaustion is a level from 0 to 6, as in the 2024 rules: −2 per level on every d20 Test and −5 ft of speed per level, and a long rest removes one level. The sheet and the Party page each have a −/+ control
- A character built in the plugin can have its maximum hit points set by hand, on the Class step
- An imported class or subclass whose 5etools data lists invocations, maneuvers, metamagic or other optional features now asks for them in the builder and on level-up

**Session notes**

- Any session note previews when picked, not only the newest 24
- A filter by title, date, month or session number

### Changed

- Re-convert from D&D Beyond keeps the effect chosen for each spell and attack, your weapon masteries and the portrait, instead of losing them
- A feat imported from 5etools has the same prerequisite line as the SRD notes: alternatives read as "Strength or Dexterity 13+", and armour, spellcasting, proficiency and species prerequisites are no longer left out
- Pages open and refresh faster: a catalog reads its folder once per change to it, and a roll no longer rebuilds every catalog on an open sheet
- A long session's log no longer slows down with every roll

### Fixed

- The plugin's own animations play again: the sheet and drawer slides, the fades and the loading spinner
- Equipment picked from the catalog shows in an Atlas VTT character sheet, with its quantity and weight
- A D&D Beyond import never overwrites a different character's note of the same name. It is saved as "Name 2"
- A broken inventory, hit points, encounter or log block in a note is refused, with a message, instead of being saved over as empty
- Equipping, unequipping or transferring an item no longer undoes a change made to the bag a moment before, such as a potion just drunk
- The Shop and transfers take coin and items in one save, so a failure part-way loses nothing
- A Shop Settle that fails part-way can be retried without buying or paying twice
- An inventory row typed by hand with no id can be edited and removed, and "equipped: no" means not equipped
- Two writes to the same new note, such as a day's first two log lines, no longer refuse each other
- Settings changed on another device through Obsidian Sync or git are read again instead of being overwritten
- The Party page switches to its wide layout only when its rows fit
- A builder's text fields refuse a code block, which the note's own Edit would then refuse

## 0.4.0 - Search everything, five new pages, and the Atlas VTT map plays the rules
2026-12-08

### New

**Search from Home and from every page**

- Home is now one search box: spells, monsters, items, feats, species, conditions, pages, characters, session notes and the note builders
- Type chips narrow the results, and Enter shows a preview. Enter again opens the entry in its catalog
- Every other page has the same search in its bar. Press / to reach it
- A condition's name also lists what applies it, what protects against it and what mentions it

**Five new catalog pages**

- Species, Backgrounds, Conditions, Languages and Optional Features, in the nav, the command palette and the search
- The SRD 5.2.1 notes now include its 19 languages. Install or update the notes to get them
- The Conditions page also lists diseases

**Languages, end to end**

- The builder asks for the languages a class, subclass or feat grants, such as Thieves' Cant's extra language, and Druidic and Thieves' Cant are given without asking
- A language on the sheet and in a monster's stat block links to its note

**Monsters onto the Atlas VTT map**

- Import to Atlas on an open monster makes a linked Atlas VTT token in one click
- A monster with no art gets its creature type's token, or any image from your vault. A bulk pass gives art to every monster the filters show, and never replaces art
- Scale any monster to another challenge rating, from 0 to 30: hit points, AC, attacks, save DC and damage follow. A scaled monster goes into the encounter as scaled

**The Atlas VTT map plays the rules**

- Area spells such as Fireball, Burning Hands and Thunderwave place their template on the map, roll each creature's save, and apply damage, half on a success, and pushes
- A spell that deals damage or heals plays its own animation on the map, coloured by its damage type: a bolt to each target, or its area's shape. The spell catalog shows which animation a spell plays
- Spirit Guardians and other lasting areas can stay on the map. Each Emanation is cast around the caster in one click
- Spells and weapon masteries that impose conditions put them on the token, and a character's sheet gets them too. Condition immunities are respected
- Weapons and Unarmed Strike roll at a token: to hit against its AC, then damage after its defences, taken off its hit points. Thorn Whip, Lightning Lure and Grasp of Hadar pull
- A hit inside a target's Shield or Parry margin pauses with a prompt to use the reaction
- Click a speed on the sheet to show every square the character can reach, and where a Dash takes them, with walls and difficult terrain counted

**More homebrew note builders**

- New homebrew species, background, subclass and language, with Edit on each
- A feat's or species' effects can now grant a language
- A D&D Beyond conversion that meets a species, background or subclass your vault lacks creates a note for it

**The 5etools import reads more**

- Conditions, diseases and optional features, such as Eldritch Invocations, Metamagic and Fighting Styles
- An imported optional feature can be picked in the builder and on level-up
- Monsters copied from another book get their stats, and 2024 spells their classes. No note keeps raw 5etools markup
- Importing again updates the notes the import wrote, unless you edited them, and the import counts the reprints it skips

### Changed

- A condition on the sheet or the party page opens the Conditions page at that condition, with Back to where you came from
- Every page was audited for WCAG 2.2 AA: headings, focus rings, control borders and 320px layouts

### Fixed

- The lines explaining three settings groups show again on Obsidian 1.13 and later
- Converting a character no longer stops at a bare "File already exists."
- Undoing a Fireball's damage no longer brings its template back onto the map
- Bolts, areas and Shield barriers match the size Atlas VTT draws a Tiny, Small, Large or larger token
- A monster whose AC is only in its stat block is pushed and hurt when hit

## 0.3.1 - Import a D&D Beyond character by its link
2026-11-27

### New

**Import a D&D Beyond character by its link**

- Import a character on the Characters page takes the character's D&D Beyond link, or just its number, and opens the same review as Import from a file
- The character's sheet must be shared on D&D Beyond: Share → Anyone with the link
- The plugin asks D&D Beyond's character service for that one character, only when you press Import, and the README says so. The update check is its only other request
- Nothing is written until you convert, and its portrait isn't downloaded
- If something on your computer blocks the request, Import from a file still works without any network
- A character imported before, by its link or a file, is found again, and its card can Re-convert it

## 0.3.0 - Import from 5etools, build homebrew in a form, and a sheet that applies the rules
2026-11-27

### New

**Import from 5etools, by SainHT**

- Point Settings → 5etools at a 5etools folder or JSON file in your vault, and its spells, monsters, feats and items become notes in your homebrew folder, under 5etools
- A record already in SRD 5.2.1, or one whose note exists, is skipped, and the import says how many notes it wrote and skipped

**Homebrew notes from a form**

- New homebrew spell, feat, item, magic item and condition: a button on the Spells, Feats, Items and Magic Items pages, and a command for each kind
- Fill in the form and see the note as its catalog will show it, or as markdown
- Save writes one new note into your homebrew folder, never over an existing file, and checks it reads back with every field
- A feat's benefits and a magic item's worn effects are picked from a list, so they reach the sheet
- A homebrew spell, feat, item or magic item has Edit beside Open note, which opens it in the same form

**Import a D&D Beyond character from a saved file**

- Import from a file on the Characters page, with steps for saving the file from D&D Beyond. The plugin still contacts no server
- Feats, spells and items your vault doesn't have are listed as notes to create, and converting creates them in your homebrew folder for you to fill in
- Importing the same character again finds its note, and a converted character's card can Re-convert it

**Choices the builder now asks**

- A class's tool choices: a Bard's three instruments, a Monk's artisan's tools or instrument
- A class skill your background already gives is marked, and a tool both give asks for another, as the 2024 rules say
- Add to a character in the Feats catalog asks the feat's choices, such as Magic Initiate's spell list and spells, and can add a repeatable feat again

### Changed

**The sheet applies more of the rules**

- Class features: Second Wind, Wild Shape and Channel Divinity get one use back on a short rest and all on a long rest. Unarmored Defense uses the best formula you qualify for. Martial Arts works with Monk weapons
- Subclasses: the Champion's critical range shows on attack rows, and Remarkable Athlete gives initiative advantage. Elemental Affinity, Empowered Evocation and Disciple of Life add to spells, and Frenzy and Colossus Slayer add their dice
- A subclass that casts spells gets its spell save DC and attack when you level into it, and its own spell list when you add spells
- Feats: Great Weapon Fighting is offered on damage rolls, Savage Attacker on weapon damage only and you keep either roll, and Magic Initiate casts with its own ability, so a Fighter has a spell DC
- Boon of Truesight, Boon of the Night Spirit, Boon of Fate and Grappler apply on the sheet
- Magic weapons and armour use their base item, so a Dagger of Venom has dice and Dragon Scale Mail has an AC, and their stated bonuses count
- Attack rows show the weapon's properties, range, extra damage, its mastery and what it does, and the ammunition you carry
- Armour you aren't trained with, armour's Stealth disadvantage and worn items' own advantages reach the rolls
- A class's tool proficiencies reach the sheet
- "Its range increases by 60 feet" adds to a Darkvision you already have, and homebrew effects can say so

### Fixed

- Clearing a background no longer keeps its ability increases
- The monster template's fire immunity shows in the Bestiary, and the half-caster class template has spell slots at level 1
- A D&D Beyond import keeps the species' lineage, size, spellcasting ability and skill picks
- An item or magic item note using an item effect is no longer reported as a mistake
- The Bard's skills, the class tables and Shillelagh's damage read correctly in the SRD notes

## 0.2.0 - Every species choice, and your own homebrew
2026-11-19

### New

**Every species choice in the builder**

- A Goliath picks its Giant Ancestry and a Dragonborn its Draconic Ancestry, and the sheet shows the traits that choice gives
- A species that gives a skill, tool, language or weapon of your choice asks for it, and the ones it always gives reach the sheet too
- A Human picks the Origin feat Versatile gives, with its own choices, beside the background's
- An Elf's or Tiefling's lineage now gives what it says: the Drow's 120 ft Darkvision, the Wood Elf's 35 ft speed, each Fiendish Legacy's resistance
- A species trait that starts at a later level appears on the Features tab when you reach it, and a choice made at a later level is asked when you level up

**A tutorial for writing your own rules notes**

- A page for each kind of note: species, classes, subclasses, backgrounds, feats, spells, items, magic items, monsters and conditions
- Each page starts from the smallest note that works, then shows one with every key the plugin reads, and ends with the mistakes that kind invites
- "Effects, the short list" shows how to give a note benefits that land on the sheet
- Read it at github.com/gabrielegarulli/fifth-edition-vault, in docs/homebrew. The README links to it

**Your own rules notes**

- Put homebrew species, classes, subclasses, feats, spells, items and more in one folder, Homebrew by default, and every catalog and the builder read them. Change the folder under Settings → Note folders
- The command "Add homebrew templates" writes a short and a full template for each kind of note into a folder you choose. A subclass that casts spells has its own template
- An open note says what in it the plugin cannot use, such as a misspelled skill or an effect that does not exist, and so do the species and background cards in the builder
- When two notes have the same name, the catalog says which one it shows and which it hides

### Changed

- Characters are read from the character folder and its subfolders, and feats from the feats folder or the homebrew folder. A note outside them is no longer found, so move it into one
- A subclass's spell table reads as a sentence, such as "Choice of 2 Wizard evocation cantrips or level 1–2 spells"

### Fixed

- Resistances, immunities and speeds from items you wear now reach the sheet
- A Barbarian's and a Monk's level 20 feature can raise those scores to 25

## 0.1.0 - A new Character Builder
2026-11-15

### New

**A new Character Builder**

- The steps come in the order most players know: Class, Background, Species, Abilities, Equipment, Spells, then Review
- One column, with the steps, your character's name and a portrait from your vault along the top
- Only a missing name, class or species stops you saving. Anything else left open is a warning you can come back to
- Review lists what is still to answer, and each line takes you to its step
- Each ability shows how its score adds up. Add a bonus with a reason, or set the score outright
- Write down your character's alignment, looks, personality, ideals, bonds, flaws and backstory on the Background step

**Spells on the Atlas VTT map**

- Cast a spell at a token and the map draws it, with Atlas VTT's own effects (Atlas VTT 0.15.0 or later)
- Click the target's token to aim. Escape cancels

**Update available**

- When a newer release is out, a notice says so, with Update and What's new buttons
- Update opens the plugin's page in Community plugins, where Obsidian installs it
- The check reads one file, the plugin's published manifest on GitHub, once an hour. Switch it off under Settings → Updates

**What's new**

- After an update, this window shows what changed, once, with the releases you haven't seen marked NEW
- Open it again at any time with the command "Show what's new"
- Choose whether it opens after updates, and whether only for feature releases

**Settings search**

- Obsidian's settings search (Obsidian 1.13 and later) now finds this plugin's settings

### Fixed

- Your carrying limit now counts your Constitution modifier
- With only one campaign, rolls, the activity log and encounters use it without you choosing it first

## 0.0.4 - This plugin's sheet on an Atlas card
2026-11-13

### New

**This plugin's sheet on an Atlas card**

- Choose "Use this plugin's sheet" and an Atlas VTT character card draws the sheet you see here
- Hit points, slots and uses spent on the card are kept in the character's note

### Fixed

- The subclass is named once in the card's header, not twice
- A note's name never starts with a dot, so Obsidian never hides it
- Fixes for the community directory's code review

## 0.0.3 - Character notes on Atlas statblocks
2026-11-11

### New

- A character note can be drawn by an Atlas VTT statblock template, such as the community "5e (2024) Character Sheet"

## 0.0.2 - First-run fixes
2026-11-11

### Fixed

- Home's Install button looks like a button, and passes contrast in dark and light
- The setup card's text follows the install: it no longer says there are no notes while installing or afterwards
- Home no longer shows a leftover test line
- The plugin's listing and licence follow the community directory's review

## 0.0.1 - First release
2026-11-11

### New

**The SRD 5.2.1 in your vault**

- Spells, monsters, classes, feats, items and magic items, each a catalog you can search and filter
- The rules notes come inside the plugin: install them from Home or the settings tab, with nothing downloaded
- Choose the folder each kind of note lives in

**Characters**

- Build a character step by step, and level it up later
- A character sheet that keeps hit points, spell slots and uses spent in the character's note
- Campaigns and session notes, with an activity log and an encounter

**Dice**

- Every roll goes to Atlas VTT when it is installed
