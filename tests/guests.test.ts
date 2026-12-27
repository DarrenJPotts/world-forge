import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from '../server/app';
import { gmMay, isHome } from '../server/guests';
import { addEntry, changeEntry, isJournalOf, newJournal, ownEntries, readEntries, safeLine, safeText, setShared } from '../server/playerText';
import { splitFrontmatter } from '../shared/markdown';
import { addToSection, openSections, type Suggestions } from '../shared/suggestions';
import type { GuestState } from '../shared/types';

let root = '';
let local: http.Server;
let app: ReturnType<typeof createApp>;
let here = '';
let door = '';
const vaultDir = () => path.join(root, 'vault');

before(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'wf-guests-'));
  const files: Record<string, string> = {
    'vault/Marrowgate.md': '---\ntype: settlement\npublish: true\n---\nA town.\n\n## GM Notes\n\nThe mayor is a wolf.\n',
    'vault/Wolf.md': '---\ntype: character\npublish: false\n---\nSecretly the mayor.\n',
    'vault/Letter.md': '---\npublish: false\nreveal_to: [Bram]\n---\nOnly Bram has read this.\n',
    'vault/Tam.md': '---\ntype: character\npublish: true\nplayer: Orla\n---\nA thief.\n',
    'vault/.obsidian/app.json': '{"a":1}',
    'kit/theme.css': '', 'kit/site.css': '', 'kit/site.js': '', 'kit/interactive.js': '', 'kit/fonts/x.txt': '',
  };
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), text);
  }
  const site = { title: 'Test', outDir: path.join(root, 'out'), publishFolders: [], excludeFolders: [], players: ['Orla', 'Bram'], indexable: false };
  app = createApp({ vault: vaultDir(), port: 0, site }, { history: false, watch: false, siteKit: async () => path.join(root, 'kit'), guests: { file: path.join(root, 'guests.json'), host: '127.0.0.1' } });
  local = app.listen(0, '127.0.0.1');
  await new Promise((r) => local.once('listening', r));
  here = `http://127.0.0.1:${(local.address() as AddressInfo).port}`;
});
after(async () => {
  await app.guests!.close();
  local.closeAllConnections();
  await new Promise((r) => local.close(r));
  await rm(root, { recursive: true, force: true });
});

const own = async (method: string, url: string, body?: object) => {
  const r = await fetch(here + url, { method, headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, json: r.headers.get('content-type')?.includes('json') ? await r.json() : null };
};
const at = async (cookie: string, method: string, url: string, body?: unknown, origin: string | null = door) => {
  const r = await fetch(door + url, { method, redirect: 'manual', headers: { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}), 'X-Worldforge': '1', 'Content-Type': 'application/json' }, ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
  return { status: r.status, text: await r.text(), headers: r.headers };
};
const comeIn = async (code: string) => (await at('', 'POST', '/login', { code })).headers.get('set-cookie')?.split(';')[0] ?? '';

test('what players write is only ever words', () => {
  for (const [bad, never] of [
    ['<img src=x onerror=alert(1)>', /</], ['```dataviewjs\napp.x()\n```', /`/], ['`= dv.x`', /`/], ['~~~js\nx\n~~~', /~~~/], ['<% tp.x %>', /<%/],
    ['![[Wolf]] and ![x](https://e.test/a.png)', /!\[/], ['[go](javascript:alert(1))', /\]\(/], ['[go](obsidian://run)', /\]\(|:\/\//], ['[a]: obsidian://x', /\]:|:\/\//],
    ['obsidian://advanced-uri', /:\/\//], [':::secret for=Bram', /:::/], ['%%hidden%%', /%%/], ['Hi\n---\ngm: true\n---', /^---/m], ['Title\n===', /===/], ['# Big\n## GM Notes', /^\s*#/m], ['\u202Eabc\u0000', /[\u202e\0]/], ['{{date}}', /\{\{/],
  ] as [string, RegExp][]) assert.doesNotMatch(safeText(bad), never, bad);
  assert.equal(safeText('**Bold** and *soft*, see [[Marrowgate]] and [here](https://e.test).\n- one\n- two'), '**Bold** and *soft*, see [[Marrowgate]] and [here](https://e.test).\n- one\n- two');
  assert.equal(safeLine('## [[Day]]\none '), 'Day one');
  assert.equal(safeText({ a: 1 }), '');
});

test('journal entries are added, changed and taken out one at a time', () => {
  let raw = newJournal('Orla "O"', 'Tam');
  assert.deepEqual(splitFrontmatter(raw).data, { type: 'journal', title: 'Orla "O"’s journal', written_by: 'Orla "O"', character: '[[Tam]]', publish: false, reveal_to: ['Orla "O"'] });
  raw = addEntry(addEntry(raw, { title: 'Day one', when: '1 May 2026', text: 'We met.\n\n**Oh.**' }), { title: 'Day two', when: '2 May 2026', text: 'Rain.' });
  const [one, two] = readEntries(raw);
  assert.deepEqual([one.title, one.when, one.text, two.title], ['Day one', '1 May 2026', 'We met.\n\n**Oh.**', 'Day two']);
  const next = changeEntry(raw, one.id, { title: 'The first', text: 'Changed.' })!;
  assert.deepEqual(readEntries(next).map((e) => [e.title, e.when, e.text]), [['The first', '1 May 2026', 'Changed.'], ['Day two', '2 May 2026', 'Rain.']]);
  assert.equal(changeEntry(next, one.id, null), null);
  assert.deepEqual(readEntries(changeEntry(next, two.id, null)!).map((e) => e.title), ['The first']);
  assert.equal(splitFrontmatter(setShared(next, true)).data.publish, true);
  // What the GM added for themself is not sent to the player, and a note that isn't theirs is no journal.
  const mixed = next + '\n## GM Notes\n\nShe lies.\n\n## Day three\n\nFog. %%It was the wolf.%%\n';
  assert.deepEqual(ownEntries(mixed).map((e) => e.title), ['The first', 'Day two']);
  assert.deepEqual([isJournalOf(raw, 'Orla "O"'), isJournalOf(raw, 'Bram'), isJournalOf('---\ntype: character\n---\nx', 'Bram')], [true, false, false]);
});

test('a suggestion goes in the section chosen, or before what only the GM reads', () => {
  const raw = '---\ntype: settlement\n---\nA town.\n\n## Trade\n\nWool.\n\n```\n## not one\n```\n\n## GM Notes\n\nWolves.\n';
  assert.deepEqual(openSections(raw), ['Trade']);
  assert.match(addToSection(raw, null, 'New.'), /```\n\nNew\.\n\n## GM Notes/);
  assert.match(addToSection(raw, 'Trade', 'And salt.'), /```\n\nAnd salt\.\n\n## GM Notes/);
  assert.match(addToSection('A.\r\n', null, 'B.\nC.'), /^A\.\r\n\r\nB\.\r\nC\.\r\n$/);
});

test('from afar the GM can read and write notes, and nothing more', () => {
  for (const [m, u] of [['GET', '/'], ['GET', '/assets/a.js'], ['GET', '/api/index'], ['PUT', '/api/note'], ['POST', '/api/upload'], ['POST', '/api/suggestions/ab-1']]) assert.ok(gmMay(m, u, { path: 'A/B.md' }), `${m} ${u}`);
  for (const [m, u] of [['POST', '/api/delete'], ['POST', '/api/rename'], ['POST', '/api/replace'], ['GET', '/api/guests'], ['PUT', '/api/guests'], ['POST', '/api/guests/code'], ['GET', '/api/assistant/providers'], ['POST', '/api/assistant/chat'], ['POST', '/api/assistant/mcp/x'], ['GET', '/api/publish'], ['POST', '/api/publish'], ['POST', '/api/desktop/restart'], ['GET', '/api'], ['GET', '/api//guests'], ['DELETE', '/api/note'], ['OPTIONS', '/'], ['GET', '/api/backups'], ['GET', '/API/guests'], ['GET', '/Api'], ['GET', '//api/guests'], ['POST', '/API/delete']]) assert.ok(!gmMay(m, u, {}), `${m} ${u}`);
  for (const p of ['.obsidian/x.md', 'a/../b.md', 'A\\.git\\x', 'GIT~1/config', 'a.md:x.md', 'x. /a.md', ['a', 'b']]) assert.ok(!gmMay('GET', '/api/note', { path: p }), String(p));
  assert.deepEqual(['127.0.0.1', '::ffff:192.168.1.4', '10.0.0.2', '172.20.1.1', '172.32.0.1', '8.8.8.8', '100.64.0.1', '::1', 'fe80::1', '2001:db8::1', undefined, '10.1'].map(isHome), [true, true, true, true, false, false, false, true, true, false, false, false]);
});

test('the door is shut until the GM opens it, and then only opens for a code', async () => {
  let s = (await own('GET', '/api/guests')).json as GuestState;
  assert.deepEqual([s.on, s.open, s.gm, s.players, s.known], [false, false, null, [], ['Orla', 'Bram']]);
  await app.guests!.start();
  assert.equal(app.guests!.port(), null);
  const free = http.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => free.once('listening', r));
  const port = (free.address() as AddressInfo).port;
  await new Promise((r) => free.close(r));
  assert.equal((await own('PUT', '/api/guests', { port: 80 })).status, 400);
  s = (await own('PUT', '/api/guests', { on: true, port })).json as GuestState;
  assert.deepEqual([s.open, s.problem], [true, null]);
  door = `http://127.0.0.1:${port}`;

  for (const u of ['/', '/marrowgate.html', '/me']) assert.equal((await at('', 'GET', u)).headers.get('location'), '/login', u);
  for (const u of ['/api/index', '/api/note?path=Wolf.md', '/me/state']) assert.equal((await at('', 'GET', u)).status, 401, u);
  assert.equal((await at('wf_guest=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'GET', '/api/index')).status, 401);
  // No code has been made yet: an empty one is no way in.
  for (const code of ['', '-', null]) assert.equal((await at('', 'POST', '/login', { code })).status, 403);
});

test('a player sees their own edition, writes a journal and suggests changes', async () => {
  await own('POST', '/api/guests/code', { player: 'Orla' });
  const s = (await own('POST', '/api/guests/code', { player: 'Bram' })).json as GuestState;
  const [orla, bram] = await Promise.all(s.players.map((p) => comeIn(p.code.toUpperCase())));
  assert.ok(orla && bram);
  const home = await at(orla, 'GET', '/');
  assert.match(home.text, /Orla’s edition[^]*\/guest\.js/);
  assert.match((await at(orla, 'GET', '/marrowgate.html')).text, /A town/);
  assert.doesNotMatch((await at(orla, 'GET', '/marrowgate.html')).text, /wolf/i);
  assert.equal((await at(orla, 'GET', '/letter.html')).status, 404);
  assert.match((await at(bram, 'GET', '/letter.html')).text, /Only Bram/);
  for (const u of ['/wolf.html', '/.worldforge-site', '/..%2f..%2fguests.json', '/%2e%2e/guests.json', '/api/index', '/api/note?path=Wolf.md', '/api/guests', '/api/events']) {
    const r = await at(orla, 'GET', u);
    assert.equal(r.status, 404, u);
    assert.doesNotMatch(r.text, /Secretly|"code"/, u);
  }
  for (const [m, u] of [['PUT', '/api/note?path=Wolf.md'], ['POST', '/api/guests/code'], ['PUT', '/api/table/fight']]) assert.equal((await at(orla, m, u, {})).status, 404, u);

  // Sent from another page, or from none, it is refused.
  for (const o of ['http://evil.test', null, here]) assert.equal((await at(orla, 'POST', '/me/journal', { text: 'x' }, o)).status, 403);
  assert.equal((await at(orla, 'POST', '/me/journal', { title: 'Day <b>one</b>', text: 'We met [[Wolf]].\n<script>x</script>' })).status, 200);
  const file = path.join(vaultDir(), 'Player journals', 'Orla.md');
  const raw = await readFile(file, 'utf8');
  assert.match(raw, /character: "\[\[Tam\]\]"\npublish: false\nreveal_to: \["Orla"\]/);
  assert.doesNotMatch(raw, /</);
  assert.equal((await at(orla, 'GET', '/orla.html')).status, 200);
  assert.equal((await at(bram, 'GET', '/orla.html')).status, 404);
  await at(orla, 'POST', '/me/share', { on: true });
  assert.equal((await at(bram, 'GET', '/orla.html')).status, 200);
  const mine = JSON.parse((await at(orla, 'GET', '/me/state')).text) as { entries: { id: string; text: string }[]; shared: boolean };
  assert.deepEqual([mine.entries.length, mine.shared], [1, true]);
  // Nobody changes someone else's: Bram has no such entry.
  assert.equal((await at(bram, 'POST', '/me/journal', { id: mine.entries[0].id, text: 'Hacked' })).status, 409);
  assert.equal((await at(orla, 'POST', '/me/journal', { id: mine.entries[0].id, title: 'One', text: 'Better.' })).status, 200);
  assert.match(await readFile(file, 'utf8'), /## One\n\*[^*]+\*\n\nBetter\.\n$/);

  await at(orla, 'POST', '/me/suggest', { page: 'marrowgate.html', text: 'It has a <b>well</b>.' });
  await at(orla, 'POST', '/me/suggest', { page: 'letter.html', text: 'What is this?' });
  const { list } = (await own('GET', '/api/table/suggestions')).json as Suggestions;
  assert.deepEqual(list.map((x) => [x.by, x.path, x.title, x.state]), [['Orla', 'Marrowgate.md', 'Marrowgate', 'new'], ['Orla', null, '', 'new']]);
  assert.doesNotMatch(list[0].text, /</);
  assert.equal((await own('PUT', '/api/table/suggestions', { value: { list: [] } })).status, 405);
  await own('POST', `/api/suggestions/${list[0].id}`, { state: 'taken' });
  assert.match((await at(orla, 'GET', '/me/state')).text, /"state":"taken"/);
  assert.doesNotMatch((await at(bram, 'GET', '/me/state')).text, /well/);

  // A new code puts out every device that used the old one.
  await own('POST', '/api/guests/code', { player: 'Orla' });
  assert.equal((await at(orla, 'GET', '/')).headers.get('location'), '/login');
  assert.equal((await at(bram, 'GET', '/')).status, 200);
});

test('the GM edits from a phone, and wrong codes run out', async () => {
  const s = (await own('POST', '/api/guests/code', { gm: true })).json as GuestState;
  assert.match(s.gm!, /^[a-z2-9]{5}(-[a-z2-9]{5}){2}$/);
  const gm = await comeIn(s.gm!);
  assert.equal((JSON.parse((await at(gm, 'GET', '/api/info')).text) as { remote?: boolean }).remote, true);
  assert.equal(((await own('GET', '/api/info')).json as { remote?: boolean }).remote, undefined);
  assert.match((await at(gm, 'GET', '/api/note?path=Wolf.md')).text, /Secretly/);
  assert.equal((await at(gm, 'PUT', '/api/note?path=Wolf.md', 'Changed on a phone.')).status, 204);
  assert.equal(await readFile(path.join(vaultDir(), 'Wolf.md'), 'utf8'), 'Changed on a phone.');
  assert.equal((await at(gm, 'PUT', '/api/note?path=Wolf.md', 'x', 'http://evil.test')).status, 403);
  for (const [m, u] of [['POST', '/api/delete'], ['GET', '/api/guests'], ['GET', '/api/assistant/providers'], ['GET', '/api/file?path=.obsidian/app.json'], ['GET', '/me']] as const) {
    const r = await at(gm, m, u, m === 'POST' ? { path: 'Wolf.md' } : undefined);
    assert.ok(r.status === 403 || r.status === 404, `${u} ${r.status}`);
  }
  assert.ok((await readdir(vaultDir())).includes('Wolf.md'));
  // The codes and the ways in are kept, but not the tokens themselves.
  assert.ok(!(await readFile(path.join(root, 'guests.json'), 'utf8')).includes(gm.split('=')[1]));

  const answers: number[] = [];
  for (let i = 0; i < 10; i++) answers.push((await at('', 'POST', '/login', { code: `wrong-${i}` })).status);
  assert.equal(answers.at(-1), 429);
  assert.equal((await at('', 'POST', '/login', { code: s.gm })).status, 429);
  assert.equal((await at(gm, 'GET', '/api/index')).status, 200);
  await own('PUT', '/api/guests', { on: false });
  await assert.rejects(at(gm, 'GET', '/api/index'));
});
