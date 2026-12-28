/**
 * Dragonbane: the rules a GM looks up in the middle of a session, in short and in our own words,
 * and its conditions. No text or table is taken from the book. Rules the book calls optional say so.
 */
import type { RuleEntry, Rules, RuleSection } from './rules';

/** Each condition weighs on one attribute. */
const CONDITIONS: RuleEntry[] = ([['Exhausted', 'STR'], ['Sickly', 'CON'], ['Dazed', 'AGL'], ['Angry', 'INT'], ['Scared', 'WIL'], ['Disheartened', 'CHA']] as const).map(([title, a]) => ({
  title,
  text: `Bane on ${a} rolls and on every skill based on ${a}.`,
}));

const REFERENCE: RuleSection[] = [
  {
    title: 'Rolling',
    entries: [
      { title: 'Skill rolls', text: 'Roll a d20: at or under the skill succeeds. A **1 is a dragon**, the best result, and a **20 is a demon**, the worst.' },
      { title: 'Boons and banes', text: 'Each boon adds a d20 and you keep the lowest. Each bane adds one and you keep the highest. They cancel out one for one.' },
      { title: 'Pushing (optional)', text: 'A player can reroll a failure once, boons and banes included. The new roll stands, and they take a condition of their choice, even if it works. Not after a demon, not for a death roll, and not with all six conditions. Monsters and NPCs never push.' },
      { title: 'Opposed rolls', text: 'Both roll. You win if you succeed and the other fails, or if you both succeed and yours is as low or lower.' },
      { title: 'Conditions', text: 'If you would take one you already have, pick another. With all six, lose D6 WP instead, or D6 HP when you have no WP left.' },
    ],
  },
  {
    title: 'A round of combat',
    entries: [
      { title: 'Initiative', text: 'Everyone draws a card each round and acts from 1 to 10. A monster draws one for each point of Ferocity, and each is a whole turn. A group of NPCs can share one.' },
      { title: 'Waiting (optional)', text: 'Swap cards with someone who acts later. They can’t refuse, but you can’t take the card of anyone who has acted or already waited. Monsters never wait.' },
      { title: 'Your turn', text: 'One action and one move, which you can split around the action. Drawing a weapon, dropping something, falling prone, standing up and shouting are free, once each.' },
      { title: 'Actions', text: 'Attack, cast, dash (move twice as far), help someone (they get a boon), first aid, rally, pick something up, use an item or ability, put on or take off armour, pick a lock, break a door, or take a round rest.' },
      { title: 'Reactions', text: 'Parrying or dodging uses up your action **and** your move for the round. You can’t if you have already acted.' },
      { title: 'Surprise', text: 'The attackers choose their cards in the first round; the others draw from what is left.' },
      { title: 'Sneak attack', text: 'Roll SNEAKING, with a bane to get close enough for melee. If it works, choose your card and attack with a boon; the target can’t parry or dodge. A subtle weapon does one die more.' },
      { title: 'Ambush', text: 'Everyone walking into it rolls AWARENESS. Those who fail take the last cards, from 10 up.' },
    ],
  },
  {
    title: 'Attack and defence',
    entries: [
      { title: 'Parry', text: 'Roll the weapon’s skill, before damage is rolled. It stops the whole hit. If the damage is more than the weapon’s durability, the weapon can’t be used until it is mended; piercing damage never does that. A ranged attack needs a shield. A dragon hits back at once.' },
      { title: 'Dodge', text: 'Roll EVADE, before damage is rolled. Move up to 2 metres without free attacks. It works against ranged attacks and areas too.' },
      { title: 'Leaving melee', text: 'Roll EVADE to step away from an enemy within 2 metres. On a failure they get a free attack, which can’t be parried or dodged.' },
      { title: 'Dragons', text: 'In melee, choose: double the weapon’s dice, attack a second enemy, or (piercing) ignore armour. At range: double the dice, or (piercing) ignore armour. Only a dragon parries or dodges a dragon.' },
      { title: 'Demons', text: 'It misses, can’t be pushed, and something goes wrong: a dropped or damaged weapon, an opening for the enemy, the wrong target.' },
      { title: 'Damage bonus', text: 'STR for melee, AGL for ranged and subtle weapons. 13 to 16 adds D4, 17 and up adds D6. Crossbows get none.' },
      { title: 'Prone', text: 'Attacking someone on the ground while you stand gives a boon and D6 more damage.' },
      { title: 'Tricks in melee (optional)', text: '**Weak spot**: a piercing weapon, with a bane; a hit ignores armour. **Topple**: weapon skill against EVADE. **Disarm**: weapon skill against weapon skill. **Grapple**: BRAWLING against BRAWLING. The last three do no damage and can’t be parried or dodged.' },
      { title: 'Shooting', text: 'A bane within 2 metres of an enemy, past the weapon’s range (up to twice as far), or at someone partly behind cover.' },
    ],
  },
  {
    title: 'Monsters',
    entries: [
      { title: 'Attacks', text: 'They hit without a roll. Roll on the monster’s own table or choose. Never the same attack twice in a row: take the next one down instead.' },
      { title: 'Defending', text: 'Heroes can dodge a monster’s attack, but not parry it unless it says so. A monster can give up a turn to dodge at 15, or to parry at 15 if it is armed.' },
      { title: 'What doesn’t work on them', text: 'Poison, fear, persuasion, disarming, grappling and shoving. Toppling rolls against EVADE 15, with a bane if it has four legs or more. They see in the dark.' },
      { title: 'Resistance', text: 'Resistant to something: half damage, rounded up. Immune: none.' },
    ],
  },
  {
    title: 'Hurt and dying',
    entries: [
      { title: 'Death rolls', text: 'At 0 HP you fall. From your next turn, roll CON each round. Three successes: you live, with D6 HP. Three failures: you die. A dragon counts as two successes, a demon as two failures. More damage is one failure. They can’t be pushed.' },
      { title: 'Killed outright', text: 'One attack that would take you as far below 0 as your full hit points.' },
      { title: 'Rallying', text: 'PERSUASION as an action, within 10 metres. The fallen hero gets up and acts as usual, but keeps making death rolls. You can rally yourself with a WIL roll and a bane.' },
      { title: 'First aid', text: 'HEALING as an action, beside them: the death rolls stop and they get D6 HP. A bane without bandages. Not on yourself.' },
      { title: 'Severe injuries (optional)', text: 'After surviving 0 HP, roll CON. On a failure the wound leaves something behind for a while.' },
      { title: 'Fear', text: 'A WIL roll, which costs no action. On a failure, something goes badly: you freeze, run, or take a condition.' },
    ],
  },
  {
    title: 'Rest',
    entries: [
      { title: 'Round rest', text: 'One action: D6 WP. Once a shift.' },
      { title: 'Stretch rest', text: '15 minutes: D6 HP, D6 WP and one condition gone. 2D6 HP if someone who isn’t resting succeeds with HEALING; they can see to one person. Once a shift.' },
      { title: 'Shift rest', text: 'Six hours somewhere safe: all HP, WP and conditions.' },
    ],
  },
  {
    title: 'Magic',
    entries: [
      { title: 'Casting', text: '2 WP for each power level, from 1 to 3, spent even if the roll fails. Tricks cost 1 WP and always work.' },
      { title: 'Dragon', text: 'Choose: double the damage or range, pay no WP, or cast another spell at once with a bane. Only a dragon resists or dodges it.' },
      { title: 'Metal', text: 'No casting in metal armour or with a metal weapon at hand.' },
      { title: 'Power from the body', text: 'With 0 or 1 WP left, roll any die from D4 to D20: use that many WP now, and take as much damage after the spell.' },
    ],
  },
  {
    title: 'On the road',
    entries: [
      { title: 'Travel', text: '15 km a shift on foot, 30 mounted, two shifts a day. A third leaves you Exhausted. In the wild, one hero leads with BUSHCRAFT each shift: a bane without a map, twice as far on a dragon, a mishap on a failure.' },
      { title: 'Making camp', text: 'Everyone rolls BUSHCRAFT: a bane without a sleeping fur, a boon with a tent. Fail, and it counts as neither sleep nor a shift rest.' },
      { title: 'Cold', text: 'BUSHCRAFT, usually once a shift. Fail: D6 HP and D6 WP, and neither they nor conditions come back until you are warm.' },
      { title: 'Hunger and sleep', text: 'After a day without food, 1 HP a day and no healing. After three shifts awake, D6 WP a shift and no rest for WP or conditions.' },
      { title: 'Darkness', text: 'No dashing and no hits at range, and an AWARENESS roll before each blow in melee. A torch lights 10 metres.' },
      { title: 'Falling', text: 'D6 for every full 2 metres. ACROBATICS halves the dice. Armour doesn’t help.' },
      { title: 'Carrying', text: 'Half your STR in items, rounded up, and 2 more with a backpack. Over that, a STR roll to move at all each round or travel shift.' },
    ],
  },
  {
    title: 'After the session',
    entries: [
      { title: 'Getting better', text: 'A skill is marked by a dragon or demon, and once more for each: you took part, went somewhere new, beat a dangerous foe, got past something without force. Roll a d20 for each mark: above the skill, it goes up by 1, to 18 at most.' },
      { title: 'Heroic abilities', text: 'A new one when a skill reaches 18, or now and then for a great deed.' },
    ],
  },
];

export const DRAGONBANE: Rules = {
  id: 'dragonbane',
  name: 'Dragonbane',
  what: 'Fights draw initiative cards and track death rolls, creatures have Ferocity and a table of attacks, and skills roll a d20.',
  health: 'HP',
  conditions: CONDITIONS,
  states: ['Prone', 'Poisoned', 'Bleeding', 'Hidden'],
  reference: REFERENCE,
  credit: 'The rules in short, in Worldforge’s own words; the book has the rest. Dragonbane belongs to Free League Publishing, who have nothing to do with Worldforge.',
  assistant: `
The campaign is played with Dragonbane. Skills roll a d20 at or under their value (boons and banes add
dice; 1 is a dragon, 20 a demon). Creatures have a stats: map (ferocity, size, movement, armour, hp, wp,
skills, traits, and attacks as "Name! | What happens. 2D8 damage."), drawn as a stat block. Monsters hit
without a roll, choosing from their attacks, and take one turn a round for each point of Ferocity.
In a fight's foes, "2 Guards (12 HP)" gives hit points there. Distances are in metres.
`.trim(),
};
