/** Scenes of a session prep that start with something to fill in. */
export interface SceneTemplate {
  /** On its button. */
  name: string;
  /** What the scene is called until it is renamed. */
  title: string;
  /** Read as blocks. Its headings are one size smaller than a new scene's. */
  text: string;
}

export const SCENE_TEMPLATES: SceneTemplate[] = [
  {
    name: 'Journey leg',
    title: 'Journey Leg: [Start] → [Destination]',
    text: `**Purpose:** Why is the party travelling here?
**Distance and time:** ___ km / ___ travel shifts / approximately ___ days
**Transport:** On foot / riding / cart / boat
**Going:** Road or clear path / faint trail / pathless / water
**Danger:** Settled / Wild / Stricken
**What the party knows:** What can they learn before setting out?

##### Preparation

**Supplies and transport:** What do they need, and who can provide it?
**Roles:** Guide, Scout, Quartermaster and Wayfarer.
**Route choice:** Is there another way? What does each route offer and cost?
**Urgency:** What might change if the party delays?

##### On the way

**First impression:** One or two sentences describing what the travellers see.

**Landmark or choice:** A place, obstacle or decision that makes this leg distinct.

**Event check:** Roll 1D6 once for the leg: an event occurs on 1–2 for Settled, 1–4 for Wild, and always for Stricken. If one occurs, roll 1D6 for the role: 1–2 Scout, 3–4 Quartermaster, 5–6 Wayfarer.

| d6 | Role | Possible event |
| --- | --- | --- |
| 1–2 | Scout | What do they spot ahead? |
| 3–4 | Quartermaster | What threatens supplies, transport or shelter? |
| 5–6 | Wayfarer | Who do they meet, and what do they want? |

**Complication:** What happens if the party ignores or fails to resolve the event?

##### Camp

**Shelter:** Where might the party spend the night?
**Camp prompt:** What memory, fear or hope might someone share?
**Practical needs:** Food, watches, sleep and spare-shift activities.

##### Arrival

**First sight:** What tells the party they’ve arrived?
**What’s happening:** Who or what needs their attention?
**What’s available:** Rest, supplies, information or onward transport.
**Next choice:** Where can they go from here?

**Track:** Time, rations, conditions, shared Weariness and any consequences that follow the party. Resolve arrival Weariness when the journey ends, rather than automatically at every stop.`,
  },
];
