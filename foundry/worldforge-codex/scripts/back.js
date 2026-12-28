/**
 * What the GM changed in Codex since the last import, for Worldforge to show and put in its notes.
 * Each part was remembered as it stood when it was last written (`base` in import.js), so both
 * versions go in the file and Worldforge can tell a change made here from one made there.
 */
import { CODEX, hash, ID, isKind, questPart, readPage } from './import.js';

const JOURNAL = /^JournalEntry\.([A-Za-z0-9]+)/;
const readable = (doc) => (doc.ownership?.default ?? 0) >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER;

/** Links to sheets, by the note they came from. Links to anything else in Foundry become words. */
export function portable(html, docs) {
  const nameOf = (uuid) => {
    try {
      return docs.get(JOURNAL.exec(uuid)?.[1])?.name ?? foundry.utils.fromUuidSync?.(uuid)?.name ?? '';
    } catch {
      return '';
    }
  };
  return String(html ?? '').replace(/@(UUID|JournalEntry|Actor|Item|Compendium)\[([^\]]+)\](?:\{([^}]*)\})?/g, (_m, kind, target, label) => {
    const uuid = kind === 'UUID' ? target : `${kind}.${target}`;
    const doc = docs.get(JOURNAL.exec(uuid)?.[1]);
    const words = (label || nameOf(uuid)).replace(/[{}]/g, '');
    if (!doc) return words;
    const key = doc.getFlag(ID, 'key');
    return key ? `@UUID[worldforge:${encodeURIComponent(key)}]{${words}}` : isKind(doc.getFlag(CODEX, 'type')) ? `@UUID[worldforge-new:${doc.id}]{${words}}` : words;
  });
}

/** A quest, from what questPart gives. */
const questOf = (q) => ({ state: q.failed ? 'failed' : q.completed ? 'done' : q.inactive ? 'inactive' : 'active', objectives: q.objectives.filter((o) => o.text.trim()).map((o) => ({ text: o.text, done: o.completed, visible: o.visible, depth: o.depth })) });

/** @returns {{ file: object, changed: number, made: number, unsure: string[] }} */
export function collectChanges(opts = { made: true }) {
  const docs = new Map([...game.journal].map((j) => [j.id, j]));
  const sheets = [];
  const unsure = [];
  const seen = new Set();
  let made = 0;
  const ref = (uuid) => {
    const doc = docs.get(JOURNAL.exec(uuid ?? '')?.[1]);
    if (!doc) return null;
    const key = doc.getFlag(ID, 'key');
    return key ? { key } : { sheet: doc.id };
  };
  /** The place somebody is in: Codex keeps that on the place. */
  const homeOf = (doc) => {
    const holds = (j) => (j.getFlag(CODEX, 'data.linkedNPCs') ?? []).includes(doc.uuid);
    for (const kind of ['location', 'shop', 'region']) {
      const place = [...docs.values()].find((j) => j.getFlag(CODEX, 'type') === kind && holds(j));
      if (place) return ref(place.uuid);
    }
    return null;
  };
  for (const doc of docs.values()) {
    const kind = doc.getFlag(CODEX, 'type');
    if (!isKind(kind)) continue;
    const key = doc.getFlag(ID, 'key') ?? null;
    const quests = doc.getFlag(CODEX, 'data.quests') ?? [];
    const base = { id: doc.id, key, kind, name: doc.name, open: readable(doc) };
    if (!key) {
      made++;
      if (!opts.made) continue;
      const data = doc.getFlag(CODEX, 'data') ?? {};
      const info = readPage(doc, 'info') || (kind === 'quest' ? quests[0]?.description : '') || '';
      sheets.push({
        ...base,
        made: {
          info: portable(info, docs),
          notes: portable(readPage(doc, 'notes'), docs),
          within: kind === 'npc' ? homeOf(doc) : kind === 'shop' ? ref(data.linkedLocation) : kind === 'location' ? ref(data.parentRegion) : kind === 'region' ? ref(data.parentRegions?.[0]) : null,
          giver: kind === 'quest' ? ref(quests[0]?.questGiverUuid) : null,
          more: Math.max(0, quests.length - 1),
          ...(kind === 'quest' && quests[0] ? { quest: questOf(questPart(quests[0])) } : {}),
        },
      });
      continue;
    }
    // A copy the GM made: the first is the original.
    if (seen.has(key)) continue;
    seen.add(key);
    const last = doc.getFlag(ID, 'last') ?? {};
    const changed = {};
    let lost = false;
    const look = (name, present, value) => {
      const was = last[name];
      if (!was || was.kept === hash(present)) return;
      if (was.base === undefined) lost = true;
      else changed[name] = { from: value(was.base), to: value(present) };
    };
    look('name', doc.name, (v) => v);
    look('info', readPage(doc, 'info'), (v) => portable(v, docs));
    look('notes', readPage(doc, 'notes'), (v) => portable(v, docs));
    if (kind === 'quest' && last.quest && quests[0] && last.quest.kept !== hash(questPart(quests[0]))) {
      if (last.quest.base === undefined) lost = true;
      else changed.quest = { from: questOf(last.quest.base), to: questOf(questPart(quests[0])) };
    }
    if (lost) unsure.push(doc.name);
    if (Object.keys(changed).length) sheets.push({ ...base, changed });
  }
  const file = { format: 'worldforge-codex-changes', version: 1, world: String(game.world.title ?? game.world.id), saved: Date.now(), sheets };
  return { file, changed: sheets.filter((s) => s.changed).length, made, unsure };
}
