import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { PROVIDER_PRESETS, type ProviderInfo, type ProviderInput, type ProviderKind } from '../shared/assistant';
import type { ToolSpec } from './assistant-tools';
import { codexModels } from './assistant-codex';

/**
 * AI providers for the assistant. Settings (with API keys) live in Worldforge's own folder
 * in your home directory (~/.worldforge/assistant.json), never in the vault or the repo.
 * A key can also come from an environment variable such as OPENAI_API_KEY.
 */

export const DATA_DIR = process.env.WORLDFORGE_HOME ? path.resolve(process.env.WORLDFORGE_HOME) : path.join(os.homedir(), '.worldforge');
const SETTINGS = path.join(DATA_DIR, 'assistant.json');

export interface StoredProvider {
  id: string;
  name: string;
  kind: ProviderKind;
  baseURL: string;
  models: string[];
  apiKey?: string;
  envKey?: string;
  command?: string;
}

async function readSettings(): Promise<StoredProvider[]> {
  try {
    const data = JSON.parse(await fsp.readFile(SETTINGS, 'utf8')) as { providers?: StoredProvider[] };
    return Array.isArray(data.providers) ? data.providers : [];
  } catch {
    return [];
  }
}

async function writeSettings(providers: StoredProvider[]): Promise<void> {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${SETTINGS}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify({ providers }, null, 2), { encoding: 'utf8', mode: 0o600 });
  await fsp.rename(tmp, SETTINGS);
}

const keyOf = (p: StoredProvider) => p.apiKey || (p.envKey ? process.env[p.envKey] : undefined) || '';

function info(p: StoredProvider): ProviderInfo {
  return { id: p.id, name: p.name, kind: p.kind, baseURL: p.baseURL, models: p.models, key: p.apiKey ? 'saved' : p.envKey && process.env[p.envKey] ? 'env' : 'none', envKey: p.envKey, command: p.command };
}

/**
 * The configured providers. With none saved yet, providers whose key is already in the
 * environment (OPENAI_API_KEY, ANTHROPIC_API_KEY…) appear on their own.
 */
export async function listProviders(): Promise<ProviderInfo[]> {
  const saved = await readSettings();
  if (saved.length) return saved.map(info);
  return PROVIDER_PRESETS.filter((p) => p.envKey && process.env[p.envKey]).map((p) => info({ id: p.id, name: p.name, kind: p.kind, baseURL: p.baseURL, models: p.models, envKey: p.envKey }));
}

async function allProviders(): Promise<StoredProvider[]> {
  const saved = await readSettings();
  if (saved.length) return saved;
  return PROVIDER_PRESETS.filter((p) => p.envKey && process.env[p.envKey]).map((p) => ({ id: p.id, name: p.name, kind: p.kind, baseURL: p.baseURL, models: p.models, envKey: p.envKey }));
}

export async function getProvider(id: string): Promise<StoredProvider | undefined> {
  return (await allProviders()).find((p) => p.id === id);
}

export async function saveProvider(input: ProviderInput): Promise<ProviderInfo> {
  if (input.kind !== 'openai' && input.kind !== 'anthropic' && input.kind !== 'codex') throw new Error('Unknown provider type');
  const baseURL = input.kind === 'codex' ? '' : input.baseURL.trim();
  if (input.kind !== 'codex' && !/^https?:\/\/[^\s]+$/i.test(baseURL)) throw new Error('The address must start with http:// or https://');
  const providers = await allProviders();
  const existing = input.id ? providers.find((p) => p.id === input.id) : undefined;
  const next: StoredProvider = {
    id: existing?.id ?? randomUUID().slice(0, 8),
    name: input.name.trim() || 'Provider',
    kind: input.kind,
    baseURL,
    models: [...new Set(input.models.map((m) => m.trim()).filter(Boolean))],
    envKey: input.envKey?.trim() || existing?.envKey,
    apiKey: input.kind === 'codex' ? undefined : input.apiKey === undefined ? existing?.apiKey : input.apiKey.trim() || undefined,
    command: input.kind === 'codex' ? input.command?.trim().replace(/^"(.*)"$/, '$1') || undefined : undefined,
  };
  await writeSettings(existing ? providers.map((p) => (p.id === next.id ? next : p)) : [...providers, next]);
  return info(next);
}

export async function deleteProvider(id: string): Promise<void> {
  await writeSettings((await allProviders()).filter((p) => p.id !== id));
}

const isOfficial = (p: StoredProvider) => /^https:\/\/api\.(openai|anthropic)\.com/i.test(p.baseURL);

function openai(p: StoredProvider) {
  // Local servers (Ollama, LM Studio) take any key.
  return new OpenAI({ apiKey: keyOf(p) || 'not-needed', baseURL: p.baseURL, maxRetries: 2 });
}

function anthropic(p: StoredProvider) {
  return new Anthropic({ apiKey: keyOf(p) || undefined, baseURL: p.baseURL, maxRetries: 2 });
}

/** The models a provider offers, from its own list. */
export async function fetchModels(p: StoredProvider): Promise<string[]> {
  if (p.kind === 'codex') return codexModels(p);
  const ids: string[] = [];
  if (p.kind === 'anthropic') {
    for await (const m of anthropic(p).models.list()) ids.push(m.id);
  } else {
    for await (const m of openai(p).models.list()) ids.push(m.id);
  }
  return ids.sort((a, b) => a.localeCompare(b));
}

// ---------------------------------------------------------------------------
// One conversation in a provider-neutral shape, converted for each API.

export interface ToolCall {
  id: string;
  name: string;
  /** Parsed arguments, or the raw text when the model sent invalid JSON. */
  input: unknown;
  invalid?: string;
}

/** A picture in a user message: kept as a file next to the chat; data is filled in just before sending. */
export interface MessageImage {
  file: string;
  mediaType: string;
  data?: string;
}

export type NeutralMessage =
  | { role: 'user'; text: string; images?: MessageImage[] }
  | { role: 'assistant'; text: string; toolCalls: ToolCall[]; raw?: { providerId: string; model: string; content: unknown } }
  | { role: 'tool'; results: { id: string; content: string; isError: boolean }[] };

/** Roughly 50k tokens of earlier conversation: long chats (an imported one, say) keep their latest part. */
const HISTORY_CHARS = 200_000;

/** The latest messages that fit HISTORY_CHARS, starting at a user message so tool calls stay paired. */
export function recentMessages(messages: NeutralMessage[], max = HISTORY_CHARS): NeutralMessage[] {
  let size = 0;
  let start = messages.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    size += m.role === 'tool' ? m.results.reduce((n, r) => n + r.content.length, 0) : m.text.length + JSON.stringify(m.role === 'assistant' ? m.toolCalls : []).length;
    if (size > max && start < messages.length) break;
    if (m.role === 'user') start = i;
  }
  return messages.slice(start);
}

export function toOpenAIMessages(system: string, messages: NeutralMessage[]): OpenAI.Chat.ChatCompletionMessageParam[] {
  const out: OpenAI.Chat.ChatCompletionMessageParam[] = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'user') {
      const pics = (m.images ?? []).filter((i) => i.data);
      if (!pics.length) out.push({ role: 'user', content: m.text });
      else
        out.push({
          role: 'user',
          content: [
            ...(m.text ? [{ type: 'text' as const, text: m.text }] : []),
            ...pics.map((i) => ({ type: 'image_url' as const, image_url: { url: `data:${i.mediaType};base64,${i.data}` } })),
          ],
        });
    } else if (m.role === 'assistant') {
      if (!m.text && !m.toolCalls.length) continue;
      out.push({
        role: 'assistant',
        content: m.text || null,
        ...(m.toolCalls.length
          ? { tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.invalid ?? JSON.stringify(c.input ?? {}) } })) }
          : {}),
      });
    } else for (const r of m.results) out.push({ role: 'tool', tool_call_id: r.id, content: r.content });
  }
  return out;
}

export function toAnthropicMessages(messages: NeutralMessage[], providerId: string, model: string): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  for (const m of messages) {
    if (m.role === 'user') {
      const pics = (m.images ?? []).filter((i) => i.data);
      if (!pics.length) out.push({ role: 'user', content: m.text });
      else
        out.push({
          role: 'user',
          content: [
            ...pics.map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.mediaType as 'image/png', data: i.data! } })),
            ...(m.text ? [{ type: 'text' as const, text: m.text }] : []),
          ],
        });
    } else if (m.role === 'assistant') {
      // Send Claude's own blocks back unchanged (thinking included) when the same model continues.
      if (m.raw && m.raw.providerId === providerId && m.raw.model === model) {
        out.push({ role: 'assistant', content: m.raw.content as Anthropic.ContentBlockParam[] });
        continue;
      }
      const content: Anthropic.ContentBlockParam[] = [];
      if (m.text) content.push({ type: 'text', text: m.text });
      for (const c of m.toolCalls) content.push({ type: 'tool_use', id: c.id, name: c.name, input: c.invalid !== undefined ? {} : ((c.input ?? {}) as Record<string, unknown>) });
      if (content.length) out.push({ role: 'assistant', content });
    } else {
      out.push({ role: 'user', content: m.results.map((r) => ({ type: 'tool_result' as const, tool_use_id: r.id, content: r.content, is_error: r.isError || undefined })) });
    }
  }
  return out;
}

export interface TurnResult {
  text: string;
  toolCalls: ToolCall[];
  raw?: unknown;
  /** tool: run the tools; end: finished; length: cut off; refusal: the model declined. */
  stop: 'tool' | 'end' | 'length' | 'refusal';
  tokens: number;
}

/** One model call: streams its text through onText and returns its tool calls. */
export async function runTurn(p: StoredProvider, model: string, system: string, messages: NeutralMessage[], tools: ToolSpec[], onText: (delta: string) => void, signal: AbortSignal): Promise<TurnResult> {
  if (p.kind === 'anthropic') {
    const stream = anthropic(p).messages.stream(
      {
        model,
        max_tokens: 32000,
        system,
        messages: toAnthropicMessages(messages, p.id, model),
        tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters, ...(isOfficial(p) ? { eager_input_streaming: true } : {}) })),
      },
      { signal },
    );
    stream.on('text', onText);
    const msg = await stream.finalMessage();
    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const toolCalls: ToolCall[] = msg.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input }] : []));
    const stop = msg.stop_reason === 'refusal' ? 'refusal' : msg.stop_reason === 'max_tokens' ? 'length' : toolCalls.length ? 'tool' : 'end';
    return { text, toolCalls, raw: msg.content, stop, tokens: msg.usage.input_tokens + msg.usage.output_tokens };
  }

  const stream = await openai(p).chat.completions.create(
    {
      model,
      messages: toOpenAIMessages(system, messages),
      tools: tools.map((t) => ({ type: 'function' as const, function: { name: t.name, description: t.description, parameters: t.parameters } })),
      stream: true,
      ...(isOfficial(p) ? { stream_options: { include_usage: true } } : {}),
    },
    { signal },
  );
  let text = '';
  let finish: string | null = null;
  let tokens = 0;
  const calls = new Map<number, { id: string; name: string; args: string }>();
  for await (const chunk of stream) {
    if (chunk.usage) tokens = chunk.usage.total_tokens ?? tokens;
    const choice = chunk.choices?.[0];
    if (!choice) continue;
    const delta = choice.delta;
    if (delta?.content) {
      text += delta.content;
      onText(delta.content);
    }
    for (const tc of delta?.tool_calls ?? []) {
      const cur = calls.get(tc.index) ?? { id: '', name: '', args: '' };
      if (tc.id) cur.id = tc.id;
      if (tc.function?.name) cur.name += tc.function.name;
      if (tc.function?.arguments) cur.args += tc.function.arguments;
      calls.set(tc.index, cur);
    }
    if (choice.finish_reason) finish = choice.finish_reason;
  }
  const toolCalls: ToolCall[] = [...calls.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, c]) => {
      const id = c.id || `call_${randomUUID().slice(0, 12)}`;
      try {
        return { id, name: c.name, input: c.args.trim() ? JSON.parse(c.args) : {} };
      } catch {
        return { id, name: c.name, input: null, invalid: c.args };
      }
    });
  const stop = finish === 'length' ? 'length' : finish === 'content_filter' ? 'refusal' : toolCalls.length ? 'tool' : 'end';
  return { text, toolCalls, stop, tokens };
}

/** A short, human message for a provider error. */
export function providerError(e: unknown, p?: StoredProvider): string {
  if (e instanceof Anthropic.AuthenticationError || e instanceof OpenAI.AuthenticationError) return `${p?.name ?? 'The provider'} turned down the API key. Check it in the assistant's provider settings.`;
  if (e instanceof Anthropic.NotFoundError || e instanceof OpenAI.NotFoundError) return `${p?.name ?? 'The provider'} doesn't know that model (or the address is wrong): ${(e as Error).message}`;
  if (e instanceof Anthropic.RateLimitError || e instanceof OpenAI.RateLimitError) return `${p?.name ?? 'The provider'} says you've hit a rate or spending limit. Wait a moment, or check your plan.`;
  if (e instanceof Anthropic.APIConnectionError || e instanceof OpenAI.APIConnectionError) return `Could not reach ${p?.baseURL ?? 'the provider'}. ${p && /localhost|127\.0\.0\.1/.test(p.baseURL) ? 'Is it running?' : 'Check the address and your connection.'}`;
  if (e instanceof Anthropic.APIError || e instanceof OpenAI.APIError) return `${p?.name ?? 'The provider'}: ${(e as Error).message}`;
  return e instanceof Error ? e.message : String(e);
}

export function hasSettingsFile(): boolean {
  return fs.existsSync(SETTINGS);
}
