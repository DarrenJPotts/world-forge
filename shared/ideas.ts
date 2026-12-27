/** Things to start from when a box is empty. Every list is only a suggestion: it is written into the note as plain text, to be changed. */
import type { Rng } from './dice';

export const IDEAS = {
  want: [
    'To pay off a debt before the lender’s patience ends', 'To see their child married into a better family', 'To leave this town and never be asked about it', 'To be forgiven by a sibling who no longer writes', 'To own the land their family has always worked', 'To find out who really started the fire',
    'To be thought important by people who are', 'To finish the book their teacher left half written', 'To keep the peace until the harvest is in', 'To bring back a custom everyone else has given up', 'To win back a post they lost through somebody’s lie', 'To die somewhere warm, with the work done',
    'To prove the old stories are true', 'To get the wounded out before the army arrives', 'To buy a ship and be nobody’s crew', 'To make a rival beg, once, in public', 'To hear one particular song played again', 'To keep a promise made to someone who has died',
  ],
  secret: [
    'They sold the key to the north gate, and it has not been used yet', 'They are not who their papers say, and the real one is alive', 'They write letters to someone the town calls an enemy', 'They saw the killing, and told the watch they were asleep', 'They have been watering the grain and keeping the difference', 'They are ill, and have perhaps a year',
    'They hear a voice at the well, and have started to answer it', 'They were once a member of the group they now hunt', 'The child is not theirs, and a powerful family would like to know', 'They keep a map with one road on it that no other map has', 'They made a bargain when they were young, and it falls due this winter', 'They stole the thing they are famous for finding',
    'They let the wrong person hang', 'They are paid by two sides, and have begun to lose track', 'They know where the body is, because they moved it', 'They cannot read, and have been signing things for years',
  ],
  voice: [
    'Slow and careful, as if each word cost a coin', 'Fast, and answers questions you have not asked yet', 'Quiet; people lean in, and they know it', 'Laughs first, then says the cruel thing', 'Never says a name, only “that one” and “your friend”', 'Speaks in weather: storms coming, a cold wind off the hall',
    'Repeats your last words back before answering', 'Formal, with one old-fashioned word in every sentence', 'Always eating something, and offers you some', 'Looks at your hands while you talk', 'Ends every sentence as though it were a question', 'Swears by a saint nobody else has heard of',
    'Counts on their fingers and never reaches the end', 'Warm to strangers, sharp to their own people', 'Hums when lying', 'Stands a little too close',
  ],
  work: ['Blacksmith', 'Innkeeper', 'Ferryman', 'Midwife', 'Reeve', 'Sellsword', 'Gravedigger', 'Scribe', 'Beekeeper', 'Charcoal burner', 'Tax collector', 'Herbalist', 'Priest', 'Stonemason', 'Drover', 'Fence', 'Shipwright', 'Cook', 'Hunter', 'Bell ringer', 'Moneylender', 'Weaver', 'Watch sergeant', 'Travelling player'],
  bond: ['Old friend', 'Rival', 'Owes them money', 'Is owed a favour', 'Former lover', 'Sibling in all but blood', 'Saved their life', 'Does not trust them', 'Business partner', 'Taught them the trade', 'Betrayed them once', 'Watches over them'],
  trade: ['Wool and dyed cloth', 'Salt fish', 'Iron from the hill mines', 'Barley and dark beer', 'Horses', 'Timber, floated down river', 'Honey and wax candles', 'Paper and ink', 'Glass beads', 'River tolls', 'Pilgrims', 'Cheese and hides', 'Medicines', 'Cut stone', 'Wine', 'Things nobody asks about'],
  trouble: [
    'The well has started to taste of iron, and only some people notice', 'Two families both hold a deed to the mill', 'The last three tax collectors have not come back', 'Someone is paying children to count who comes and goes', 'The dead were buried on the wrong side of the wall', 'The grain store is half as full as the ledger says',
    'A preacher has arrived whom the dogs will not go near', 'The bridge needs mending, and the mason has been told not to', 'Soldiers are quartered here and have not been paid', 'Everyone has had the same dream', 'The ruler has not been seen for nine days', 'A sickness that the healer will not name',
    'The river is lower every morning', 'A hanged thief was innocent, and the town is beginning to know it', 'The forest has come closer since spring', 'Two gangs share the docks, and a third has bought a warehouse',
  ],
  shop: [
    '**The Copper Kettle**: an inn with four beds and one good chair', '**Inkpen’s**: maps, paper and gossip, in that order of price', '**The Drowned Bell**: a tavern where the watch drinks, so nobody else does', '**Cobb & Daughter**: boots that last, if you can wait a week', '**The Weighing House**: buys anything, asks where it came from, writes it down', '**Sallow’s Remedies**: half of them work, and the owner knows which half',
    '**The Long Spoon**: a cookhouse open all night, run by a retired soldier', '**Nettlefold’s**: rope, lamps and shovels, with a cellar they do not mention', '**The Red Needle**: a tailor who can hide a dagger in anything', '**The Third Horse**: a stable that sells the best animals first to people it likes', '**Wickham’s Forge**: tools by day, blades by arrangement', '**The Paper Moon**: masks, wigs and costumes for the winter fair',
  ],
  rumour: [
    'A light was seen in the tower that has no stairs', 'The new captain is the old captain’s killer', 'There is a second gate, and it was opened last month', 'The miller found a hand in the wheel, and buried it without telling', 'A ship came in with nobody aboard and the table laid', 'The bishop’s ring is glass; the real one was sold',
    'Wolves have been walking the road in pairs, like a patrol', 'Somebody is buying up every bell in the valley', 'The old king’s grave is empty, and always was', 'They pay double for guides who cannot read', 'Do not take the ferry after dark; count the passengers', 'The hermit on the hill was a general once',
    'The tax carts are lighter than they should be', 'The children have a new skipping song, and it names the dead', 'If you leave bread at the crossroads, something takes it and leaves coins', 'The baker’s boy who ran away is living at the hall, in fine clothes',
  ],
  loot: [
    'A purse with 2d6 silver and a button that matches nothing', 'A letter, sealed, addressed to someone in the next town', 'A brass key wrapped in cloth so it will not rattle', 'Three good candles and a stub of black wax', 'A tin whistle that only plays one note, very sweetly', 'A map of a cellar, with one wall drawn twice',
    'A silver ring, engraved with a date yet to come', 'Half a loaf, a whole cheese, and a very sharp small knife', 'A bundle of love letters, all to different people', 'A vial of something that smells of rain', 'A soldier’s pay book, with the last page torn out', 'Dice that fall on six rather often',
    'A child’s wooden horse, much mended', 'A signet of a family that died out', 'A flask of spirits strong enough to clean a wound', 'A pressed flower that does not grow here', 'A merchant’s scales with a false weight', 'A little book of names, some crossed out',
  ],
  belief: ['The dead must be buried facing water', 'Every promise is a small god, and can be starved', 'Fire is borrowed, and must be thanked when it is put out', 'Nobody owns a road', 'The world was sung, and is running out of verses', 'Debts pass to the child, and so do blessings', 'What is written down cannot be forgiven', 'The stars are the lamps of those still searching'],
  custom: ['Guests are given salt before they are asked their name', 'Nobody speaks between dusk and the lighting of the lamps', 'A knife is never handed over, only laid down between two people', 'Names are changed at sixteen, and the old one is buried', 'The youngest at the table pours, the eldest drinks last', 'Doors are painted by whoever last married out of the house', 'Quarrels are settled by a walk to the boundary stone and back', 'Mourners wear one shoe'],
  rite: ['A night without fire at midwinter, and one lamp lit from house to house at dawn', 'The first fish of the year is given back', 'A procession that walks the town wall backwards', 'Vows are written on bread and eaten', 'Bells are rung until the oldest person present says stop', 'Ash on the hands of those who have lied that year'],
} as const;
export type IdeaKind = keyof typeof IDEAS;

/** Ideas not used yet, in no particular order. */
export function someIdeas(kind: IdeaKind, count = 1, used: Iterable<string> = [], rng: Rng = Math.random): string[] {
  const seen = new Set([...used].map((u) => u.trim().toLowerCase()));
  const left = IDEAS[kind].filter((i) => !seen.has(i.toLowerCase())) as string[];
  const out: string[] = [];
  while (out.length < count && left.length) out.push(...left.splice(Math.floor(rng() * left.length), 1));
  return out;
}
