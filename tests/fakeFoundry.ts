/** Just enough of Foundry, in memory, to run the add-on in foundry/worldforge-codex. */
type Obj = Record<string, any>;
const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));
const get = (o: Obj, p: string) => p.split('.').reduce<any>((x, k) => x?.[k], o);
const set = (o: Obj, p: string, v: unknown) => {
  const keys = p.split('.');
  const last = keys.pop()!;
  let at = o;
  for (const k of keys) at = at[k] ??= {};
  at[last] = v !== null && typeof v === 'object' && !Array.isArray(v) && typeof at[last] === 'object' && at[last] ? merge(at[last], v as Obj) : clone(v);
};
const merge = (a: Obj, b: Obj): Obj => {
  for (const [k, v] of Object.entries(b)) set(a, k, v);
  return a;
};
let n = 0;
export const randomID = () => `id${String(++n).padStart(14, '0')}`;

export class Doc {
  [k: string]: any;
  data: Obj;
  id: string;
  pages = new Map<string, Doc>() as Map<string, Doc> & { [Symbol.iterator](): any; find?: any };
  constructor(data: Obj, public documentName = 'JournalEntry', public parent: Doc | null = null) {
    this.data = clone({ flags: {}, ownership: { default: 0 }, ...data, pages: undefined });
    this.id = data._id ?? randomID();
    for (const p of data.pages ?? []) {
      const page = new Doc(p, 'JournalEntryPage', this);
      this.pages.set(page.id, page);
    }
    const values = () => this.pages.values();
    Object.defineProperty(this.pages, Symbol.iterator, { value: values });
  }
  get uuid(): string { return this.parent ? `${this.parent.uuid}.JournalEntryPage.${this.id}` : `JournalEntry.${this.id}`; }
  get name() { return this.data.name; }
  get flags() { return this.data.flags; }
  get text() { return this.data.text; }
  get type() { return this.data.type; }
  get sort() { return this.data.sort; }
  get ownership() { return this.data.ownership; }
  get folder() { return null; }
  get isOwner() { return true; }
  canUserModify() { return true; }
  testUserPermission() { return true; }
  getFlag(scope: string, key: string) { return clone(get(this.data.flags[scope] ?? {}, key)); }
  async setFlag(scope: string, key: string, value: unknown) { return this.update({ [`flags.${scope}.${key}`]: value }); }
  async update(changes: Obj) {
    await null;
    merge(this.data, changes);
    // Foundry tidies the HTML it is given.
    if (this.data.text?.content) this.data.text.content = this.data.text.content.replace(/<br\/>/g, '<br>');
    return this;
  }
  async updateEmbeddedDocuments(_t: string, list: Obj[]) { for (const { _id, ...c } of list) await this.pages.get(_id)!.update(c); }
  async createEmbeddedDocuments(_t: string, list: Obj[]) {
    return list.map((d) => {
      const page = new Doc(d, 'JournalEntryPage', this);
      this.pages.set(page.id, page);
      return page;
    });
  }
}

/** Puts it where the add-on looks: in the global names Foundry has. */
export function fakeFoundry() {
  const journal: Doc[] = [];
  const stored = new Map<string, File>();
  const settings = new Map<string, unknown>([['campaign-codex.useOrganizedFolders', false], ['campaign-codex.maxRegionDepth', 5]]);
  const g = globalThis as Obj;
  g.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { INHERIT: -1, NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 }, JOURNAL_ENTRY_PAGE_FORMATS: { HTML: 1 } };
  g.foundry = {
    utils: { deepClone: clone, randomID, getProperty: get, setProperty: set, escapeHTML: (s: string) => s.replace(/</g, '&lt;') },
    applications: {
      instances: new Map(),
      apps: { FilePicker: { implementation: {
        browse: async (_s: string, dir: string) => {
          if (!stored.size) throw new Error('No such folder');
          return { files: [...stored.keys()].filter((k) => k.startsWith(dir)) };
        },
        createDirectory: async () => undefined,
        upload: async (_s: string, dir: string, file: File) => (stored.set(`${dir}/${file.name}`, file), { path: `${dir}/${file.name}` }),
      } } },
    },
  };
  g.JournalEntry = { create: async (d: Obj) => { const doc = new Doc(d); journal.push(doc); return doc; } };
  g.fromUuid = async (uuid: string) => journal.find((j) => j.uuid === uuid) ?? null;
  g.ui = { notifications: { info() {}, warn() {}, error() {} } };
  g.game = { user: { isGM: true, id: 'gm' }, world: { id: 'test' }, journal, modules: new Map(), settings: { get: (a: string, b: string) => settings.get(`${a}.${b}`), set: async (a: string, b: string, v: unknown) => settings.set(`${a}.${b}`, v) }, i18n: { localize: (s: string) => s, format: (s: string) => s } };
  return { journal, stored, game: g.game as Obj, find: (name: string) => journal.find((j) => j.name === name)! };
}
