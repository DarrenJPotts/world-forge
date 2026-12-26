import type { Vault } from './vault';

/**
 * The tools the assistant gets, whatever the provider: they work on notes only, through
 * the Vault class, so nothing can leave the vault. Reading tools run straight away;
 * changing tools (WRITE_TOOLS) go through the permission card first.
 */

export interface ToolSpec {
  name: string;
  description: string;
  parameters: { type: 'object'; properties: Record<string, { type: string; description: string }>; required: string[] };
}

const str = (description: string) => ({ type: 'string', description });

/** Said on every tool that changes notes. */
const ASKS =
  ' Worldforge shows the user the change with Allow and Deny buttons, and this call returns only when they answer, which can take several minutes. Wait for the result: do not end your reply, retry or try another way while it is pending.';

export const TOOLS: ToolSpec[] = [
  {
    name: 'list_notes',
    description: 'List notes in the vault with their type and tags. Filter by folder or by words in the title. Use this to find what exists before writing.',
    parameters: { type: 'object', properties: { folder: str('Only notes under this folder (vault-relative), optional'), query: str('Only notes whose title or path contains these words, optional') }, required: [] },
  },
  {
    name: 'search_vault',
    description: 'Search the text of every note for a word or phrase (case-insensitive). Returns matching lines as "path:line: text".',
    parameters: { type: 'object', properties: { query: str('Text to look for') }, required: ['query'] },
  },
  {
    name: 'read_note',
    description: 'Read a whole note, frontmatter included.',
    parameters: { type: 'object', properties: { path: str('Vault-relative path, e.g. "03 - Characters/Ilsa Varn.md"') }, required: ['path'] },
  },
  {
    name: 'edit_note',
    description: 'Change part of a note: replaces old_text with new_text. old_text must appear exactly once in the note, so include enough surrounding words. Read the note first.' + ASKS,
    parameters: { type: 'object', properties: { path: str('Vault-relative path of the note'), old_text: str('The exact text to replace'), new_text: str('The text to put in its place') }, required: ['path', 'old_text', 'new_text'] },
  },
  {
    name: 'write_note',
    description: 'Create a note, or replace a whole note. Prefer edit_note for changes to an existing note.' + ASKS,
    parameters: { type: 'object', properties: { path: str('Vault-relative path ending in .md'), content: str('The full Markdown text of the note') }, required: ['path', 'content'] },
  },
  {
    name: 'rename_note',
    description: 'Rename or move a note. Links to it in other notes are updated.' + ASKS,
    parameters: { type: 'object', properties: { from: str('Current vault-relative path'), to: str('New vault-relative path ending in .md') }, required: ['from', 'to'] },
  },
];

export const WRITE_TOOLS = new Set(['edit_note', 'write_note', 'rename_note']);

export class ToolError extends Error {}

/** Checks a model's tool input against the tool's parameters (models get this wrong now and then). */
export function validateInput(name: string, input: unknown): Record<string, string> {
  const spec = TOOLS.find((t) => t.name === name);
  if (!spec) throw new ToolError(`There is no tool called ${name}.`);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ToolError('The tool input must be an object.');
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!(key in spec.parameters.properties)) continue;
    if (value == null) continue;
    if (typeof value !== 'string') throw new ToolError(`“${key}” must be a string.`);
    out[key] = value;
  }
  for (const key of spec.parameters.required) if (!(key in out)) throw new ToolError(`“${key}” is missing.`);
  return out;
}

function notePath(p: string): string {
  const rel = p.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/^\.\//, '');
  if (!rel) throw new ToolError('The path is empty.');
  if (rel.split('/').some((part) => part === '..')) throw new ToolError('Paths must stay inside the vault.');
  if (rel.split('/')[0].toLowerCase() === '.obsidian') throw new ToolError('The .obsidian folder is off limits.');
  if (!/\.md$/i.test(rel)) throw new ToolError('Only Markdown notes (.md) can be changed or read with these tools.');
  return rel;
}

const MAX_READ = 60_000;

export interface PreparedEdit {
  /** The note's text before the change (null for a new note), for the diff. */
  before: string | null;
  run: () => Promise<{ text: string; changed: string[] }>;
}

/**
 * Prepares a changing tool: checks it can work (the note exists, old_text is found once)
 * before the user is asked, so the card shows the real change.
 */
export async function prepareWrite(vault: Vault, name: string, input: Record<string, string>): Promise<PreparedEdit> {
  if (name === 'edit_note') {
    const path = notePath(input.path);
    const text = await readOrNull(vault, path);
    if (text == null) throw new ToolError(`No note at ${path}. Use write_note to create it.`);
    const { old_text: oldText, new_text: newText } = input;
    if (!oldText) throw new ToolError('old_text is empty.');
    // Notes written on Windows use CRLF; models write LF.
    const crlf = text.includes('\r\n');
    const body = crlf ? text.replace(/\r\n/g, '\n') : text;
    const find = oldText.replace(/\r\n/g, '\n');
    const count = body.split(find).length - 1;
    if (count === 0) throw new ToolError('old_text was not found in the note. Read the note again and copy the text exactly.');
    if (count > 1) throw new ToolError(`old_text appears ${count} times. Include more of the surrounding text so it appears once.`);
    const next = body.replace(find, () => newText.replace(/\r\n/g, '\n'));
    return {
      before: text,
      run: async () => {
        await vault.write(path, crlf ? next.replace(/\n/g, '\r\n') : next, 'assistant');
        return { text: `Edited ${path}.`, changed: [path] };
      },
    };
  }
  if (name === 'write_note') {
    const path = notePath(input.path);
    const before = await readOrNull(vault, path);
    return {
      before,
      run: async () => {
        await vault.write(path, input.content, 'assistant');
        return { text: before == null ? `Created ${path}.` : `Replaced ${path}.`, changed: [path] };
      },
    };
  }
  if (name === 'rename_note') {
    const from = notePath(input.from);
    const to = notePath(input.to);
    if ((await readOrNull(vault, from)) == null) throw new ToolError(`No note at ${from}.`);
    if ((await readOrNull(vault, to)) != null) throw new ToolError(`There is already a note at ${to}.`);
    return {
      before: null,
      run: async () => {
        const result = await vault.rename(from, to);
        return { text: `Moved ${from} to ${to}. Links updated in ${result.updated.length} note(s).`, changed: [from, to, ...result.updated] };
      },
    };
  }
  throw new ToolError(`${name} does not change notes.`);
}

async function readOrNull(vault: Vault, path: string): Promise<string | null> {
  try {
    return await vault.read(path);
  } catch {
    return null;
  }
}

/** Runs a reading tool. */
export async function runReadTool(vault: Vault, name: string, input: Record<string, string>): Promise<string> {
  if (name === 'read_note') {
    const path = notePath(input.path);
    const text = await readOrNull(vault, path);
    if (text == null) throw new ToolError(`No note at ${path}. Use list_notes or search_vault to find the right path.`);
    return text.length > MAX_READ ? `${text.slice(0, MAX_READ)}\n\n[The note is longer; the rest was left out.]` : text;
  }
  const index = await vault.index();
  if (name === 'list_notes') {
    const folder = input.folder?.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    const words = (input.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const notes = index.notes.filter((n) => {
      const p = n.path.toLowerCase();
      if (folder && !p.startsWith(folder + '/')) return false;
      const hay = `${n.title} ${n.path} ${n.aliases.join(' ')}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    if (!notes.length) return 'No notes match.';
    const lines = notes.slice(0, 300).map((n) => `${n.path}${n.type ? ` (${n.type})` : ''}${n.tags.length ? ` #${n.tags.join(' #')}` : ''}${n.gm ? ' [GM only]' : ''}`);
    return `${notes.length} note(s)${notes.length > 300 ? ', first 300 shown' : ''}:\n${lines.join('\n')}`;
  }
  if (name === 'search_vault') {
    const q = input.query.trim().toLowerCase();
    if (!q) throw new ToolError('The search text is empty.');
    const hits: string[] = [];
    for (const n of index.notes) {
      if (hits.length >= 120) break;
      const text = await readOrNull(vault, n.path);
      if (!text || !text.toLowerCase().includes(q)) continue;
      text.split(/\r?\n/).forEach((line, i) => {
        if (hits.length < 120 && line.toLowerCase().includes(q)) hits.push(`${n.path}:${i + 1}: ${line.trim().slice(0, 240)}`);
      });
    }
    return hits.length ? hits.join('\n') + (hits.length >= 120 ? '\n[More matches were left out; search for something narrower.]' : '') : 'No matches.';
  }
  throw new ToolError(`${name} is not a reading tool.`);
}
