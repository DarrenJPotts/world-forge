import { headTitle, scenesOf, type Part } from './makers';

/** Scenes of a session prep that start with something to fill in. */
export interface SceneTemplate {
  /** On its button. */
  name: string;
  /** What the scene is called until it is renamed, after the scenes with these names. */
  title: (before: string[]) => string;
  /** Read as blocks. Its headings are one size smaller than a new scene's, and "%% … %%" is a hint until something is written. */
  text: string;
}

export const LEG = 'Journey Leg:';
/** Where a leg goes, once that is filled in. */
const legTo = (title: string) => /^journey leg\s*:.*?→\s*(?!\[destination\]$)(\S.*)$/i.exec(title)?.[1].trim();

export const SCENE_TEMPLATES: SceneTemplate[] = [
  {
    name: 'Journey leg',
    // The next leg starts where the last one ended.
    title: (before) => `${LEG} ${before.map(legTo).findLast(Boolean) ?? '[Start]'} → [Destination]`,
    // The table is shown as fields above the scene (see legs.ts).
    text: `| This leg | |
| --- | --- |
| Length | ___ km, ___ days |
| Travelling | On foot / riding / cart / boat |
| Going | Road (no roll) / faint trail / pathless / water |
| Danger | Settled (event on a D6 of 1–2) / Wild (1–4) / Stricken (always) |
| Travel notes | %% Supplies, who takes which role, what a delay costs them, and what they carry on from here. %% |

> [!example] Read aloud
> %% What they see on the way. %%

**What happens**
%% A landmark, an obstacle or a choice, and where they make camp. %%

**Events**
%% What could find them, and who it falls to: Scout, Quartermaster or Wayfarer. %%

**Arrival**
%% What tells them they are there, what is going on, and where they can go next. %%`,
  },
];

/** What a new scene from a template is called, at the end of a place or after all the others. */
export function templateTitle(t: SceneTemplate, parts: Part[], place?: number): string {
  const from = place === undefined ? 0 : parts.findIndex((p) => p.id === place) + 1;
  const next = place === undefined ? -1 : parts.findIndex((p, i) => i >= from && p.kind !== 'scene');
  return t.title(scenesOf(parts.slice(from, next < 0 ? undefined : next)).map((s) => headTitle(s.head)));
}
