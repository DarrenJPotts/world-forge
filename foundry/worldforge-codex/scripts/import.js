/**
 * Makes Campaign Codex sheets from a Worldforge file. Everything Codex keeps is written with Codex's
 * own functions, so its sheets, folders and links stay the way it wants them.
 *
 * Importing again updates the same sheets. For each part of a sheet (its name, text, GM notes, picture
 * and quest) this remembers what it last wrote. A part that looks different now was changed in
 * Foundry, and is left alone unless the GM asks for it to be replaced.
 */
export const ID = 'worldforge-codex';
export const CODEX = 'campaign-codex';
const MAKE = { npc: 'createNPCJournal', tag: 'createTagJournal', location: 'createLocationJournal', region: 'createRegionJournal', shop: 'createShopJournal', quest: 'createQuestJournal' };
export const isKind = (k) => Object.hasOwn(MAKE, String(k));
const isActor = (k) => k === 'npc' || k === 'tag';

/** Reads the file, and refuses anything that isn't one of ours. */
export function readFile(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    file = null;
  }
  if (file?.format !== 'worldforge-codex' || !Array.isArray(file.sheets)) throw new Error('This is not a Worldforge file for Campaign Codex.');
  if (file.version !== 1) throw new Error('This file is from a newer Worldforge. Update the add-on first.');
  const str = (v) => (typeof v === 'string' ? v : '');
  const sheets = file.sheets
    .filter((s) => s && MAKE[s.kind] && Object.hasOwn(MAKE, s.kind) && str(s.key))
    .map((s) => ({
      key: s.key, sheet: str(s.sheet) || null, kind: s.kind, name: str(s.name) || 'Unnamed', visible: s.visible === true, info: str(s.info), notes: str(s.notes), image: str(s.image) || null,
      links: (Array.isArray(s.links) ? s.links : []).filter((l) => str(l?.to)).map((l) => ({ to: l.to, how: str(l.how) })),
      quest: s.kind === 'quest' ? { state: str(s.quest?.state), objectives: (Array.isArray(s.quest?.objectives) ? s.quest.objectives : []).filter((o) => str(o?.text)).map((o) => ({ text: o.text, done: o.done === true, visible: o.visible === true })) } : null,
    }));
  const pictures = Object.entries(file.pictures ?? {}).filter(([name, data]) => /^[a-z0-9]+\.(png|jpg|webp|gif)$/.test(name) && /^data:image\/(png|jpeg|webp|gif);base64,/.test(str(data)));
  return { name: str(file.name) || 'Worldforge', sheets, pictures: new Map(pictures) };
}

export const hash = (value) => {
  const s = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 0x01000193) >>> 0;
    b = (Math.imul(b ^ s.charCodeAt(i), 0x5bd1e995) + (a >>> 13)) >>> 0;
  }
  return `${a.toString(36)}.${b.toString(36)}`;
};

function toBlob(dataUrl) {
  const [head, body] = dataUrl.split(',');
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: /^data:([^;]+)/.exec(head)[1] });
}

/** Puts the pictures in the world's own folder. Gives the address of each one that is there. */
async function storePictures(pictures, onStep) {
  const at = new Map();
  if (!pictures.size) return at;
  const Picker = foundry.applications.apps.FilePicker.implementation;
  const dir = `worlds/${game.world.id}/worldforge`;
  let there = [];
  try {
    there = (await Picker.browse('data', dir)).files ?? [];
  } catch {
    await Picker.createDirectory('data', dir).catch(() => undefined);
  }
  for (const [name, data] of pictures) {
    onStep?.('pictures', at.size, pictures.size);
    const old = there.find((f) => f.split('/').pop() === name);
    if (old) {
      at.set(name, old);
      continue;
    }
    try {
      const done = await Picker.upload('data', dir, new File([toBlob(data)], name), {}, { notify: false });
      if (done?.path) at.set(name, done.path);
    } catch (e) {
      console.warn(`${ID} | Could not store ${name}`, e);
    }
  }
  return at;
}

const STATES = { rumour: { inactive: true }, hold: { inactive: true }, active: {}, done: { completed: true }, failed: { failed: true } };
/** The part of a quest this looks after. Rewards, rank and the rest are the GM's, in Foundry. */
export const questPart = (q) => ({
  inactive: !!q?.inactive, completed: !!q?.completed, failed: !!q?.failed, visible: !!q?.visible,
  objectives: steps(q?.objectives),
});
const steps = (list, depth = 0) => (list ?? []).flatMap((o) => [{ text: o.text ?? '', completed: !!o.completed, failed: !!o.failed, visible: !!o.visible, depth }, ...steps(o.objectives, depth + 1)]);
/** The steps as Worldforge has them, with those the GM put under another kept there. */
function arrange(old, wanted) {
  const used = new Set();
  const take = (o) => {
    const w = wanted.find((x) => x.text === o.text && !used.has(x));
    if (!w) return null;
    used.add(w);
    const { depth: _d, ...step } = w;
    return { ...o, ...step, objectives: (o.objectives ?? []).map(take).filter(Boolean) };
  };
  const kept = new Map((old ?? []).map((o) => { const done = take(o); return [done && wanted.find((x) => x.text === done.text), done]; }));
  return wanted.flatMap((w) => {
    if (kept.has(w)) return [kept.get(w)];
    const { depth: _d, ...step } = w;
    return used.has(w) ? [] : [{ id: foundry.utils.randomID(), ...step, objectives: [] }];
  });
}

/** Codex's own way of keeping text on a sheet. */
export const readPage = (doc, key) => game.modules.get(CODEX)?.api?.journalContentHelper?.getPage(doc, key)?.text?.content ?? '';

/** The words, links and pictures of a text, whatever the HTML around them looks like. */
const words = (html) => String(html ?? '').replace(/<img\b[^>]*?\bsrc="([^"]*)"[^>]*>/g, '[$1]').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, '');
const sameQuest = (a, b) => {
  const plain = (q) => JSON.stringify([q.inactive, q.completed, q.failed, q.objectives.map((o) => [words(o.text), o.completed]).sort()]);
  return plain(a) === plain(b);
};
/**
 * Whether a part changed here says nothing that the new version doesn't: the GM sent it to Worldforge,
 * and this is it coming back. `first`: a sheet made here, whose note may say more by now.
 */
function settled(name, value, present, first) {
  if (name === 'name' || name === 'image') return value === present;
  if (name === 'quest') return sameQuest(value, present);
  return words(value) === words(present) || (first && words(value).includes(words(present)));
}

/**
 * @param {ReturnType<typeof readFile>} file
 * @param {{ share: boolean, replace: boolean }} opts share: players may open the sheets of articles they can read.
 * @param {(what: string, done: number, of: number) => void} [onStep]
 */
export async function importSheets(file, opts, onStep) {
  const codex = game.campaignCodex;
  const content = game.modules.get(CODEX)?.api?.journalContentHelper;
  if (!codex || !content || !Object.values(MAKE).every((f) => typeof codex[f] === 'function')) throw new Error('Campaign Codex is not on, or is a version this add-on doesn’t know.');
  const result = { made: 0, updated: 0, same: 0, kept: [], failed: [], pictures: 0 };
  const at = await storePictures(file.pictures, onStep);
  result.pictures = file.pictures.size - at.size;

  // Every sheet that came from Worldforge, now or before.
  const known = new Map();
  for (const j of game.journal) {
    const key = j.getFlag(ID, 'key');
    const kind = key && j.getFlag(CODEX, 'type');
    // The first is the original, if the GM has made copies.
    if (kind && !known.has(key)) known.set(key, { doc: j, kind });
  }

  // First all the sheets, so that links have something to point at.
  const work = [];
  for (const [i, s] of file.sheets.entries()) {
    onStep?.('sheets', i, file.sheets.length);
    try {
      let old = known.get(s.key);
      // Made here and sent to Worldforge, or renamed there since: the note says which sheet is its own.
      if (!old && s.sheet) {
        const doc = [...game.journal].find((j) => j.id === s.sheet);
        const kind = doc?.getFlag(CODEX, 'type');
        // Not when another note in the file has it: that is the one it came from.
        const other = doc?.getFlag(ID, 'key');
        if (isKind(kind) && !(other && file.sheets.some((x) => x.key === other))) {
          old = { doc, kind };
          if (kind === s.kind) {
            await doc.setFlag(ID, 'key', s.key);
            known.set(s.key, old);
          }
        }
      }
      // It became something else in Worldforge, like a location that turned into a region.
      if (old && old.kind !== s.kind) {
        result.kept.push(`${old.doc.name}: it is another kind of article now. Delete this sheet and import again to get the new kind.`);
        continue;
      }
      let doc = old?.doc;
      if (!doc) {
        doc = isActor(s.kind) ? await codex[MAKE[s.kind]](null, s.name) : await codex[MAKE[s.kind]](s.name);
        if (!doc) throw new Error('Codex did not make a sheet.');
        await doc.setFlag(ID, 'key', s.key);
        known.set(s.key, { doc, kind: s.kind });
      }
      work.push({ s, doc, fresh: !old });
    } catch (e) {
      console.error(`${ID} | ${s.name}`, e);
      result.failed.push(s.name);
    }
  }

  const fill = (html) =>
    html
      .replace(/@UUID\[worldforge:([^\]]+)\]\{([^}]*)\}/g, (_m, key, label) => {
        let found;
        try {
          found = known.get(decodeURIComponent(key));
        } catch { /* not a name of ours */ }
        return found ? `@UUID[${found.doc.uuid}]{${label}}` : label;
      })
      .replace(/<img\b(?:[^>"]|"[^"]*")*>/g, (tag) => {
        const name = /\bsrc="worldforge-picture:([^"]+)"/.exec(tag)?.[1];
        if (!name) return tag;
        return at.has(name) ? tag.replace(`worldforge-picture:${name}`, () => at.get(name).replace(/"/g, '%22')) : '';
      });

  for (const [i, { s, doc, fresh }] of work.entries()) {
    onStep?.('text', i, work.length);
    const before = doc.getFlag(ID, 'last');
    // A sheet that was made here is open or shut as the GM left it.
    const last = before ?? (fresh ? {} : { open: (doc.ownership?.default ?? 0) >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER });
    const next = { ...last };
    let changed = false;
    let noted = !before;
    const mine = [];
    try {
      // Who may open it. It is only ever opened when the GM said so, and shut again, before anything
      // else is written, when the article has been hidden since.
      const open = s.visible && (opts.share || !!last.open);
      if (open !== !!last.open) {
        const levels = CONST.DOCUMENT_OWNERSHIP_LEVELS;
        await doc.update({ 'ownership.default': open ? levels.OBSERVER : levels.NONE });
        next.open = open;
        changed = true;
      }
      /** Writes one part, unless it was changed here. `now` reads it back, as Foundry may tidy what it is given. */
      const part = async (name, label, value, now, write) => {
        const sent = hash(value);
        const before = last[name];
        const here = now();
        const present = hash(here);
        // What it says now is kept too, so that a change made here can be sent back.
        const remember = () => (next[name] = { sent, kept: hash(now()), ...(name === 'image' ? {} : { base: now() }) });
        if (before?.sent === sent && !opts.replace) {
          if (before.base === undefined && before.kept === present && name !== 'image') noted = !!remember();
          return;
        }
        const own = before ? before.kept !== present : !fresh && name !== 'name' && !(typeof here === 'string' && !words(here));
        if (own && !opts.replace && !settled(name, value, here, !before)) {
          mine.push(label);
          return;
        }
        if (!before || before.sent !== sent || before.kept !== present) {
          await write(value);
          changed = true;
        }
        remember();
      };
      await part('name', 'name', s.name, () => doc.name, (v) => doc.update({ name: v }));
      await part('info', 'text', fill(s.info), () => readPage(doc, 'info'), (v) => content.set(doc, 'info', v));
      await part('notes', 'GM notes', fill(s.notes), () => readPage(doc, 'notes'), (v) => content.set(doc, 'notes', v));
      const image = s.image && at.get(s.image);
      if (image) await part('image', 'picture', image, () => doc.getFlag(CODEX, 'image') ?? '', (v) => doc.setFlag(CODEX, 'image', v));
      if (s.quest) {
        const state = STATES[s.quest.state] ?? {};
        const wanted = {
          inactive: false, completed: false, failed: false, ...state, visible: open,
          objectives: s.quest.objectives.map((o) => ({ text: o.text, completed: o.done, failed: false, visible: o.visible, depth: 0 })),
        };
        const quests = () => doc.getFlag(CODEX, 'data.quests') ?? [];
        await part('quest', 'quest', wanted, () => questPart(quests()[0]), async (v) => {
          const [first = codex.createDefaultQuestData(s.name), ...rest] = foundry.utils.deepClone(quests());
          await doc.setFlag(CODEX, 'data.quests', [{ ...first, ...v, objectives: arrange(first.objectives, v.objectives), updatedAt: Date.now() }, ...rest]);
        });
      }
      if (mine.length) result.kept.push(`${doc.name}: ${mine.join(', ')}`);
      if (fresh) result.made++;
      else if (changed) result.updated++;
      else result.same++;
    } catch (e) {
      console.error(`${ID} | ${s.name}`, e);
      result.failed.push(s.name);
    }
    // What did get written is remembered, even if a later part failed.
    if (changed || noted) await doc.setFlag(ID, 'last', next);
  }

  // Links once made are not made again: one that is gone was taken away here.
  for (const [i, { s, doc }] of work.entries()) {
    onStep?.('links', i, work.length);
    const done = new Set(doc.getFlag(ID, 'links') ?? []);
    const size = done.size;
    for (const l of s.links) {
      const other = known.get(l.to);
      const mark = `${l.how}:${l.to}`;
      if (!other || done.has(mark) || other.doc.uuid === doc.uuid) continue;
      try {
        if (await link(codex, { doc, kind: s.kind }, other, l.how)) done.add(mark);
      } catch (e) {
        console.warn(`${ID} | Could not link ${doc.name} to ${other.doc.name}`, e);
      }
    }
    if (done.size !== size) await doc.setFlag(ID, 'links', [...done]);
  }
  return result;
}

/** Links two sheets the way dropping one on the other would. False when Codex has no such link. */
async function link(codex, a, b, how) {
  if (a.kind === 'quest' || b.kind === 'quest') {
    if (a.kind === b.kind) return false;
    const [quest, other] = a.kind === 'quest' ? [a, b] : [b, a];
    const [first, ...rest] = foundry.utils.deepClone(quest.doc.getFlag(CODEX, 'data.quests') ?? []);
    if (!first) return false;
    if (how === 'giver' && !first.questGiverUuid) first.questGiverUuid = other.doc.uuid;
    else if (!(first.relatedUuids ?? []).includes(other.doc.uuid)) first.relatedUuids = [...(first.relatedUuids ?? []), other.doc.uuid];
    await quest.doc.setFlag(CODEX, 'data.quests', [first, ...rest]);
    await codex.initializeJournalRelationships(quest.doc);
    return true;
  }
  if (isActor(a.kind) && isActor(b.kind)) {
    await codex.linkNPCToNPC(a.doc, b.doc);
    return true;
  }
  if (isActor(a.kind) || isActor(b.kind)) {
    const [who, where] = isActor(a.kind) ? [a, b] : [b, a];
    const f = { location: 'linkLocationToNPC', region: 'linkRegionToNPC', shop: 'linkShopToNPC' }[where.kind];
    await codex[f](where.doc, who.doc);
    return true;
  }
  // Places: one inside the other.
  const [inner, outer] = how === 'inside' ? [a, b] : a.kind === 'region' ? [b, a] : [a, b];
  if (inner.kind === 'shop' && outer.kind === 'location') await codex.linkLocationToShop(outer.doc, inner.doc);
  else if (inner.kind === 'shop' && outer.kind === 'region') await codex.linkRegionToShop(outer.doc, inner.doc);
  else if (inner.kind === 'location' && outer.kind === 'region') await codex.linkRegionToLocation(outer.doc, inner.doc);
  else if (inner.kind === 'region' && outer.kind === 'region' && how === 'inside') await codex.linkRegionToRegion(outer.doc, inner.doc);
  else return false;
  return true;
}
