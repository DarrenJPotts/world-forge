import { useMemo, useState } from 'react';
import { partyOf } from '../../../shared/campaign';
import { dangerOf, FOE_HITS, HERO_HITS, type Fighter, type PartyGuess } from '../../../shared/monsters';
import type { NoteMeta } from '../../../shared/types';

const KEY = 'wf.party';
const MEANS = {
  Light: 'They should get through it with little lost.',
  Fair: 'It hurts, and they should win.',
  Hard: 'Someone will probably go down. Leave them a way out.',
  Deadly: 'Fought head on, they will probably lose. Give them another way through.',
};
const BOXES: [keyof PartyGuess, string, number, number][] = [['hp', 'Hit points each', 1, 99], ['damage', 'Damage of a hit', 1, 60], ['armour', 'Armour', 0, 12]];

/** The party in numbers: from its notes where they say, unless changed here. */
export function usePartyGuess(notes: NoteMeta[]): [PartyGuess, (change: Partial<PartyGuess>) => void] {
  const [own, setOwn] = useState<Partial<PartyGuess>>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PartyGuess>;
    } catch {
      return {};
    }
  });
  const known = useMemo((): PartyGuess => {
    const party = partyOf(notes);
    const hp = party.flatMap((p) => p.combat?.hp ?? []);
    return { heroes: party.length || 4, hp: hp.length ? Math.round(hp.reduce((a, b) => a + b, 0) / hp.length) : 14, damage: 9, armour: 2 };
  }, [notes]);
  const change = (c: Partial<PartyGuess>) => {
    const next = { ...own, ...c };
    setOwn(next);
    localStorage.setItem(KEY, JSON.stringify(next));
  };
  return [{ ...known, ...own }, change];
}

/** How a fight would go, roughly. `groups`: who is there at the start, then each group that joins. */
export function DangerNote({ notes, groups }: { notes: NoteMeta[]; groups: Fighter[][] }) {
  const [party, setParty] = usePartyGuess(notes);
  const d = dangerOf(groups, party);
  if (!d) return null;
  const box = (k: keyof PartyGuess, min: number, max: number, label?: string) => (
    <input type="number" min={min} max={max} value={party[k]} aria-label={label} onChange={(e) => e.target.value !== '' && setParty({ [k]: Math.max(min, Math.min(max, Math.round(Number(e.target.value)))) })} />
  );
  const rounds = Math.max(1, Math.round(d.rounds));
  return (
    <div className={`mk-danger ${d.level.toLowerCase()}`}>
      <p><b>{d.level}</b> for {box('heroes', 1, 12, 'How many heroes')} {party.heroes === 1 ? 'hero' : 'heroes'}. About {rounds} round{rounds === 1 ? '' : 's'}, and it costs them about {Math.round(d.share * 100)}% of their hit points. {MEANS[d.level]}</p>
      {d.guessed.length > 0 && <p className="muted small">Hit points or damage missing for {d.guessed.join(', ')}. Ordinary ones are assumed: 10 HP, D8 damage.</p>}
      <details>
        <summary>What this assumes</summary>
        <div className="mk-stats">
          {BOXES.map(([k, label, min, max]) => (
            <label key={k} className="mk-line"><span>{label}</span>{box(k, min, max)}</label>
          ))}
        </div>
        <p className="muted small">A rough guess. Heroes hit {HERO_HITS * 10} times in 10 and bring foes down one at a time; {FOE_HITS * 10} in 10 of the foes’ attacks get through, each hitting one hero. Healing, magic, terrain and attacks on several heroes at once aren’t counted.</p>
      </details>
    </div>
  );
}
