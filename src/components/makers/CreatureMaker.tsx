import { useMemo, useState, type ReactNode } from 'react';
import { api } from '../../api';
import { combatStats } from '../../../shared/campaign';
import { iconFor } from '../../../shared/icons';
import { addPart, fresh, gmParts, headTitle, moved, newId, sidesOf, withSides, type Part, type PartOf, type RollRow } from '../../../shared/makers';
import { splitFrontmatter, type Frontmatter } from '../../../shared/markdown';
import { ORGANIZATIONS, ROLES, type Organization } from '../../../shared/drawsteel';
import { CHARACTERISTICS, dsFence } from '../../../shared/dsblock';
import { creatureGaps, DS_MORE, DS_NUMBERS, dsGaps, isEmptyDs, isEmptySheet, namedLine, noteDamage, putSheet, putTypical, readDsSheet, readSheet, setDsNumber, sheetSystem, setNamed, setNumber, setOpen, setSkills, SHAPES, SHEET_MORE, SHEET_NUMBERS, sheetFrom, type Fighter, type Named } from '../../../shared/monsters';
import { imageTarget } from '../../../shared/render';
import { nameOf } from '../../../shared/statblock';
import { isArchived, type NoteMeta } from '../../../shared/types';
import { useSystem } from '../../table';
import { Picture } from '../DetailsForm';
import type { TableProps } from '../tableParts';
import { DangerNote } from './Danger';
import { Area, changePart, Detail, Line, Order, TextSection, useKept } from './fields';
import type { Making } from './useMaker';
import { noteGroups } from '../../../shared/groups';
import { Options } from '../Options';

type Numbers = PartOf<'numbers'>;
type Rolls = PartOf<'rolls'>;

const HINTS: Record<string, string> = { Ferocity: '1', HP: '20', Armour: '0', Movement: '10', Size: 'Normal' };
const SIZES = ['Small', 'Normal', 'Large', 'Huge', 'Swarm'];

/** The creature in one note, for the danger it is. */
export function fighterOf(title: string, raw: string): Fighter {
  const { data, body } = splitFrontmatter(raw);
  const stats = combatStats(data.stats, body);
  return { name: title, count: 1, hp: stats?.hp ?? null, stats: stats && { ...stats, damage: noteDamage(data, raw) ?? undefined } };
}

export function CreatureForm(props: TableProps & { path: string; title: string; making: Making; data: Frontmatter }) {
  const { making, data, ctx, notes } = props;
  const { parts, edit, setField, details } = making;
  const gm = gmParts(parts);
  const sheet = useMemo(() => readSheet(data), [data]);
  const numbers = parts.find((p): p is Numbers => p.kind === 'numbers');
  const rolls = parts.find((p): p is Rolls => p.kind === 'rolls');
  const intro = parts[0]?.kind === 'text' && parts[0].head === null ? parts[0] : null;
  const has = (re: RegExp) => parts.some((p) => 'head' in p && p.head !== null && re.test(headTitle(p.head)));
  const add = (head: string, before: RegExp) => edit((ps) => addPart(ps, { id: newId(), kind: 'text', head, text: '' }, before));
  const image = imageTarget(data.image);
  // Numbers already written as a table in the note are changed there, not twice.
  const own = !isEmptySheet(sheet);
  const showNumbers = own || !numbers;
  const showAttacks = sheet.attacks.length > 0 || !rolls;
  const showTraits = sheet.traits.length > 0 || !numbers;
  const known = numbers && !own ? Object.fromEntries(numbers.rows.flatMap((r) => (nameOf(r.label) ? [[nameOf(r.label)!, r.value]] : []))) : sheet.numbers;
  const attacks = sheet.attacks.length ? sheet.attacks : rolls?.rows ?? [];
  const blank = !own && !numbers && !rolls;
  const gaps = blank ? [] : creatureGaps(known, attacks, !sheet.attacks.length && rolls ? sidesOf(rolls) : null);
  const fighter = making.raw ? fighterOf(props.title, making.raw) : null;
  const vault = useSystem();
  // A table of numbers in the note is Dragonbane's, unless its numbers say otherwise.
  const steel = sheetSystem(data, numbers && fighter?.stats?.system !== 'drawsteel' ? 'dragonbane' : vault) === 'drawsteel';
  return (
    <>
      <div className="mk-item-top">
        <Picture label="Picture" value={data.image} url={image ? ctx.fileUrl(image) : null} crest={iconFor('creature')} onSet={(v) => setField('image', v)} notePath={props.path} files={props.files} onUploaded={props.onUploaded} />
        <div className="mk-details">
          <Detail name="habitat" label="Where it lives" type="creature" data={data} onSet={setField} />
          <Detail name="danger_level" label="How people rate it" type="creature" data={data} onSet={setField} placeholder="Avoid at night" />
          <Detail name="summary" label="Summary" long type="creature" data={data} onSet={setField} placeholder="One sentence, shown in lists" />
        </div>
      </div>
      {steel && <DrawSteelSheet data={data} raw={making.raw ?? ''} table={!!numbers} details={details} />}
      {!steel && fighter?.hp && <DangerNote notes={notes} groups={[[fighter]]} />}
      {!steel && blank && <StartFrom notes={notes} path={props.path} details={details} onError={props.onError} />}
      {!steel && showNumbers && (
        <section className="mk-section">
          <div className="mk-section-head">
            <h2>Numbers</h2>
            <label className="mk-check" title="Otherwise only you see its numbers, traits and attacks"><input type="checkbox" checked={sheet.open} disabled={!own} onChange={(e) => details((raw) => setOpen(raw, e.target.checked))} /> Players can see the numbers</label>
          </div>
          <div className="mk-stats">
            {[...SHEET_NUMBERS, ...SHEET_MORE].map((n) => <NumberBox key={n} name={n} value={sheet.numbers[n] ?? ''} onSet={(v) => details((raw) => setNumber(raw, n, v))} />)}
          </div>
          <SkillsBox value={sheet.skills} onSet={(v) => details((raw) => setSkills(raw, v))} />
        </section>
      )}
      {!steel && showTraits && <NamedList title="Traits" one="Trait" hint="What it does or resists, all the time" entries={sheet.traits} onSet={(l, undoable) => details((raw) => setNamed(raw, 'traits', l), undoable)} />}
      {!steel && showAttacks && <NamedList title={sheet.attacks.length > 1 ? `Attacks (D${sheet.attacks.length})` : 'Attacks'} one="Attack" hint="Who it hits, how, and the damage: 2D6 slashing damage" entries={sheet.attacks} numbered onSet={(l, undoable) => details((raw) => setNamed(raw, 'attacks', l), undoable)} />}
      {!steel && gaps.length > 0 && <ul className="mk-gaps">{gaps.map((g) => <li key={g}>{g}</li>)}</ul>}
      {(intro || !parts.length || parts[0].kind !== 'text') && <div className="mk-section"><Area label="What it’s like" rows={3} value={intro?.text ?? ''} placeholder="What it looks like, and how they know it is near" onChange={(text) => edit((ps) => (intro ? ps.map((p) => (p.id === intro.id ? fresh(intro, { text }) : p)) : [{ id: newId(), kind: 'text', head: null, text } as Part, ...ps]))} /></div>}
      {parts.map((p, i) => {
        if (p === intro) return null;
        if (p.kind === 'numbers') return <NumbersTable key={p.id} part={p} edit={edit} />;
        if (p.kind === 'rolls') return <RollsTable key={p.id} part={p} edit={edit} />;
        if (p.kind !== 'text') return null;
        if (p.head !== null) return <TextSection key={p.id} part={p} edit={edit} gm={gm.has(p.id)} bare={!!parts[i + 1] && parts[i + 1].kind !== 'text'} />;
        // What is written under a table.
        return p.text.trim() ? <Area key={p.id} label="Under the table" hideLabel value={p.text} onChange={(text) => changePart<PartOf<'text'>>(edit, p.id, (x) => fresh(x, { text }))} /> : null;
      })}
      <div className="mk-adds">
        {!has(/^habitat/i) && <button type="button" onClick={() => add('## Habitat', /^(lore|(gm|dm)\b)/i)}>+ Habitat</button>}
        {!has(/^lore/i) && <button type="button" onClick={() => add('## Lore', /^(gm|dm)\b/i)}>+ Lore</button>}
        {!has(/^loot/i) && <button type="button" onClick={() => add('## Loot', /^(gm|dm)\b/i)}>+ Loot</button>}
        {!gm.size && <button type="button" title="Only you see this section" onClick={() => edit((ps) => [...ps, { id: newId(), kind: 'text', head: '## GM Notes', text: '' }])}>+ GM Notes</button>}
        <button type="button" onClick={() => add('## Notes', /^(gm|dm)\b/i)}>+ Section</button>
      </div>
    </>
  );
}

const DS_HINTS: Record<string, string> = { Level: '1', Stamina: '20', Speed: '5', Size: '1M', Stability: '0', 'Free strike': '3', EV: '6', Keywords: 'Beast', Movement: 'Climb, fly', Immunity: 'Fire 3', Weakness: 'Holy 3', 'With captain': '+1 damage' };
const ABILITY_HINT = 'Main action · Melee 1 · One creature\nPower roll +2\n11 or lower: 5 damage\n12-16: 7 damage\n17+: 9 damage\nEffect: what else happens';

/** A creature's numbers and abilities as Draw Steel has them. */
function DrawSteelSheet({ data, raw, table, details }: { data: Frontmatter; raw: string; table: boolean; details: Making['details'] }) {
  const sheet = useMemo(() => readDsSheet(data), [data]);
  const blank = isEmptyDs(sheet);
  // A table in the note is changed further down, where it stands.
  if (blank && table) return null;
  if (blank && dsFence(splitFrontmatter(raw).body)) return <p className="muted">Its numbers are in a block of their own in the note. Open the note to change them.</p>;
  const box = (name: string, choices?: readonly string[]) => <DsBox key={name} name={name} value={sheet.numbers[name] ?? ''} choices={choices} onSet={(v) => details((r) => setDsNumber(r, name, v))} />;
  const gaps = blank ? [] : dsGaps(sheet);
  return (
    <>
      {blank && <StartTypical details={details} />}
      <section className="mk-section">
        <div className="mk-section-head">
          <h2>Numbers</h2>
          <label className="mk-check" title="Otherwise only you see its numbers and abilities"><input type="checkbox" checked={sheet.open} disabled={blank} onChange={(e) => details((r) => setOpen(r, e.target.checked))} /> Players can see the numbers</label>
        </div>
        <div className="mk-stats">{box('Level')}{box('Organization', ORGANIZATIONS)}{box('Role', ROLES)}{box('EV')}</div>
        <div className="mk-stats five">{DS_NUMBERS.map((n) => box(n))}</div>
        <div className="mk-stats five">{CHARACTERISTICS.map((n) => box(n))}</div>
        <div className="mk-stats five">{DS_MORE.map((n) => box(n))}</div>
      </section>
      {sheet.elsewhere ? (
        <p className="muted">Its abilities are written as a list of <code>features:</code>. Open the note to change them.</p>
      ) : (
        <>
          <NamedList title="Abilities" one="Ability" hint={ABILITY_HINT} entries={sheet.abilities} onSet={(l, undoable) => details((r) => setNamed(r, 'abilities', l), undoable)} />
          <NamedList title="Villain actions" one="Villain action" hint="Leaders and solos have three, each once in a fight" entries={sheet.villain} onSet={(l, undoable) => details((r) => setNamed(r, 'villain_actions', l), undoable)} />
          <NamedList title="Traits" one="Trait" hint="What it does or resists, all the time" entries={sheet.traits} onSet={(l, undoable) => details((r) => setNamed(r, 'traits', l), undoable)} />
        </>
      )}
      {gaps.length > 0 && <ul className="mk-gaps">{gaps.map((g) => <li key={g}>{g}</li>)}</ul>}
    </>
  );
}

function DsBox({ name, value, choices, onSet }: { name: string; value: string; choices?: readonly string[]; onSet: (v: string) => void }) {
  const [text, setText] = useKept(value, (a, b) => a.trim() === b.trim());
  return <Line label={name} value={text} placeholder={DS_HINTS[name] ?? (CHARACTERISTICS.includes(name) ? '0' : undefined)} choices={choices ? [...choices] : undefined} onChange={(v) => (setText(v), onSet(v))} />;
}

/** The numbers creatures of a level and kind usually have. */
function StartTypical({ details }: { details: Making['details'] }) {
  const [level, setLevel] = useState(1);
  const [kind, setKind] = useState<Organization>('Platoon');
  const [role, setRole] = useState<string>('Brute');
  const alone = kind === 'Leader' || kind === 'Solo';
  return (
    <section className="mk-section mk-begin">
      <h2>Start from</h2>
      <div className="mk-typical">
        <label>Level <input type="number" min={1} max={10} value={level} onChange={(e) => e.target.value !== '' && setLevel(Math.max(1, Math.min(10, Math.round(Number(e.target.value)))))} /></label>
        <select value={kind} aria-label="What kind" onChange={(e) => setKind(e.target.value as Organization)}>{ORGANIZATIONS.map((o) => <option key={o}>{o}</option>)}</select>
        {!alone && <select value={role} aria-label="Role" onChange={(e) => setRole(e.target.value)}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>}
        <button type="button" className="primary" onClick={() => details((r) => putTypical(r, level, kind, alone ? '' : role), 'Filled in the numbers.')}>Fill in the numbers</button>
      </div>
      <p className="muted small">Worldforge worked these out from the published creatures. They come close, and aren’t a rule from the book. Change any of them afterwards.</p>
    </section>
  );
}

/** Numbers to begin with: a kind of creature, or one already written. */
function StartFrom({ notes, path, details, onError }: { notes: NoteMeta[]; path: string; details: Making['details']; onError: (m: string) => void }) {
  const others = notes.filter((n) => n.combat && n.combat.ferocity !== undefined && n.path !== path && !isArchived(n.path)).sort((a, b) => a.title.localeCompare(b.title));
  const copy = async (from: string) => {
    try {
      const sheet = sheetFrom(await api.read(from));
      details((raw) => putSheet(raw, sheet), 'Filled in the numbers.');
    } catch (e) {
      onError(`Could not read it: ${(e as Error).message}`);
    }
  };
  return (
    <section className="mk-section mk-begin">
      <h2>Start from</h2>
      <div className="mk-shapes">
        {SHAPES.map((s) => <button key={s.id} type="button" onClick={() => details((raw) => putSheet(raw, s.sheet), 'Filled in the numbers.')}><b>{s.name}</b><small>{s.what}</small></button>)}
      </div>
      {others.length > 0 && (
        <label className="mk-line"><span>Or a creature you have</span>
          <select value="" onChange={(e) => e.target.value && void copy(e.target.value)}><option value="">Choose one…</option><Options groups={noteGroups(others)} of={(n) => ({ value: n.path, name: n.title })} /></select>
        </label>
      )}
      <p className="muted small">Every number can be changed afterwards. They are Worldforge’s own, not from a rulebook.</p>
    </section>
  );
}

function NumberBox({ name, value, onSet }: { name: string; value: string; onSet: (v: string) => void }) {
  const [text, setText] = useKept(value, (a, b) => a.trim() === b.trim());
  return <Line label={name} value={text} placeholder={HINTS[name]} choices={name === 'Size' ? SIZES : undefined} onChange={(v) => (setText(v), onSet(v))} />;
}

const skillWords = (s: string) => s.toLowerCase().replace(/[\s:,]+/g, ' ').trim();
function SkillsBox({ value, onSet }: { value: string; onSet: (v: string) => void }) {
  const [text, setText] = useKept(value, (a, b) => skillWords(a) === skillWords(b));
  // Only skills with a number are kept, so say so while one is missing.
  const lost = text.split(',').map((s) => s.trim()).filter((s) => s && !/\s\d{1,2}$/.test(s));
  return (
    <>
      <Line label="Skills" className="wide" value={text} placeholder="Awareness 12, Sneaking 14" onChange={(v) => (setText(v), onSet(v))} />
      {lost.length > 0 && <p className="muted small">Give {lost.join(', ')} a number to roll against, or it isn’t saved.</p>}
    </>
  );
}

const sameNamed = (a: Named[], b: Named[]) => a.map(namedLine).filter(Boolean).join('\n') === b.map(namedLine).filter(Boolean).join('\n');

/** Traits or attacks kept in the note's details. */
function NamedList(props: { title: string; one: string; hint: string; entries: Named[]; numbered?: boolean; onSet: (l: Named[], undoable?: string) => void }) {
  const [list, setList] = useKept(props.entries, sameNamed);
  const set = (next: Named[], undoable?: string) => (setList(next), props.onSet(next, undoable));
  const move = (i: number, by: number) => {
    const next = [...list];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    set(next);
  };
  return (
    <section className="mk-section">
      <h2>{props.title}</h2>
      {list.map((n, i) => (
        <Row
          key={i}
          lead={props.numbered ? <span className="mk-roll">{i + 1}</span> : null}
          name={n.name}
          text={n.text}
          hint={props.hint}
          onChange={(c) => set(list.map((x, k) => (k === i ? { ...x, ...c } : x)))}
          order={<Order what={n.name || props.one} first={i === 0} last={i === list.length - 1} onMove={(by) => move(i, by)} onRemove={() => set(list.filter((_, k) => k !== i), `Removed ${n.name || 'it'}.`)} />}
        />
      ))}
      <button type="button" className="mk-add" onClick={() => setList([...list, { name: '', text: '' }])}>+ {props.one}</button>
    </section>
  );
}

function Row(props: { lead: ReactNode; name: string; text: string; hint: string; order: ReactNode; onChange: (c: Partial<Named>) => void }) {
  // One just added is ready to be named.
  const [isNew] = useState(!props.name && !props.text);
  return (
    <div className="mk-ability">
      <div className="mk-ability-head">
        {props.lead}
        <input className="mk-name" value={props.name} placeholder="Name" aria-label="Name" autoFocus={isNew} onChange={(e) => props.onChange({ name: e.target.value.replace(/[*|]/g, '') })} />
        {props.order}
      </div>
      <Area label="What it does" hideLabel value={props.text} placeholder={props.hint} onChange={(text) => props.onChange({ text })} />
    </div>
  );
}

/** The note's own "| Stat | Value |" table. */
function NumbersTable({ part, edit }: { part: Numbers; edit: Making['edit'] }) {
  const set = (rows: (r: Numbers['rows']) => Numbers['rows'], undoable?: string) => changePart<Numbers>(edit, part.id, (p) => ({ ...p, rows: rows(p.rows) }), undoable);
  return (
    <div className="mk-table">
      {part.rows.map((r) => (
        <div key={r.id} className="mk-table-row">
          <input value={r.label} aria-label="What it is" placeholder="Name" onChange={(e) => set((l) => l.map((x) => (x.id === r.id ? fresh(x, { label: e.target.value.replace(/\*/g, '') }) : x)))} />
          <input value={r.value} aria-label={r.label || 'Value'} onChange={(e) => set((l) => l.map((x) => (x.id === r.id ? fresh(x, { value: e.target.value }) : x)))} />
          <button type="button" className="quiet" aria-label={`Remove ${r.label}`} title="Remove" onClick={() => set((l) => l.filter((x) => x.id !== r.id), `Removed ${r.label || 'it'}.`)}>×</button>
        </div>
      ))}
      <button type="button" className="mk-add" onClick={() => set((l) => [...l, { id: newId(), label: 'New', value: '' }])}>+ Number</button>
    </div>
  );
}

const DICE = [4, 6, 8, 10, 12, 20];

/** The note's own table of attacks. */
function RollsTable({ part, edit }: { part: Rolls; edit: Making['edit'] }) {
  const set = (rows: (r: RollRow[]) => RollRow[], undoable?: string) => changePart<Rolls>(edit, part.id, (p) => ({ ...p, rows: rows(p.rows) }), undoable);
  const sides = sidesOf(part);
  const next = String(Math.max(0, ...part.rows.flatMap((r) => (r.roll.match(/\d+/g) ?? []).map(Number))) + 1);
  return (
    <div className="mk-rolls">
      {sides !== null && (
        <label className="mk-check">Rolled on a
          <select value={sides} onChange={(e) => changePart<Rolls>(edit, part.id, (p) => withSides(p, Number(e.target.value)))}>{[...new Set([...DICE, sides])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>D{d}</option>)}</select>
        </label>
      )}
      {part.rows.map((r, i) => (
        <Row
          key={r.id}
          lead={<input className="mk-roll" value={r.roll} aria-label="Rolls" title="The rolls it comes up on: 1, or 1-2" onChange={(e) => set((l) => l.map((x) => (x.id === r.id ? fresh(x, { roll: e.target.value }) : x)))} />}
          name={r.name}
          text={r.text}
          hint="Who it hits, how, and the damage"
          onChange={(c) => set((l) => l.map((x) => (x.id === r.id ? { ...x, ...c, src: undefined } : x)))}
          order={<Order what={r.name || 'this'} first={i === 0} last={i === part.rows.length - 1} onMove={(by) => set((l) => moved(l, i, i + by).map((x, k) => (x.roll === l[k].roll ? x : fresh(x, { roll: l[k].roll }))), `Moved ${r.name || 'it'}.`)} onRemove={() => set((l) => l.filter((x) => x.id !== r.id), `Removed ${r.name || 'it'}.`)} />}
        />
      ))}
      <button type="button" className="mk-add" onClick={() => set((l) => [...l, { id: newId(), roll: next, name: '', text: '' }])}>+ Attack</button>
    </div>
  );
}

/** All creatures side by side. */
export function CreatureTable(props: { creatures: NoteMeta[]; open: (n: NoteMeta) => string }) {
  const steel = props.creatures.filter((n) => n.combat?.system === 'drawsteel');
  const rest = props.creatures.filter((n) => n.combat?.system !== 'drawsteel');
  return <>{steel.length > 0 && <DrawSteelTable {...props} creatures={steel} />}{rest.length > 0 && <DragonbaneTable {...props} creatures={rest} />}</>;
}

function DrawSteelTable({ creatures, open }: { creatures: NoteMeta[]; open: (n: NoteMeta) => string }) {
  const [by, setBy] = useState<'title' | 'level' | 'ev' | 'hp' | 'movement'>('level');
  const list = [...creatures].sort((a, b) => (by === 'title' ? 0 : (b.combat?.[by] ?? -1) - (a.combat?.[by] ?? -1)) || a.title.localeCompare(b.title));
  const head = (k: typeof by, label: string) => <th scope="col" aria-sort={by === k ? (k === 'title' ? 'ascending' : 'descending') : undefined}><button type="button" className="tb-link" onClick={() => setBy(k)}>{label}{by === k ? ' ↓' : ''}</button></th>;
  return (
    <div className="mk-compare mk-beasts">
      <table>
        <thead><tr>{head('title', 'Name')}{head('level', 'Level')}<th scope="col">Kind</th>{head('ev', 'EV')}{head('hp', 'Stamina')}{head('movement', 'Speed')}<th scope="col">Size</th></tr></thead>
        <tbody>
          {list.map((n) => <tr key={n.path}><th scope="row"><a href={open(n)}>{n.title}</a></th><td>{n.combat?.level ?? '–'}</td><td>{n.combat?.role ?? '–'}</td><td>{n.combat?.ev ?? '–'}</td><td>{n.combat?.hp ?? '–'}</td><td>{n.combat?.movement ?? '–'}</td><td>{n.combat?.size ?? '–'}</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}

function DragonbaneTable({ creatures, open }: { creatures: NoteMeta[]; open: (n: NoteMeta) => string }) {
  const [by, setBy] = useState<'title' | 'ferocity' | 'hp' | 'armour' | 'damage'>('hp');
  const list = [...creatures].sort((a, b) => (by === 'title' ? 0 : (b.combat?.[by] ?? -1) - (a.combat?.[by] ?? -1)) || a.title.localeCompare(b.title));
  const head = (k: typeof by, label: string) => <th scope="col" aria-sort={by === k ? (k === 'title' ? 'ascending' : 'descending') : undefined}><button type="button" className="tb-link" onClick={() => setBy(k)}>{label}{by === k ? ' ↓' : ''}</button></th>;
  return (
    <div className="mk-compare mk-beasts">
      <table>
        <thead><tr>{head('title', 'Name')}{head('ferocity', 'Ferocity')}{head('hp', 'HP')}{head('armour', 'Armour')}{head('damage', 'Damage a turn')}<th scope="col">Movement</th><th scope="col">Size</th></tr></thead>
        <tbody>
          {list.map((n) => {
            const c = n.combat;
            return <tr key={n.path}><th scope="row"><a href={open(n)}>{n.title}</a></th><td>{c?.ferocity ?? '–'}</td><td>{c?.hp ?? '–'}</td><td>{c?.armour ?? '–'}</td><td>{c?.damage ? Math.round(c.damage) : '–'}</td><td>{c?.movement ?? '–'}</td><td>{c?.size ?? '–'}</td></tr>;
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Its numbers on one line, for lists. */
export const numbersLine = (n: NoteMeta) =>
  n.combat?.system === 'drawsteel' ? [n.combat.level ? `Level ${n.combat.level}` : '', n.combat.role ?? '', `${n.combat.hp} Stamina`, n.combat.ev !== undefined ? `EV ${n.combat.ev}` : ''].filter(Boolean).join(' · ') : n.combat ? [n.combat.ferocity ? `Ferocity ${n.combat.ferocity}` : '', `${n.combat.hp} HP`, n.combat.armour ? `Armour ${n.combat.armour}` : ''].filter(Boolean).join(' · ') : 'No numbers yet';
