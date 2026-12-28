/**
 * Draw Steel stat blocks. Written like any other, in a note's `stats:` or a ```statblock block:
 *
 *   stats:
 *     level: 1
 *     organization: Horde
 *     role: Harrier
 *     ev: 3
 *     stamina: 15
 *     speed: 6
 *     size: 1S
 *     might: -2
 *     abilities:
 *       - |-
 *         Hooked Knife | Main action · Melee 1 · One creature
 *         Power roll +2
 *         11 or lower: 4 damage
 *         12-16: 6 damage
 *         17+: 7 damage; the target is slowed (EoT)
 *     traits: { Slippery: "It ignores difficult terrain." }
 *
 * or as the ds-statblock (ds-sb) blocks of the Draw Steel Elements plugin for Obsidian, with their
 * `features:`, so notes made for it look right here too.
 */
import YAML from 'yaml';
import type { CombatStats } from './campaign';
import { escapeHtml, renderInline, type RenderEnv } from './markdown';
import { entriesOf } from './statblock';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown) => (v == null || typeof v === 'object' ? '' : String(v).trim());
/** A value on one line: a list with commas, and "-" for nothing as nothing. */
const line = (v: unknown): string => {
  const s = Array.isArray(v) ? v.map(text).filter((x) => x && x !== '-').join(', ') : text(v);
  return s === '-' ? '' : s;
};

/** Every number a creature can have, as a stat block names it, and what its key looks like. */
const NAMES: [string, RegExp][] = [
  ['Level', /^level$/],
  ['Organization', /^organi[sz]ation$/],
  ['Role', /^roles?$/],
  ['EV', /^(ev|encounter value)$/],
  ['Keywords', /^(keywords?|ancestry)$/],
  ['Size', /^size$/],
  ['Speed', /^(speed|movement speed)$/],
  ['Stamina', /^(max(imum)? )?stamina$/],
  ['Stability', /^stability$/],
  ['Free strike', /^free strikes?$/],
  ['Immunity', /^immunit(y|ies)$/],
  ['Weakness', /^weakness(es)?$/],
  ['Movement', /^(movement|move)$/],
  ['With captain', /^with (a )?captain$/],
  ['Might', /^(might|mgt)$/],
  ['Agility', /^(agility|agl)$/],
  ['Reason', /^(reason|rea)$/],
  ['Intuition', /^(intuition|inu)$/],
  ['Presence', /^(presence|prs)$/],
];
export const CHARACTERISTICS = ['Might', 'Agility', 'Reason', 'Intuition', 'Presence'];
const norm = (key: string) => key.trim().toLowerCase().replace(/[*`:]/g, '').replace(/[_\s-]+/g, ' ');
export const dsNameOf = (key: string) => NAMES.find(([, re]) => re.test(norm(key)))?.[0] ?? null;

/** Whether these numbers are a Draw Steel creature's or hero's: Stamina, and something else only that game has. */
export function isDrawSteel(stats: unknown): stats is Rec {
  if (!isRec(stats)) return false;
  const known = new Set(Object.keys(stats).map(dsNameOf));
  if (known.has('EV') && known.has('Level')) return true;
  return known.has('Stamina') && ['EV', 'Level', 'Stability', 'Free strike', 'Organization', 'Might', 'Presence'].some((n) => known.has(n));
}

/** The first Draw Steel block written in a note's text, as what is in it. */
export function dsFence(body: string): Rec | null {
  for (const m of body.matchAll(/^(`{3,}|~{3,})[ \t]*(ds-statblock|ds-sb|statblock)[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*$/gm)) {
    try {
      const v: unknown = YAML.parse(m[3]);
      if (isDrawSteel(v)) return v;
    } catch {
      // Half written: the next one, or none.
    }
  }
  return null;
}

const get = (stats: Rec, name: string) => {
  const hit = Object.entries(stats).find(([k, v]) => dsNameOf(k) === name && line(v));
  return hit ? line(hit[1]) : '';
};
const num = (s: string) => {
  const m = /[-−–]?\d+/.exec(s);
  return m ? Number(m[0].replace(/[−–]/, '-')) : null;
};
export const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

/** What a fight needs to know. */
export function dsCombat(stats: Rec): CombatStats | null {
  const hp = num(get(stats, 'Stamina'));
  if (!hp || hp < 0) return null;
  const out: CombatStats = { hp, system: 'drawsteel' };
  const ev = num(get(stats, 'EV'));
  const level = num(get(stats, 'Level'));
  const movement = num(get(stats, 'Speed'));
  const role = [get(stats, 'Organization'), get(stats, 'Role')].filter(Boolean).join(' ');
  const size = get(stats, 'Size');
  if (ev !== null && ev >= 0) out.ev = ev;
  if (level !== null) out.level = level;
  if (movement !== null) out.movement = movement;
  if (role) out.role = role;
  if (size) out.size = size;
  return out;
}

// ---------------------------------------------------------------------------
// Abilities
// ---------------------------------------------------------------------------

export type AbilityPart = { kind: 'text'; label: string; text: string } | { kind: 'roll'; bonus: number; tiers: [string, string, string] };
export interface Ability {
  name: string;
  /** "Main action · Melee 1 · One creature" */
  about: string;
  parts: AbilityPart[];
}

const TIER_RES = [
  /^\W*(?:(?:≤|<=?)\s*11|11\s*(?:or (?:lower|less|under)|[-−–](?!\d))|(?:tier|t)\s?1)\W*?\s*[:|)\]*]*\s+(.+)$/i,
  /^\W*(?:12\s*(?:[-−–]|to)\s*16|(?:tier|t)\s?2)\W*?\s*[:|)\]*]*\s+(.+)$/i,
  /^\W*(?:17\s*(?:\+|or (?:higher|more|over))|(?:tier|t)\s?3)\W*?\s*[:|)\]*]*\s+(.+)$/i,
];
const ROLL_RE = /^\W*(?:power roll|2d10)\s*(?:([+−–-])\s*(\d+))?\W*$/i;
const ABOUT_RE = /^(?:signature|free |main action|action|manoeuvre|maneuver|move action|triggered|villain|melee|ranged|area|self\b|\d+ (?:burst|cube|wall|malice))/i;
const LABEL_RE = /^\**((?:effect|trigger|special|requirement|\d+\+? malice(?: \([^)]*\))?))\**\s*[:.]\**\s*(.+)$/i;

/** An ability's text, a line at a time: what it is, its power roll with three tiers, and what else it does. */
export function readAbility(name: string, body: string): Ability {
  const out: Ability = { name, about: '', parts: [] };
  let roll: Extract<AbilityPart, { kind: 'roll' }> | null = null;
  for (const l of body.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
    const head = ROLL_RE.exec(l);
    if (head) {
      roll = { kind: 'roll', bonus: Number(head[2] ?? 0) * (head[1] && head[1] !== '+' ? -1 : 1), tiers: ['', '', ''] };
      out.parts.push(roll);
      continue;
    }
    const tier = TIER_RES.findIndex((re) => re.test(l));
    if (tier >= 0) {
      if (!roll) out.parts.push((roll = { kind: 'roll', bonus: 0, tiers: ['', '', ''] }));
      roll.tiers[tier] = TIER_RES[tier].exec(l)![1].trim();
      continue;
    }
    if (!out.about && !out.parts.length && (ABOUT_RE.test(l) || / · /.test(l))) {
      out.about = l;
      continue;
    }
    const m = LABEL_RE.exec(l);
    out.parts.push({ kind: 'text', label: m ? m[1] : '', text: m ? m[2] : l });
  }
  return out;
}

const pick = (f: Rec, ...keys: string[]) => {
  for (const k of keys) {
    const hit = Object.entries(f).find(([key]) => norm(key) === k);
    if (hit && hit[1] != null && hit[1] !== '') return hit[1];
  }
  return undefined;
};

/** One of the plugin's `features:`, or of its older `abilities:` and `traits:`. */
function fromFeature(f: Rec): Ability {
  const out: Ability = { name: line(pick(f, 'name')), about: '', parts: [] };
  const kind = line(pick(f, 'ability type'));
  const usage = line(pick(f, 'usage', 'type'));
  const cost = line(pick(f, 'cost'));
  out.about = [kind, usage === 'feature' || usage === kind ? '' : usage, cost, line(pick(f, 'keywords')), line(pick(f, 'distance')), line(pick(f, 'target'))].filter(Boolean).join(' · ');
  const trigger = line(pick(f, 'trigger'));
  if (trigger) out.parts.push({ kind: 'text', label: 'Trigger', text: trigger });
  const add = (e: Rec, label: string) => {
    const tiers = [1, 2, 3].map((n) => line(pick(e, `tier${n}`, `tier ${n}`, `t${n}`))) as [string, string, string];
    if (tiers.some(Boolean)) out.parts.push({ kind: 'roll', bonus: Number((/([+−–-])\s*(\d+)/.exec(line(pick(e, 'roll')))?.slice(1).join('') ?? '0').replace(/[−–]/, '-')) || 0, tiers });
    const effect = line(pick(e, 'effect', 'text'));
    if (effect) out.parts.push({ kind: 'text', label: [line(pick(e, 'name')), line(pick(e, 'cost'))].filter(Boolean).join(' ') || label, text: effect });
  };
  const effects = pick(f, 'effects');
  // The older blocks have the roll and one effect in the feature itself.
  add({ ...f, name: undefined, cost: undefined }, tiersIn(f) ? 'Effect' : '');
  for (const list of [effects, pick(f, 'additional effects')]) {
    if (!Array.isArray(list)) continue;
    for (const e of list) {
      if (isRec(e)) add(e, '');
      else if (text(e)) out.parts.push({ kind: 'text', label: '', text: text(e) });
    }
  }
  return out;
}
const tiersIn = (f: Rec) => Object.keys(f).some((k) => /^t(ier ?)?1$/.test(norm(k)));

export interface Abilities {
  abilities: Ability[];
  villain: Ability[];
  traits: Ability[];
}

export function abilitiesOf(stats: Rec): Abilities {
  const out: Abilities = { abilities: [], villain: [], traits: [] };
  const lists: [string, keyof Abilities][] = [['abilities', 'abilities'], ['attacks', 'abilities'], ['features', 'abilities'], ['villain actions', 'villain'], ['traits', 'traits']];
  for (const [key, kind] of lists) {
    const v = pick(stats, key);
    const items: unknown[] = Array.isArray(v) ? v : v === undefined ? [] : [v];
    for (const item of items) {
      const maps = isRec(item) && pick(item, 'name') !== undefined;
      const made = maps ? [fromFeature(item)] : entriesOf(Array.isArray(v) ? [item] : v).map((e) => readAbility(e.name, e.text));
      for (const a of made) {
        // In the plugin's list everything is a feature, and says itself what kind.
        const trait = key === 'features' && (/^trait$/i.test(line(isRec(item) ? pick(item, 'feature type') : '')) || !a.about);
        out[/villain action/i.test(a.about) ? 'villain' : trait ? 'traits' : kind].push(a);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Drawing it
// ---------------------------------------------------------------------------

export const powerButton = (name: string, bonus: number) =>
  `<button type="button" class="wa-dice" data-power="${bonus}" data-name="${escapeHtml(name)}" title="Roll 2d10 ${signed(bonus)} (Shift+click: edge, Alt+click: bane)">Power roll ${signed(bonus)}</button>`;

function abilityHtml(a: Ability, env: RenderEnv): string {
  const inline = (s: string) => renderInline(s, env);
  const name = a.name ? `<b>${inline(a.name)}</b>` : '';
  // A trait of one line reads on from its name.
  if (!a.about && a.parts.length === 1 && a.parts[0].kind === 'text') return `<p>${a.name ? `<b>${inline(a.name.replace(/[.:]$/, ''))}${/[!?]\W*$/.test(a.name) ? '' : '.'}</b> ` : ''}${inline(a.parts[0].text)}</p>`;
  return `<div class="wa-ability"><p>${name}${a.about ? ` <span class="wa-ability-about">${inline(a.about)}</span>` : ''}</p>${a.parts
    .map((p) =>
      p.kind === 'text'
        ? `<p>${p.label ? `<b>${escapeHtml(p.label.replace(/^./, (c) => c.toUpperCase()))}:</b> ` : ''}${inline(p.text)}</p>`
        : `<div class="wa-power">${powerButton(a.name || 'Power roll', p.bonus)}<dl>${['≤11', '12–16', '17+'].map((t, i) => (p.tiers[i] ? `<div data-tier="${i + 1}"><dt>${t}</dt><dd>${inline(p.tiers[i])}</dd></div>` : '')).join('')}</dl></div>`,
    )
    .join('')}</div>`;
}

export function renderDrawSteel(title: string, stats: Rec, env: RenderEnv): string {
  const v = (name: string) => get(stats, name);
  const level = v('Level');
  const ev = v('EV');
  const about = [[level && `Level ${level.replace(/^level\s*/i, '')}`, v('Organization'), v('Role')].filter(Boolean).join(' '), v('Keywords'), ev && `EV ${ev.replace(/^ev\s*/i, '')}`].filter(Boolean);
  const box = (name: string, pool = false) => (v(name) ? `<div${pool ? ` data-pool="${name}"` : ''}><dt>${name}</dt><dd>${renderInline(v(name), env)}</dd></div>` : '');
  const main = [box('Stamina', true), ...['Speed', 'Size', 'Stability', 'Free strike', 'Immunity', 'Weakness', 'Movement', 'With captain'].map((n) => box(n))].join('');
  const attrs = CHARACTERISTICS.filter((n) => v(n)).map((n) => `<div><dt>${n}</dt><dd>${/^[-+−–]?\d+$/.test(v(n)) ? signed(num(v(n))!) : escapeHtml(v(n))}</dd></div>`).join('');
  const shown = /^(abilities|attacks|features|villain actions|traits|name|type|public|notes?|collapsed|collapsible|prefs)$/;
  const other = Object.entries(stats)
    .filter(([k, x]) => !dsNameOf(k) && !shown.test(norm(k)) && line(x))
    .map(([k, x]) => `<p><b>${escapeHtml(k.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase()))}.</b> ${renderInline(line(x), env)}</p>`)
    .join('');
  const all = abilitiesOf(stats);
  const list = (label: string, items: Ability[]) => (items.length ? `<h4>${label}</h4>${items.map((a) => abilityHtml(a, env)).join('')}` : '');
  const notes = entriesOf(pick(stats, 'notes') ?? pick(stats, 'note')).map((e) => readAbility(e.name, e.text));
  return `<section class="wa-stat ds" data-stat="${escapeHtml(title)}"><h3 class="wa-stat-title">${escapeHtml(text(stats.name) || title)}</h3>${about.length ? `<p class="wa-stat-about">${about.map(escapeHtml).join(' · ')}</p>` : ''}${main ? `<dl class="wa-stat-main">${main}</dl>` : ''}${attrs ? `<dl class="wa-stat-attrs">${attrs}</dl>` : ''}${other}${list('Abilities', all.abilities)}${list('Villain actions', all.villain)}${list('Traits', all.traits)}${list('Notes', notes)}</section>`;
}
