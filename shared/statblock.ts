/**
 * Dragonbane stat blocks, from a note's `stats:` frontmatter or a ```statblock block:
 *
 *   stats:
 *     ferocity: 2
 *     size: Large
 *     movement: 12
 *     armour: 3
 *     hp: 48
 *     skills: { Awareness: 14, Sneaking: 12 }
 *     traits: { Thick hide: "Bludgeoning damage is halved." }
 *     attacks:
 *       - Claws! | Hits everyone within 2 metres. 2D8 slashing damage.
 *
 * Draw Steel's are in dsblock.ts, and are told apart by what is in them.
 *
 * Attacks become a table to roll on. A plain "| Stat | Value |" table in a note is
 * recognised too (isStatTable) and drawn in the same style.
 */
import YAML from 'yaml';
import { isDrawSteel, renderDrawSteel } from './dsblock';
import { escapeHtml, renderInline, type RenderEnv } from './markdown';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown) => (v == null || typeof v === 'object' ? '' : String(v).trim());

const NAMES: [string, RegExp][] = [
  ['Ferocity', /^ferocity$/i],
  ['Size', /^size$/i],
  ['Movement', /^(movement|move|speed)$/i],
  ['Armour', /^armou?r( rating)?$/i],
  ['HP', /^(hp|hit points?|health)$/i],
  ['WP', /^(wp|will ?points?)$/i],
  ['Damage bonus', /^damage[ _]bonus$/i],
];
const ATTRIBUTES = ['str', 'con', 'agl', 'int', 'wil', 'cha'];
export const nameOf = (key: string) => NAMES.find(([, re]) => re.test(key.trim()))?.[0] ?? null;

/** Whether a two-column table is a stat block: two or more of its rows are named like one. */
export function isStatTable(firstCells: string[]): boolean {
  const known = new Set(firstCells.map((c) => nameOf(c.replace(/[*_`:]/g, ''))).filter(Boolean));
  if (known.size >= 2 && (known.has('HP') || known.has('Ferocity'))) return true;
  return isDrawSteel(Object.fromEntries(firstCells.map((c) => [c, 1])));
}

/** Skill names with their level, as rolled against: "AWARENESS 14". */
export const SKILL_TEXT_RE = /(?<![\w-])(\p{Lu}[\p{Lu} &'-]*\p{Lu}) (\d{1,2})(?![\w%.]|\s?(?:metres|meters|m|HP|WP)\b)/gu;

/** `npc`: monsters can't push a roll, so the tray doesn't offer it. */
export const checkButton = (name: string, target: number, npc = false) =>
  `<button type="button" class="wa-dice wa-check" data-check="${target}" data-name="${escapeHtml(name)}"${npc ? ' data-npc="1"' : ''} title="Roll ${escapeHtml(name)}: ${target} or under on a d20 (Shift+click: boon, Alt+click: bane)">${escapeHtml(name)} ${target}</button>`;

/** `skills:` as a map, a list, or "Awareness 14, Sneaking 12". */
export function skillsOf(v: unknown): [string, number][] {
  if (isRec(v)) return Object.entries(v).map(([k, n]) => [k, Number(n)] as [string, number]).filter(([, n]) => Number.isFinite(n) && n > 0);
  const list = Array.isArray(v) ? v.map(text) : text(v).split(',');
  return list.flatMap((s) => {
    const m = /^(.+?)\s*:?\s+(\d{1,2})$/.exec(s.trim());
    return m ? [[m[1], Number(m[2])] as [string, number]] : [];
  });
}

/** Named texts, from a map, or a list of "Name | text" / "Name: text" / {name, text}. */
export function entriesOf(v: unknown): { name: string; text: string }[] {
  if (isRec(v)) return Object.entries(v).map(([name, t]) => ({ name, text: text(t) }));
  if (!Array.isArray(v)) return text(v) ? [{ name: '', text: text(v) }] : [];
  return v.flatMap((item) => {
    if (isRec(item)) {
      const name = text(item.name);
      if (name) return [{ name, text: [text(item.damage), text(item.text ?? item.desc ?? item.effect)].filter(Boolean).join('. ') }];
      return Object.entries(item).map(([k, t]) => ({ name: k, text: text(t) }));
    }
    const s = text(item);
    const cut = /^([^|]*)\|\s*([\s\S]*)$/.exec(s) ?? /^([^:.]{1,40}):\s+([\s\S]+)$/.exec(s);
    return s ? [{ name: cut ? cut[1].trim() : '', text: cut ? cut[2].trim() : s }] : [];
  });
}

export function hasStats(v: unknown): v is Rec {
  return isRec(v) && Object.values(v).some((x) => x != null && x !== '');
}

export const renderStatBlock = (title: string, stats: Rec, env: RenderEnv): string => (isDrawSteel(stats) ? renderDrawSteel : renderDragonbane)(title, stats, env);

function renderDragonbane(title: string, stats: Rec, env: RenderEnv): string {
  const rows: string[] = [];
  const attrs: string[] = [];
  const get = (re: RegExp) => Object.entries(stats).find(([k]) => re.test(k.trim()))?.[1];
  const used = /^(skills?|traits?|abilities|heroic[ _]abilities|attacks?|weapons?|gear|notes?|name|public)$/i;
  const known: [string, string][] = [];
  const other: [string, string][] = [];
  for (const [key, value] of Object.entries(stats)) {
    if (used.test(key.trim())) continue;
    const v = Array.isArray(value) ? value.map(text).filter(Boolean).join(', ') : text(value);
    if (!v) continue;
    if (ATTRIBUTES.includes(key.trim().toLowerCase())) attrs.push(`<div><dt>${escapeHtml(key.trim().toUpperCase())}</dt><dd>${escapeHtml(v)}</dd></div>`);
    else if (nameOf(key)) known.push([nameOf(key)!, v]);
    else other.push([key.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase()), v]);
  }
  known.sort((a, b) => NAMES.findIndex(([n]) => n === a[0]) - NAMES.findIndex(([n]) => n === b[0]));
  for (const [name, v] of known) rows.push(`<div${name === 'HP' || name === 'WP' ? ` data-pool="${name}"` : ''}><dt>${name}</dt><dd>${renderInline(v, env)}</dd></div>`);
  const skills = skillsOf(get(/^skills?$/i));
  const named = (label: string, list: { name: string; text: string }[]) =>
    list.length ? `<h4>${label}</h4>${list.map((t) => `<p>${t.name ? `<b>${renderInline(t.name.replace(/[.:]$/, ''), env)}${/[!?]\W*$/.test(t.name) ? '' : '.'}</b> ` : ''}${renderInline(t.text, env)}</p>`).join('')}` : '';
  const attacks = entriesOf(get(/^attacks?$/i));
  const attackHtml = !attacks.length
    ? ''
    : attacks.length === 1
      ? named('Attack', attacks)
      : `<table class="wa-roll-table" data-dice="d${attacks.length}"><thead><tr><th><button type="button" class="wa-dice" data-roll="d${attacks.length}" data-table="1" title="Roll on this table">D${attacks.length}</button></th><th>Attack</th></tr></thead><tbody>${attacks
          .map((a, i) => `<tr><td>${i + 1}</td><td>${a.name ? `<b>${renderInline(a.name, env)}</b> ` : ''}${renderInline(a.text, env)}</td></tr>`)
          .join('')}</tbody></table>`;
  return `<section class="wa-stat" data-stat="${escapeHtml(title)}"><h3 class="wa-stat-title">${escapeHtml(text(stats.name) || title)}</h3>${rows.length ? `<dl class="wa-stat-main">${rows.join('')}</dl>` : ''}${
    attrs.length ? `<dl class="wa-stat-attrs">${attrs.join('')}</dl>` : ''
  }${skills.length ? `<p class="wa-stat-skills"><b>Skills</b> ${skills.map(([n, v]) => checkButton(n, v, known.some(([k]) => k === 'Ferocity'))).join(' ')}</p>` : ''}${other.map(([k, v]) => `<p><b>${escapeHtml(k)}.</b> ${renderInline(v, env)}</p>`).join('')}${named(
    'Traits',
    [...entriesOf(get(/^traits?$/i)), ...entriesOf(get(/^(abilities|heroic[ _]abilities)$/i))],
  )}${named('Gear', [...entriesOf(get(/^weapons?$/i)), ...entriesOf(get(/^gear$/i))])}${attackHtml}${named('Notes', entriesOf(get(/^notes?$/i)))}</section>`;
}

/** Blocks drawn as a stat block; the ds- ones are the Draw Steel Elements plugin's. */
export const isStatFence = (lang: string) => lang === 'statblock' || lang === 'ds-statblock' || lang === 'ds-sb';

/** A ```statblock block. Null when it isn't readable; the GM then sees the usual notice. */
export function renderStatFence(source: string, title: string, env: RenderEnv, player: boolean): string | null {
  let data: unknown;
  try {
    data = YAML.parse(source);
  } catch {
    return null;
  }
  if (!hasStats(data)) return null;
  // Monster numbers are the GM's unless the block says otherwise.
  if (player && data.public !== true) return '';
  return renderStatBlock(title, data, env);
}
