import type { GuestState, BackupChange, BackupInfo, DesktopStatus, NoteVersion, VaultIndex, VaultInfo, ReplaceHit, PublishState } from '../shared/types';
import type { ReplaceOptions } from '../shared/replace';
import type { AssistantEvent, AssistantRequest, ChatItem, ProviderInfo, ProviderInput } from '../shared/assistant';
import type { Arms } from '../shared/arms';
import type { HealthReport } from '../shared/health';
import type { SearchHit } from '../shared/search';

async function req(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
  return res;
}

const q = (path: string) => `?path=${encodeURIComponent(path)}`;
const writeInit = (method: string, body: string): RequestInit => ({
  method,
  headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Worldforge': '1' },
  body,
});

export const boardHref = (path: string) => `#/board/${encodeURIComponent(path)}`;

/** Pictures changed since the page was opened: a new address, or the browser goes on showing the old one. */
const redrawn = new Map<string, number>();
export const pictureChanged = (path: string) => void redrawn.set(path.toLowerCase(), (redrawn.get(path.toLowerCase()) ?? 0) + 1);

export const api = {
  info: (): Promise<VaultInfo> => req('/api/info').then((r) => r.json()),
  /** The desktop app's update status; null outside the desktop app. */
  desktop: (): Promise<DesktopStatus | null> => fetch('/api/desktop').then((r) => (r.ok ? r.json() : null), () => null),
  restart: () => req('/api/desktop/restart', writeInit('POST', '')).then(() => undefined),
  openWindow: (hash: string) => req(`/api/desktop/window?hash=${encodeURIComponent(hash)}`, writeInit('POST', '')).then(() => undefined),
  setOnTop: (win: number, on: boolean) => req(`/api/desktop/on-top?win=${win}&on=${on ? 1 : 0}`, writeInit('POST', '')).then(() => undefined),
  index: (): Promise<VaultIndex> => req('/api/index').then((r) => r.json()),
  read: (path: string) => req(`/api/note${q(path)}`).then((r) => r.text()),
  save: (path: string, text: string) => req(`/api/note${q(path)}`, writeInit('PUT', text)).then(() => undefined),
  create: (path: string, text: string) => req(`/api/note${q(path)}`, writeInit('POST', text)).then(() => undefined),
  board: (path: string): Promise<{ text: string; mtime: number; prefix: string }> => req(`/api/board${q(path)}`).then((r) => r.json()),
  /** `base`: the time of change the board was read with; 0 makes a new one. */
  saveBoard: (path: string, text: string, base: number, leaving = false): Promise<{ mtime: number }> => req(`/api/board${q(path)}&base=${base}`, { ...writeInit('PUT', text), keepalive: leaving && text.length < 60_000 }).then((r) => r.json()),
  fileUrl: (path: string) => `/api/file${q(path)}${redrawn.has(path.toLowerCase()) ? `&v=${redrawn.get(path.toLowerCase())}` : ''}`,
  upload: (file: File, note: string | null): Promise<string> =>
    req(`/api/upload?name=${encodeURIComponent(file.name || 'pasted.png')}${note ? `&note=${encodeURIComponent(note)}` : ''}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'X-Worldforge': '1' },
      body: file,
    })
      .then((r) => r.json())
      .then((j: { path: string }) => j.path),
  setCategoryImage: (slugPath: string, image: string | null) =>
    req('/api/category-image', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' },
      body: JSON.stringify({ slugPath, image }),
    }).then(() => undefined),
  search: (q: string): Promise<SearchHit[]> => req(`/api/search?q=${encodeURIComponent(q)}`).then((r) => r.json()),
  health: (): Promise<HealthReport & { ignored: string[] }> => req('/api/health').then((r) => r.json()),
  linkMention: (path: string, phrase: string, target: string): Promise<boolean> =>
    req('/api/link-mention', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' }, body: JSON.stringify({ path, phrase, target }) })
      .then((r) => r.json())
      .then((j: { linked: boolean }) => j.linked),
  linkBracket: (path: string, text: string): Promise<boolean> =>
    req('/api/link-bracket', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' }, body: JSON.stringify({ path, text }) })
      .then((r) => r.json())
      .then((j: { linked: boolean }) => j.linked),
  ignoreMentions: (path: string, ignore: boolean) =>
    req('/api/ignore-mentions', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' }, body: JSON.stringify({ path, ignore }) }).then(() => undefined),
  rename: (from: string, to: string): Promise<{ moved: number; updated: string[] }> =>
    req('/api/rename', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' },
      body: JSON.stringify({ from, to }),
    }).then((r) => r.json()),
  /** Copies a note or file, beside it, and gives the copy's path. */
  duplicate: (path: string): Promise<{ path: string }> =>
    req('/api/duplicate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' },
      body: JSON.stringify({ path }),
    }).then((r) => r.json()),
  /** Moves a note, file or folder to the vault's .trash folder. */
  remove: (path: string): Promise<{ path: string; trashed: string; files: number }> =>
    req('/api/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' },
      body: JSON.stringify({ path }),
    }).then((r) => r.json()),
  restore: (trashed: string, path: string): Promise<{ path: string }> =>
    req('/api/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' },
      body: JSON.stringify({ trashed, path }),
    }).then((r) => r.json()),
  setVisibility: (path: string, state: 'hidden' | 'shown' | null) =>
    req('/api/visibility', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' },
      body: JSON.stringify({ path, state }),
    }).then(() => undefined),
};

const send = (method: string, body?: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });

/** Coats of arms: SVG pictures with their design inside. */
export const armsApi = {
  list: (): Promise<{ path: string; mtime: number }[]> => req('/api/arms').then((r) => r.json()),
  read: (path: string) => req(`/api/file${q(path)}`, { cache: 'no-store' }).then((r) => r.text()),
  create: (name: string, note: string | null, arms: Arms): Promise<{ path: string }> => req(`/api/arms?name=${encodeURIComponent(name)}${note ? `&note=${encodeURIComponent(note)}` : ''}`, send('POST', arms)).then((r) => r.json()),
  save: (path: string, arms: Arms, base: number): Promise<{ mtime: number }> => req(`/api/arms${q(path)}&base=${base}`, send('PUT', arms)).then((r) => r.json()),
};

/** Earlier versions of notes, and the daily copies of the vault. */
export const historyApi = {
  versions: (path: string): Promise<NoteVersion[]> => req(`/api/history${q(path)}`).then((r) => r.json()),
  text: (path: string, hash: string) => req(`/api/history/version${q(path)}&hash=${hash}`).then((r) => r.text()),
  restore: (path: string, hash: string) => req('/api/history/restore', send('POST', { path, hash })).then(() => undefined),
  backups: (): Promise<BackupInfo[]> => req('/api/backups').then((r) => r.json()),
  backUpNow: (): Promise<BackupInfo> => req('/api/backups', send('POST')).then((r) => r.json()),
  changes: (day: string): Promise<BackupChange[]> => req(`/api/backups/${day}`).then((r) => r.json()),
  backupText: (day: string, path: string) => req(`/api/backups/${day}/file${q(path)}`).then((r) => r.text()),
  restoreFiles: (day: string, paths: string[]): Promise<{ restored: number }> => req(`/api/backups/${day}/restore`, send('POST', { paths })).then((r) => r.json()),
};

export const makeHref = (maker: import('../shared/makers').Maker, path?: string) => `#/make/${maker}${path ? `/${encodeURIComponent(path)}` : ''}`;
/** All the coats of arms, or one opened to change. */
export const armsHref = (path?: string) => `#/arms${path ? `/${encodeURIComponent(path)}` : ''}`;
export const noteHref = (path: string) => `#/note/${encodeURIComponent(path)}`;
export const folderHref = (path: string) => `#/folder/${encodeURIComponent(path)}`;
/** Only the sheet, for the players' screen. */
export const handoutHref = (path: string) => `#/handout/${encodeURIComponent(path)}`;
export const newHref = (title: string) => `#/new/${encodeURIComponent(title)}`;

export interface AssistantChat {
  id: string;
  title: string;
  updated: number;
  model: string;
  /** Brought in from another app, e.g. "Claudian". */
  source?: string;
}

export interface ClaudianScan {
  root: string | null;
  available: number;
  missing: Record<string, number>;
  error?: string;
  imported?: number;
  already?: number;
}

export const assistantApi = {
  /** Sends a message and calls onEvent for each line of the reply stream. */
  async chat(body: AssistantRequest, onEvent: (ev: AssistantEvent) => void, signal?: AbortSignal): Promise<void> {
    const res = await req('/api/assistant/chat', { ...send('POST', body), signal });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) onEvent(JSON.parse(line) as AssistantEvent);
      }
    }
  },
  /** Answers a permission card. For a card left waiting after its reply ended, says what happened. */
  answer: (runId: string | null, id: string, allow: boolean, message?: string, chatId?: string | null): Promise<{ status: 'allowed' | 'denied'; outcome: string; changed: string[] } | undefined> =>
    req('/api/assistant/permission', send('POST', { runId, id, allow, message, chatId })).then((r) => (r.status === 204 ? undefined : r.json())),
  stop: (runId: string) => req('/api/assistant/stop', send('POST', { runId })).then(() => undefined),
  chats: (): Promise<AssistantChat[]> => req('/api/assistant/chats').then((r) => r.json()),
  loadChat: (id: string): Promise<{ id: string; items: ChatItem[]; providerId: string; model: string }> => req(`/api/assistant/chats/${encodeURIComponent(id)}`).then((r) => r.json()),
  claudian: (): Promise<ClaudianScan> => req('/api/assistant/import/claudian').then((r) => r.json()),
  importClaudian: (): Promise<ClaudianScan> => req('/api/assistant/import/claudian', send('POST')).then((r) => r.json()),
  deleteChat: (id: string) => req(`/api/assistant/chats/${encodeURIComponent(id)}`, send('DELETE')).then(() => undefined),
  providers: (): Promise<ProviderInfo[]> => req('/api/assistant/providers').then((r) => r.json()),
  saveProvider: (p: ProviderInput): Promise<ProviderInfo> => req('/api/assistant/providers', send('PUT', p)).then((r) => r.json()),
  deleteProvider: (id: string) => req(`/api/assistant/providers/${encodeURIComponent(id)}`, send('DELETE')).then(() => undefined),
  providerStatus: (id: string): Promise<{ ok: boolean; text: string }> => req(`/api/assistant/providers/${encodeURIComponent(id)}/status`).then((r) => r.json()),
  models: (id: string): Promise<string[]> => req(`/api/assistant/providers/${encodeURIComponent(id)}/models`).then((r) => r.json()),
};

/** The player site: what would change, where it goes, and putting it there. */
export const publishApi = {
  state: (): Promise<PublishState> => req('/api/publish').then((r) => r.json()),
  settings: (s: { repo: string; branch: string; url: string; password?: string }): Promise<PublishState> => req('/api/publish/settings', send('PUT', s)).then((r) => r.json()),
  publish: (digest: string): Promise<PublishState> => req('/api/publish', send('POST', { digest })).then((r) => r.json()),
  openFolder: () => req('/api/publish/folder', send('POST')),
};

/** Find and replace across the vault. */
export const replaceApi = {
  preview: (o: ReplaceOptions): Promise<ReplaceHit[]> => req('/api/replace/preview', send('POST', o)).then((r) => r.json()),
  run: (o: ReplaceOptions, notes: { path: string; mtime: number }[]): Promise<{ changed: string[]; skipped: string[] }> => req('/api/replace', send('POST', { ...o, notes })).then((r) => r.json()),
  undo: (): Promise<{ changed: string[]; skipped: string[] }> => req('/api/replace/undo', send('POST')).then((r) => r.json()),
};

/** Letting others in (server/guests.ts). */
const sendJson = (method: string, body: object): RequestInit => ({ method, headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' }, body: JSON.stringify(body) });
export const guestsApi = {
  state: (): Promise<GuestState> => req('/api/guests').then((r) => r.json()),
  set: (v: { on?: boolean; port?: number; outside?: boolean }): Promise<GuestState> => req('/api/guests', sendJson('PUT', v)).then((r) => r.json()),
  code: (v: { gm?: true; player?: string; remove?: true }): Promise<GuestState> => req('/api/guests/code', sendJson('POST', v)).then((r) => r.json()),
  settle: (id: string, state: 'new' | 'taken' | 'declined') => req(`/api/suggestions/${id}`, sendJson('POST', { state })).then(() => undefined),
  sections: (path: string) => api.read(path),
};
