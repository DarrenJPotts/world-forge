import type { VaultIndex, VaultInfo } from '../shared/types';
import type { HealthReport } from '../shared/health';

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

export const api = {
  info: (): Promise<VaultInfo> => req('/api/info').then((r) => r.json()),
  index: (): Promise<VaultIndex> => req('/api/index').then((r) => r.json()),
  read: (path: string) => req(`/api/note${q(path)}`).then((r) => r.text()),
  save: (path: string, text: string) => req(`/api/note${q(path)}`, writeInit('PUT', text)).then(() => undefined),
  create: (path: string, text: string) => req(`/api/note${q(path)}`, writeInit('POST', text)).then(() => undefined),
  fileUrl: (path: string) => `/api/file${q(path)}`,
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
  health: (): Promise<HealthReport & { ignored: string[] }> => req('/api/health').then((r) => r.json()),
  linkMention: (path: string, phrase: string, target: string): Promise<boolean> =>
    req('/api/link-mention', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' }, body: JSON.stringify({ path, phrase, target }) })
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
  setVisibility: (path: string, state: 'hidden' | 'shown' | null) =>
    req('/api/visibility', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' },
      body: JSON.stringify({ path, state }),
    }).then(() => undefined),
};

export const noteHref = (path: string) => `#/note/${encodeURIComponent(path)}`;
export const newHref = (title: string) => `#/new/${encodeURIComponent(title)}`;
