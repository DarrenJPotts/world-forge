/**
 * Worldforge Link. Runs only in the active game master's browser, and only talks to Worldforge
 * on that same computer. Players' browsers load this file but do nothing with it.
 */
const ID = "worldforge-link";
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

Hooks.once("init", () => {
  // Kept in this browser only: world settings can be read by every player.
  const setting = (key, name, hint, value) => game.settings.register(ID, key, { name, hint, scope: "client", config: true, type: String, default: value, onChange: () => restart() });
  setting("address", "Worldforge address", "Shown on Worldforge's Foundry page. It must be on this computer.", "http://127.0.0.1:4319");
  setting("key", "Worldforge key", "Copy it from Worldforge's Foundry page. Only the game master needs it.", "");
});

const inCharge = () => game.user.isGM && (game.users.activeGM ?? game.user) === game.user;
const address = () => game.settings.get(ID, "address").trim().replace(/\/+$/, "");
const key = () => game.settings.get(ID, "key").trim();

let run = 0;
let told = false;

function restart() {
  if (!game.user?.isGM) return;
  told = false;
  void listen(++run);
}

const call = (path, body) =>
  fetch(`${address()}/api/foundry-link/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "X-Worldforge-Key": key(), ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Asks Worldforge for work, does it, and asks again. */
async function listen(mine) {
  let up = false;
  while (mine === run) {
    if (!inCharge() || !key() || !LOCAL.test(address())) {
      await sleep(5000);
      continue;
    }
    try {
      if (!up) await sendState(true);
      const res = await call("next");
      if (res.status === 401) {
        if (!told) ui.notifications.warn("Worldforge Link: the key is not the one on Worldforge's Foundry page.");
        told = true;
        up = false;
        await sleep(15000);
        continue;
      }
      if (!res.ok) throw new Error(res.statusText);
      if (!up) ui.notifications.info("Connected to Worldforge.");
      up = true;
      told = false;
      for (const command of (await res.json()).commands) {
        let result = {};
        try {
          result = (await (commands[command.do] ?? unknown)(command)) ?? {};
        } catch (error) {
          console.error(ID, error);
          result = { error: error.message };
        }
        await call("done", { ...result, id: command.id });
      }
    } catch {
      // Worldforge is closed, or this computer was asleep.
      up = false;
      await sleep(5000);
    }
  }
}

// ---------------------------------------------------------------------------
// Out: the party and the fight
// ---------------------------------------------------------------------------

const full = src => {
  if (!src) return "";
  if (/^(https?:|data:)/.test(src)) return src;
  return new URL(foundry.utils.getRoute(src), location.origin).href;
};
const number = v => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : null);

/** Hit points, and Dragonbane's willpower, wherever the system keeps them. */
function describe(actor) {
  const s = actor.system ?? {};
  const hp = s.hitPoints ?? s.attributes?.hp ?? s.hp ?? {};
  const wp = s.willPoints;
  const effects = [...(actor.appliedEffects ?? [])].filter(e => e.statuses?.size).map(e => e.name);
  const own = Object.entries(s.conditions ?? {}).filter(([, c]) => c?.value === true).map(([id]) => game.i18n.localize(`DoD.conditions.${id}`));
  return {
    uuid: actor.uuid,
    name: actor.name,
    img: full(actor.img),
    hp: number(hp.value),
    max: number(hp.max),
    wp: number(wp?.value),
    wpMax: number(wp?.max),
    conditions: [...new Set([...own, ...effects])]
  };
}

function party() {
  const players = game.users.filter(u => !u.isGM);
  return game.actors
    .filter(a => a.type === "character" && players.some(u => u.character === a || a.ownership[u.id] === CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER))
    .map(a => ({
      ...describe(a),
      player: (players.find(u => u.character === a) ?? players.find(u => a.ownership[u.id] === CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER))?.name,
      kin: a.items.find(i => i.type === "kin")?.name,
      profession: a.items.find(i => i.type === "profession")?.name
    }));
}

function state() {
  const combat = game.combat;
  return {
    world: game.world.title,
    system: game.system.id,
    scene: canvas.scene?.name ?? null,
    party: party(),
    combat: combat && {
      round: combat.round,
      current: combat.combatant?.id ?? null,
      combatants: combat.combatants.filter(c => c.actor).map(c => ({
        ...describe(c.actor), id: c.id, name: c.name, initiative: number(c.initiative), hidden: c.hidden, defeated: c.isDefeated
      }))
    }
  };
}

let last = "";
async function sendState(force = false) {
  if (!inCharge() || !key() || !LOCAL.test(address())) return;
  const now = JSON.stringify(state());
  if (!force && now === last) return;
  const res = await call("state", JSON.parse(now));
  last = res.ok ? now : "";
}
// Many of these come at once: one report a moment later covers them all.
let timer = null;
const changed = () => {
  if (timer || !game.user.isGM) return;
  timer = setTimeout(() => {
    timer = null;
    sendState().catch(() => (last = ""));
  }, 250);
};

Hooks.once("ready", () => {
  if (!game.user.isGM) return;
  const documents = ["Actor", "Item", "ActiveEffect", "Combat", "Combatant"];
  for (const d of documents) for (const what of ["create", "update", "delete"]) Hooks.on(`${what}${d}`, changed);
  Hooks.on("updateToken", changed);
  Hooks.on("updateUser", changed);
  Hooks.on("canvasReady", changed);
  restart();
});

// ---------------------------------------------------------------------------
// In: what Worldforge asks for
// ---------------------------------------------------------------------------

const unknown = c => {
  throw new Error(`This version of the module does not know how to do “${c.do}”. Update it.`);
};

async function journal(command, page) {
  const flag = { [ID]: { key: command.key } };
  let entry = game.journal.find(j => j.getFlag(ID, "key") === command.key);
  if (entry) {
    await entry.update({ name: command.name, "ownership.default": CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER });
    const [old] = entry.pages.contents;
    if (old) await old.update({ ...page, name: command.name });
    else await entry.createEmbeddedDocuments("JournalEntryPage", [{ ...page, name: command.name }]);
  } else {
    const folder =
      game.folders.find(f => f.type === "JournalEntry" && f.getFlag(ID, "folder")) ??
      (await getDocumentClass("Folder").create({ name: "Worldforge", type: "JournalEntry", flags: { [ID]: { folder: true } } }));
    entry = await getDocumentClass("JournalEntry").create({
      name: command.name, folder: folder.id, flags: flag, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER }, pages: [{ ...page, name: command.name }]
    });
  }
  return entry;
}

const Journal = () => foundry.documents.collections.Journal;

const commands = {
  /** A handout: kept in the journal, and put on every screen. */
  async picture(c) {
    const picker = foundry.applications.apps.FilePicker.implementation;
    const dir = `worlds/${game.world.id}/worldforge`;
    await picker.createDirectory("data", dir).catch(() => {}); // it is already there
    const blob = await (await fetch(c.data)).blob();
    if (blob.type !== "image/png") throw new Error("Expected a PNG picture.");
    // A new name each time, so nobody sees an old copy their browser kept.
    const name = `${c.name.slugify({ strict: true }) || "handout"}-${Date.now().toString(36)}.png`;
    const { path } = await picker.upload("data", dir, new File([blob], name, { type: "image/png" }), {}, { notify: false });
    if (!path) throw new Error("Foundry did not take the picture.");
    const entry = await journal(c, { type: "image", src: path });
    if (c.show) Journal().showImage(path, { title: c.name, uuid: entry.uuid });
  },

  async journal(c) {
    const entry = await journal(c, { type: "text", text: { content: c.html, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML } });
    if (c.show) await Journal().show(entry, { force: true });
  },

  /** Hidden tokens in the middle of the view, in the combat tracker. */
  async encounter(c) {
    const scene = canvas.scene;
    if (!scene) throw new Error("Open a scene in Foundry first.");
    const size = canvas.grid.size;
    const centre = canvas.stage.pivot;
    const wide = Math.ceil(Math.sqrt(c.foes.length));
    const unknownNames = new Set();
    const placed = [];
    for (const [i, foe] of c.foes.entries()) {
      const actor = await actorFor(foe);
      if (!actor) {
        unknownNames.add(foe.kind);
        continue;
      }
      const at = scene.grid.getSnappedPoint({ x: centre.x + ((i % wide) - wide / 2) * size, y: centre.y + (Math.floor(i / wide) - wide / 2) * size }, { mode: CONST.GRID_SNAPPING_MODES.TOP_LEFT_CORNER });
      const token = await actor.getTokenDocument({ ...at, hidden: true, name: foe.name, actorLink: false });
      placed.push({ foe, token: token.toObject() });
    }
    if (!placed.length) throw new Error(`Foundry has no actors called ${[...unknownNames].join(", ")}.`);
    const tokens = await scene.createEmbeddedDocuments("Token", placed.map(p => p.token));
    const made = [];
    for (const [i, token] of tokens.entries()) {
      const { foe } = placed[i];
      const hp = foe.hp;
      if (hp && token.actor.system.hitPoints) await token.actor.update({ "system.hitPoints.base": hp, "system.hitPoints.max": hp, "system.hitPoints.value": hp });
      made.push({ id: foe.id, uuid: token.actor.uuid });
    }
    await getDocumentClass("Token").createCombatants(tokens);
    changed();
    return {
      made,
      note: unknownNames.size ? `Sent, except ${[...unknownNames].join(", ")}: Foundry has no actors by those names.` : "On the scene, hidden, with a combat ready to start."
    };
  },

  async set(c) {
    const actor = await fromUuid(c.uuid);
    if (!actor || actor.documentName !== "Actor") throw new Error("That character is no longer in Foundry.");
    const change = {};
    const hp = ["hitPoints", "attributes.hp", "hp"].find(p => foundry.utils.hasProperty(actor.system, `${p}.value`));
    if (Number.isFinite(c.hp) && hp) change[`system.${hp}.value`] = Math.max(0, Math.round(c.hp));
    if (Number.isFinite(c.wp) && actor.system.willPoints) change["system.willPoints.value"] = Math.max(0, Math.round(c.wp));
    await actor.update(change);
  }
};

/** The world's actor by that name, or for Dragonbane a new one with the numbers from the note. */
async function actorFor(foe) {
  const same = a => a.name.toLowerCase() === foe.kind.toLowerCase();
  const actor = game.actors.find(a => same(a) && a.type !== "character") ?? null;
  if (actor || game.system.id !== "dragonbane") return actor;
  const hp = foe.hp ?? 10;
  const monster = (foe.ferocity ?? 1) > 1;
  return getDocumentClass("Actor").create({
    name: foe.kind,
    type: monster ? "monster" : "npc",
    system: {
      hitPoints: { value: hp, base: hp, max: hp },
      ...(foe.movement ? { movement: { base: foe.movement, value: foe.movement } } : {}),
      ...(monster ? { armor: foe.armour ?? 0, ferocity: { base: foe.ferocity, value: foe.ferocity } } : {})
    }
  });
}
