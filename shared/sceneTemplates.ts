import { insertBlock, readBlocks, writeBlocks, type BlockOf } from './blocks';
import { fresh, headTitle, scenesOf, type Part } from './makers';

/** Scenes of a session prep that start with something to fill in. */
export interface SceneTemplate {
  /** On its button. */
  name: string;
  /** What the scene is called until it is renamed, after the scenes with these names. */
  title: (before: string[]) => string;
  /** Read as blocks. Its headings are one size smaller than a new scene's, and "%% … %%" is a hint until something is written. */
  text: string;
}

const LEG = 'Journey Leg:';
/** Where a leg goes, once that is filled in. */
const legTo = (title: string) => /^journey leg\s*:.*?→\s*(?!\[destination\]$)(\S.*)$/i.exec(title)?.[1].trim();

/** The four shifts of a day. One with nothing written in it is left off the page. */
const dayOf = (n: number, level = 5) =>
  [
    ['morning: travel', 'What they see as they set out, and what happens.'],
    ['afternoon: travel', 'A landmark, an obstacle or a choice.'],
    ['evening: spare shift', 'Where they make camp, what each of them does, and a memory, fear or hope someone might share.'],
    ['night: sleep', 'Who keeps watch, and what they see or hear.'],
  ].map(([shift, hint]) => `${'#'.repeat(level)} Day ${n}, ${shift}\n\n%% ${hint} %%`).join('\n\n');
const DAY = /^Day (\d+), (?:morning|afternoon|evening|night)\b/i;

/** The day that can be added to a scene divided into shifts; null for other scenes. */
export function nextDay(text: string): number | null {
  const days = readBlocks(text).flatMap((b) => (b.kind === 'heading' && DAY.test(b.text) ? [Number(DAY.exec(b.text)![1])] : []));
  return days.length ? Math.max(...days) + 1 : null;
}

/** Adds the shifts of another day after the last one. */
export function addDay(text: string): string {
  const list = readBlocks(text);
  const last = list.findLastIndex((b) => b.kind === 'heading' && DAY.test(b.text));
  if (last < 0) return text;
  const { level } = list[last] as BlockOf<'heading'>;
  const after = list.findIndex((b, i) => i > last && b.kind === 'heading' && b.level <= level);
  const at = after < 0 ? list.length : after;
  return writeBlocks(readBlocks(dayOf(nextDay(text)!, level)).reduce((to, b, n) => insertBlock(to, at + n, fresh(b)), list));
}

export const SCENE_TEMPLATES: SceneTemplate[] = [
  {
    name: 'Journey leg',
    // The next leg starts where the last one ended.
    title: (before) => `${LEG} ${before.map(legTo).findLast(Boolean) ?? '[Start]'} → [Destination]`,
    text: `| This leg | |
| --- | --- |
| Why this way | %% What takes them here, and what another way would cost. %% |
| Length | ___ km, ___ shifts (two a day) |
| Travelling | On foot / riding / cart / boat |
| Going | Road (no roll) / faint trail / pathless / water |
| Danger | Settled (event on 1–2) / Wild (1–4) / Stricken (always) |

##### Before they set out

- [ ] Supplies, shelter and transport
- [ ] A Guide, Scout, Quartermaster and Wayfarer
- [ ] They know how long, how hard and how dangerous it is

**What they can learn**
%% Who knows the way, and what they say about it. %%

**If they wait**
%% What changes while they delay. %%

##### Event

Roll a D6 against the danger, once for the leg. If something happens, roll again for who it falls to, and put it in the shift it suits.

| d6 | Who | What happens |
| --- | --- | --- |
| 1–2 | Scout | %% What they spot ahead. %% |
| 3–4 | Quartermaster | %% What threatens supplies, transport or shelter. %% |
| 5–6 | Wayfarer | %% Who they meet, and what they want. %% |

**If it goes wrong**
%% What it costs them, or what follows them from here. %%

${dayOf(1)}

##### Arrival

> [!example] Read aloud
> %% What tells them they have arrived. %%

**What is going on**
%% Who or what needs their attention. %%

**What they can find**
%% Rest, supplies, news or a way onward. %%

**Where next**
%% The ways on from here, and how they differ. %%

##### Keeping track

| So far | |
| --- | --- |
| Shifts | %% How many they have used. %% |
| Rations | %% One each, every day. %% |
| Weariness | %% What they brought from the last leg. %% |
| Conditions | |
| To carry on | %% People helped, enemies alerted, news, debts. %% |

Weariness goes up with a failed roll in a role, a forced march, a night without sleep, a day without food, or Stricken land. It goes down when someone keeps company. It counts when the journey ends, not at every stop.`,
  },
];

/** What a new scene from a template is called, at the end of a place or after all the others. */
export function templateTitle(t: SceneTemplate, parts: Part[], place?: number): string {
  const from = place === undefined ? 0 : parts.findIndex((p) => p.id === place) + 1;
  const next = place === undefined ? -1 : parts.findIndex((p, i) => i >= from && p.kind !== 'scene');
  return t.title(scenesOf(parts.slice(from, next < 0 ? undefined : next)).map((s) => headTitle(s.head)));
}
