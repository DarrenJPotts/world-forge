import { useEffect, useMemo, useState } from 'react';
import { assistantApi } from '../api';
import { PROVIDER_PRESETS, type ProviderInfo, type ProviderKind } from '../../shared/assistant';
import { groupBy } from '../../shared/groups';
import { Options } from './Options';

interface Draft {
  id?: string;
  presetId: string;
  name: string;
  kind: ProviderKind;
  baseURL: string;
  apiKey: string;
  clearKey: boolean;
  models: string[];
  envKey?: string;
  key: ProviderInfo['key'];
  command: string;
}

const fromPreset = (presetId: string): Draft => {
  const p = PROVIDER_PRESETS.find((x) => x.id === presetId) ?? PROVIDER_PRESETS[0];
  return { presetId: p.id, name: p.id === 'custom' ? '' : p.name, kind: p.kind, baseURL: p.baseURL, apiKey: '', clearKey: false, models: p.models, envKey: p.envKey, key: 'none', command: '' };
};

const fromInfo = (p: ProviderInfo): Draft => ({
  id: p.id,
  presetId: p.kind === 'codex' ? 'codex' : (PROVIDER_PRESETS.find((x) => x.baseURL === p.baseURL && x.kind === p.kind)?.id ?? 'custom'),
  name: p.name,
  kind: p.kind,
  baseURL: p.baseURL,
  apiKey: '',
  clearKey: false,
  models: p.models,
  envKey: p.envKey,
  key: p.key,
  command: p.command ?? '',
});

/** Add and edit AI providers. Keys are sent to the local server once and never come back. */
export function ProviderSettings({ onClose, onChanged }: { onClose: () => void; onChanged: (providers: ProviderInfo[]) => void }) {
  const [providers, setProviders] = useState<ProviderInfo[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [available, setAvailable] = useState<string[] | null>(null);
  const [filter, setFilter] = useState('');
  const [newModel, setNewModel] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const reload = async () => {
    const list = await assistantApi.providers();
    setProviders(list);
    onChanged(list);
    return list;
  };

  useEffect(() => {
    reload().then((list) => !list.length && setDraft(fromPreset('openai')), (e) => setError((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const preset = draft ? PROVIDER_PRESETS.find((p) => p.id === draft.presetId) : undefined;

  const save = async (): Promise<ProviderInfo | null> => {
    if (!draft) return null;
    setBusy(true);
    setError(null);
    try {
      const saved = await assistantApi.saveProvider({
        id: draft.id,
        name: draft.name,
        kind: draft.kind,
        baseURL: draft.baseURL,
        models: draft.models,
        envKey: draft.envKey,
        apiKey: draft.clearKey ? '' : draft.apiKey ? draft.apiKey : undefined,
        command: draft.kind === 'codex' ? draft.command : undefined,
      });
      await reload();
      setDraft(fromInfo(saved));
      return saved;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const loadModels = async () => {
    const saved = await save();
    if (!saved) return;
    setBusy(true);
    try {
      setAvailable(await assistantApi.models(saved.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const checkCodex = async () => {
    const saved = await save();
    if (!saved) return;
    setBusy(true);
    setStatus({ ok: true, text: 'Checking…' });
    try {
      setStatus(await assistantApi.providerStatus(saved.id));
    } catch (e) {
      setStatus({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    await assistantApi.deleteProvider(id);
    await reload();
    if (draft?.id === id) setDraft(null);
  };

  const toggleModel = (m: string) => draft && setDraft({ ...draft, models: draft.models.includes(m) ? draft.models.filter((x) => x !== m) : [...draft.models, m] });
  const shownAvailable = useMemo(() => (available ?? []).filter((m) => m.toLowerCase().includes(filter.toLowerCase())).slice(0, 200), [available, filter]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog provider-dialog" role="dialog" aria-label="AI providers">
        <h2>AI providers</h2>
        <p className="muted small">
          The assistant works with any of these. Keys are kept on this computer in your Worldforge settings folder, not in the vault, and are only sent to the provider you pick.
        </p>

        <ul className="provider-list">
          {providers?.map((p) => (
            <li key={p.id} className={draft?.id === p.id ? 'current' : ''}>
              <button type="button" className="provider-pick" onClick={() => (setDraft(fromInfo(p)), setAvailable(null), setStatus(null))}>
                <strong>{p.name}</strong>
                <span className="muted small">
                  {p.models.length} model{p.models.length === 1 ? '' : 's'} · {p.kind === 'codex' ? 'ChatGPT sign-in' : p.key === 'saved' ? 'key saved' : p.key === 'env' ? `key from ${p.envKey}` : 'no key'}
                </span>
              </button>
              <button type="button" className="link-button" onClick={() => remove(p.id)} aria-label={`Remove ${p.name}`}>
                Remove
              </button>
            </li>
          ))}
          <li>
            <button type="button" onClick={() => (setDraft(fromPreset('openai')), setAvailable(null))}>
              + Add a provider
            </button>
          </li>
        </ul>

        {draft && (
          <div className="provider-form">
            {!draft.id && (
              <label>
                Service
                <select value={draft.presetId} onChange={(e) => (setDraft(fromPreset(e.target.value)), setAvailable(null), setStatus(null))}>
                  <Options groups={groupBy(PROVIDER_PRESETS, (p) => (p.id === 'custom' ? 'Other' : /localhost/.test(p.baseURL) ? 'On this computer' : 'Online'))} of={(p) => ({ value: p.id, name: p.name })} />
                </select>
              </label>
            )}
            {preset?.note && <p className="muted small">{preset.note}</p>}
            <label>
              Name
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Groq" />
            </label>
            {draft.kind === 'codex' && (
              <>
                <label>
                  Codex program (optional)
                  <input value={draft.command} onChange={(e) => setDraft({ ...draft, command: e.target.value })} placeholder="Leave empty to find codex on PATH, or e.g. C:\Users\you\…\codex.exe" />
                </label>
                <div className="codex-check">
                  <button type="button" onClick={checkCodex} disabled={busy}>
                    Check Codex
                  </button>
                  {status && <span className={`small ${status.ok ? 'ok' : 'form-error'}`}>{status.text}</span>}
                </div>
              </>
            )}
            {draft.kind !== 'codex' && (draft.presetId === 'custom' || draft.id) && (
              <>
                <label>
                  Address (base URL)
                  <input value={draft.baseURL} onChange={(e) => setDraft({ ...draft, baseURL: e.target.value })} placeholder="https://api.example.com/v1" />
                </label>
                <label>
                  Protocol
                  <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as ProviderKind })}>
                    <option value="openai">OpenAI-compatible (Chat Completions)</option>
                    <option value="anthropic">Anthropic Messages API</option>
                  </select>
                </label>
              </>
            )}
            {draft.kind !== 'codex' && (preset?.needsKey ?? true) && (
              <label>
                API key
                <input
                  type="password"
                  autoComplete="off"
                  value={draft.apiKey}
                  onChange={(e) => setDraft({ ...draft, apiKey: e.target.value, clearKey: false })}
                  placeholder={draft.key === 'saved' ? 'Saved. Leave empty to keep it.' : draft.key === 'env' ? `Using ${draft.envKey} from the environment` : draft.envKey ? `Paste a key, or set ${draft.envKey}` : 'Paste a key'}
                />
                {draft.key === 'saved' && (
                  <span className="small">
                    <label className="inline-check">
                      <input type="checkbox" checked={draft.clearKey} onChange={(e) => setDraft({ ...draft, clearKey: e.target.checked, apiKey: '' })} /> Remove the saved key
                    </label>
                  </span>
                )}
              </label>
            )}

            <div className="provider-models">
              <span className="small muted">Models in the picker</span>
              <div className="model-chips">
                {draft.models.map((m) => (
                  <button key={m} type="button" className="model-chip" onClick={() => toggleModel(m)} title="Remove from the picker">
                    {m} ×
                  </button>
                ))}
                {!draft.models.length && <span className="muted small">None yet: add one below or load the list.</span>}
              </div>
              <div className="model-add">
                <input
                  value={newModel}
                  onChange={(e) => setNewModel(e.target.value)}
                  placeholder="Model name, e.g. gpt-5 or qwen3"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newModel.trim()) {
                      e.preventDefault();
                      if (!draft.models.includes(newModel.trim())) setDraft({ ...draft, models: [...draft.models, newModel.trim()] });
                      setNewModel('');
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={!newModel.trim()}
                  onClick={() => {
                    if (!draft.models.includes(newModel.trim())) setDraft({ ...draft, models: [...draft.models, newModel.trim()] });
                    setNewModel('');
                  }}
                >
                  Add
                </button>
                <button type="button" onClick={loadModels} disabled={busy} title="Save, then ask the provider which models it has">
                  Load models
                </button>
              </div>
              {available && (
                <div className="model-available">
                  <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={`Filter ${available.length} models…`} />
                  <ul>
                    {shownAvailable.map((m) => (
                      <li key={m}>
                        <label className="inline-check">
                          <input type="checkbox" checked={draft.models.includes(m)} onChange={() => toggleModel(m)} /> {m}
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
          {draft && (
            <button type="button" className="primary" onClick={save} disabled={busy || (draft.kind !== 'codex' && !draft.baseURL.trim())}>
              {draft.id ? 'Save' : 'Add provider'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
