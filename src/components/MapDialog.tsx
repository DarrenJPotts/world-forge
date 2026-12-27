/** The form for one thing on a map: a pin, a region, a road or a label. */
import { useId, useState, type FormEvent } from 'react';
import { ROAD_STYLES, type MapList, type Values } from '../../shared/mapshapes';

const PIN_TYPES = ['city', 'town', 'castle', 'temple', 'ruin', 'dungeon', 'forest', 'mountain', 'port', 'tavern', 'camp', 'battle', 'person'];
const SIZES = [[1.1, 'Small'], [1.6, 'Medium'], [2.6, 'Large'], [4.2, 'Very large']] as const;
const NAMES: Record<MapList, string> = { pins: 'pin', regions: 'region', roads: 'road, river or wall', labels: 'label' };

const written = (v: unknown) => (v == null ? '' : String(v));
const name = (v: unknown) => written(v).trim().replace(/^\[\[|\]\]$/g, '');
const year = (s: string) => (/^\s*-?\d+\s*$/.test(s) ? Number(s) : undefined);

export function MapDialog(props: {
  list: MapList;
  /** What is written about it now; nothing for something new. */
  now?: Record<string, unknown>;
  titles: string[];
  factions: string[];
  types?: string[];
  /** The year the map shows, when that isn't the present. */
  year: number | null;
  onCancel: () => void;
  onSave: (v: Values) => void;
  onRemove?: () => void;
  onChangeHands?: (year: number, held: string | undefined) => void;
}) {
  const { list, now } = props;
  const id = useId();
  const [v, setV] = useState(() => ({
    name: written(list === 'labels' ? now?.text ?? now?.name : list === 'pins' ? now?.label : now?.name),
    link: name(now?.link),
    held: name(now?.held_by),
    type: written(now?.type),
    style: written(now?.style) || 'road',
    size: Number(now?.size) || 1.6,
    turn: Number(now?.turn) || 0,
    color: written(now?.color),
    from: written(now ? now.from : list === 'regions' || list === 'roads' ? props.year : ''),
    to: written(now?.to),
    gm: now?.gm === true || now?.secret === true,
  }));
  const [later, setLater] = useState({ year: '', held: '' });
  const set = (change: Partial<typeof v>) => setV((old) => ({ ...old, ...change }));
  const factionLink = (s: string) => (!s.trim() ? undefined : props.titles.includes(name(s)) || /^\[\[/.test(s.trim()) ? `[[${name(s)}]]` : s.trim());
  const label = v.name.trim() || undefined;
  const link = v.link.trim() ? `[[${name(v.link)}]]` : undefined;
  const badYears = [v.from, v.to].some((y) => y.trim() && year(y) === undefined) || (year(v.from) ?? -Infinity) > (year(v.to) ?? Infinity);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const common: Values = { from: year(v.from), to: year(v.to), color: v.color || undefined, gm: v.gm, ...(now?.secret ? { secret: undefined } : {}) };
    props.onSave(
      list === 'pins' ? { link, label, type: v.type.trim() || undefined, ...common }
      : list === 'regions' ? { name: label, link, held_by: factionLink(v.held), ...common }
      : list === 'roads' ? { name: label, link, style: v.style === 'road' ? undefined : v.style, ...common }
      : { text: label, name: undefined, size: v.size === 1.6 ? undefined : v.size, turn: v.turn || undefined, ...common },
    );
  };
  const ready = !badYears && (list === 'labels' ? !!label : list === 'roads' || !!label || !!link || (list === 'regions' && !!v.held.trim()));

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onCancel()} onKeyDown={(e) => e.key === 'Escape' && props.onCancel()}>
      <form className="modal" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <h2>{now ? `Change this ${NAMES[list]}` : `New ${NAMES[list]}`}</h2>
        {list === 'roads' && (
          <label>
            What it is
            <select value={v.style} onChange={(e) => set({ style: e.target.value })}>{Object.entries(ROAD_STYLES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
          </label>
        )}
        <label>
          {list === 'labels' ? 'What it says' : list === 'pins' ? 'Label' : 'Name'}
          <input autoFocus={list !== 'pins'} value={v.name} onChange={(e) => set({ name: e.target.value })} placeholder={list === 'pins' ? v.link || 'Shown on hover' : list === 'roads' ? 'Optional, e.g. The Salt Road' : list === 'regions' ? v.link || 'e.g. The Northern Reaches' : 'e.g. The Grey Sea'} />
        </label>
        {list !== 'labels' && (
          <label>
            Links to article
            <input autoFocus={list === 'pins'} list={`${id}t`} value={v.link} onChange={(e) => set({ link: e.target.value })} placeholder={list === 'pins' ? 'Leave empty for a label-only pin' : 'Optional'} />
          </label>
        )}
        {list === 'regions' && (
          <label>
            Held by
            <input list={`${id}f`} value={v.held} onChange={(e) => set({ held: e.target.value })} placeholder={v.link ? 'Leave empty to follow who ruled the place' : 'A faction, for its colour'} />
          </label>
        )}
        {list === 'pins' && (
          <label>
            Category (sets the icon and legend filter)
            <input list={`${id}k`} value={v.type} onChange={(e) => set({ type: e.target.value })} placeholder="e.g. town, ruin, tavern; empty: from the article" />
          </label>
        )}
        {list === 'labels' && (
          <div className="form-row">
            <label>
              Size
              <select value={v.size} onChange={(e) => set({ size: Number(e.target.value) })}>
                {!SIZES.some(([s]) => s === v.size) && <option value={v.size}>{v.size}% of the map</option>}
                {SIZES.map(([s, n]) => <option key={s} value={s}>{n}</option>)}
              </select>
            </label>
            <label>
              Turned: {v.turn}°
              <input type="range" min={-90} max={90} step={5} value={v.turn} onChange={(e) => set({ turn: Number(e.target.value) })} />
            </label>
          </div>
        )}
        <div className="form-row">
          <label>
            From the year
            <input inputMode="numeric" value={v.from} onChange={(e) => set({ from: e.target.value })} placeholder="Always" />
          </label>
          <label>
            Until the year
            <input inputMode="numeric" value={v.to} onChange={(e) => set({ to: e.target.value })} placeholder="Still there" />
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={!!v.color} onChange={(e) => set({ color: e.target.checked ? '#c9a24b' : '' })} />
          A colour of its own
          {v.color && <input type="color" aria-label="Colour" value={/^#[0-9a-f]{6}$/i.test(v.color) ? v.color : '#c9a24b'} onChange={(e) => set({ color: e.target.value })} />}
        </label>
        <label className="check">
          <input type="checkbox" checked={v.gm} onChange={(e) => set({ gm: e.target.checked })} />
          GM only (hidden from players)
        </label>
        {props.onChangeHands && (
          <fieldset className="map-later">
            <legend>It changed hands, or its borders moved</legend>
            <div className="form-row">
              <label>In the year<input inputMode="numeric" value={later.year} onChange={(e) => setLater({ ...later, year: e.target.value })} /></label>
              <label>Held by<input list={`${id}f`} value={later.held} onChange={(e) => setLater({ ...later, held: e.target.value })} placeholder="The same as before" /></label>
            </div>
            <button type="button" disabled={year(later.year) === undefined || year(later.year)! <= (year(v.from) ?? -Infinity) || year(later.year)! > (year(v.to) ?? Infinity)} onClick={() => props.onChangeHands!(year(later.year)!, factionLink(later.held))}>Start a new one from that year</button>
          </fieldset>
        )}
        <datalist id={`${id}t`}>{props.titles.map((t) => <option key={t} value={t} />)}</datalist>
        <datalist id={`${id}f`}>{props.factions.map((t) => <option key={t} value={t} />)}</datalist>
        <datalist id={`${id}k`}>{[...new Set([...(props.types ?? []), ...PIN_TYPES])].map((t) => <option key={t} value={t} />)}</datalist>
        {badYears && <p className="form-error">The years must be numbers, the first no later than the last.</p>}
        <div className="modal-actions">
          {props.onRemove && <button type="button" className="danger" onClick={props.onRemove}>Remove</button>}
          <button type="button" onClick={props.onCancel}>Cancel</button>
          <button type="submit" className="primary" disabled={!ready}>{now ? 'Save' : `Add ${list === 'roads' ? 'it' : NAMES[list]}`}</button>
        </div>
      </form>
    </div>
  );
}
