import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { PATTERNS, patterned, patternOf, paintName, withPattern, BANDS, blazon, chargeAt, creditsOf, CUTS, hardToSee, isArms, LINES, lookupIn, makeArms, newArms, newBand, newCharge, PLACES, readArms, renderArms, SHAPES, startPaints, surprise, WAYS, type Arms } from '../shared/arms';
import { DRAWN, loadBorrowed } from '../shared/armsDrawn';
import { renderArticle } from '../shared/render';
import { createApp } from '../server/app';
import { Vault } from '../server/vault';

const borrowed = await loadBorrowed();
const fromHeraldicon = borrowed.filter((d) => d.credit);
const lookup = lookupIn(borrowed);
/** Harrow's arms: blue and silver, a tower and a tree. */
const harrow = (): Arms => ({
  ...newArms(),
  field: { cut: 'pale', paints: ['azure', 'argent'], line: 'straight', count: 6 },
  marks: [newCharge('fine-tower', ['argent', 'sable'], 'left'), newCharge('fine-tree', ['gules', 'wood'], 'right')],
});

test('a design comes back out of its picture as it went in', () => {
  const arms: Arms = { ...harrow(), motto: 'Stone & "vine" <hold>', above: { charge: 'fine-crown', paints: ['or', 'gules'] } };
  const svg = renderArms(arms, lookup);
  assert.ok(isArms(svg));
  assert.deepEqual(readArms(svg), arms);
  assert.equal(readArms('<svg xmlns="http://www.w3.org/2000/svg"/>'), null);
});

test('everything that can be chosen draws, with no broken numbers', () => {
  const draw = (a: Arms) => assert.doesNotMatch(renderArms(a, lookup, { design: false }), /NaN|undefined|Infinity/);
  for (const c of CUTS) for (const l of c.lines ? LINES : [LINES[0]]) for (const count of c.count ?? [6]) draw({ ...newArms(), field: { cut: c.id, paints: ['or', 'vair', 'ermine', 'potent'], line: l.id, count } });
  for (const b of BANDS) for (const l of LINES) for (const count of [1, 3]) draw({ ...newArms(), marks: [{ ...newBand(b.id), line: l.id, count, on: { charge: 'star', paints: ['gules'], count: b.holds ?? 1 } }, { ...newCharge('star'), count: 5 }] });
  for (const s of SHAPES) for (const f of ['battered', 'cloth']) draw({ ...harrow(), shape: s.id, finish: f, palette: 'ink' });
  for (const p of PLACES) for (const w of WAYS) for (const count of [1, 2, 7, 12]) draw({ ...harrow(), marks: [{ ...newCharge('star', ['counter'], p.id), way: w.id, count }] });
  for (const d of [...DRAWN, ...borrowed]) draw({ ...newArms(), marks: [newCharge(d.id)] });
});

test('every drawing has a name of its own, and borrowed ones say who drew them', () => {
  const ids = [...DRAWN, ...borrowed].map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(borrowed.every((d) => (d.by || d.credit) && d.name && d.many));
  assert.equal(creditsOf(harrow(), lookup), '');
  const lion = { ...newArms(), marks: [newCharge(borrowed.find((d) => d.by)!.id)] };
  assert.match(creditsOf(lion, lookup), /game-icons\.net, CC BY 3\.0/);
  assert.match(renderArms(lion, lookup), /<desc>[^<]*game-icons\.net/);
});

test('drawings from Heraldicon may all be used here, and say where they are from', () => {
  assert.ok(fromHeraldicon.length > 100);
  for (const d of fromHeraldicon) {
    const c = d.credit!;
    // Nothing non-commercial, and nothing that can't be changed, in the drawing or what it was made from.
    for (const l of [c.licence, c.afterLicence ?? 'public domain']) assert.match(l, /^(CC BY(-SA)? [1-4]\.0|public domain)$/, d.name);
    // Made from something to be shared alike: so must this be.
    if (/-SA/.test(c.afterLicence ?? '')) assert.match(c.licence, /-SA/, d.name);
    assert.ok(c.by && /^https:\/\/heraldicon\.org\/charges\/\w+$/.test(c.url), d.name);
    assert.equal(d.parts.length, 1 + (d.colours?.length ?? 0), d.name);
    // Only numbers and path commands, and only colours it has.
    for (const l of d.layers) {
      assert.match(l.d, /^M[-\d.\sMlcz]+$/, d.name);
      if (/^[abcd]$/.test(l.fill)) assert.ok('abcd'.indexOf(l.fill) < d.parts.length, d.name);
    }
  }
  const by = (licence: string) => fromHeraldicon.find((d) => d.credit!.licence === licence)!;
  const said = (licence: string) => creditsOf({ ...newArms(), marks: [newCharge(by(licence).id)] }, lookup);
  assert.match(said('CC BY-SA 4.0'), /heraldicon\.org\/charges\/.*share it under CC BY-SA 4\.0 too/);
  assert.match(said('CC BY 4.0'), /creativecommons\.org\/licenses\/by\/4\.0/);
  assert.doesNotMatch(said('public domain'), /share it under/);
});

test('its parts start in their own colours, or the same as the first', () => {
  const griffin = fromHeraldicon.find((d) => d.name === 'griffin rampant')!;
  assert.deepEqual(startPaints(griffin, 'gules'), ['gules', 'or', 'gules']);
  // Gold claws would be lost on a gold griffin.
  assert.deepEqual(startPaints(griffin, 'or'), ['or', 'gules', 'or']);
  assert.match(blazon({ ...newArms(), marks: [newCharge(griffin.id, startPaints(griffin, 'or'))] }, lookup), /a griffin rampant Or, beak, claws and tongue Gules\.$/);
  const draw = (paint: string) => renderArms({ ...newArms(), marks: [newCharge(griffin.id, startPaints(griffin, paint))] }, lookup, { design: false });
  assert.notEqual(draw('gules'), draw('vert'));
  assert.match(draw('ermine'), /fill="url\(#/);
});

test('it is described the way a herald would', () => {
  assert.equal(blazon(harrow(), lookup), 'Per pale Azure and Argent, to dexter a tower Argent, gate and window Sable, to sinister an uprooted tree Gules, trunk and roots brown.');
  const a: Arms = { ...newArms(), field: { ...newArms().field, paints: ['gules'] }, marks: [{ ...newBand('chevron', 'or'), line: 'engrailed' }, { ...newCharge('star', ['argent']), count: 3 }] };
  assert.match(blazon(a, lookup), /^Gules, a chevron engrailed Or between three \w+ Argent\.$/);
});

test('any two colours go in any pattern, small or large, and are kept', () => {
  const on = (paint: string): Arms => ({ ...harrow(), palette: 'worn', field: { ...newArms().field, paints: [paint] } });
  for (const p of PATTERNS) for (const size of ['s', 'm', 'l'] as const) for (const [base, mark] of [['gules', 'or'], ['#123456', 'vert']]) {
    const paint = patterned({ pattern: p.id, base, mark, size });
    assert.deepEqual(patternOf(paint), { pattern: p.id, base, mark, size });
    for (const palette of ['worn', 'ink']) {
      const svg = renderArms({ ...on(paint), palette }, lookup);
      assert.doesNotMatch(svg, /NaN|undefined/);
      assert.equal(readArms(svg)!.field.paints[0], paint);
      // What it is filled with is there, by a name that is safe in an address.
      const id = /fill="url\(#([^)]+)\)"/.exec(svg)![1];
      assert.match(id, /^[\w-]+$/);
      assert.ok(svg.includes(`<pattern id="${id}"`), id);
    }
  }
  for (const bad of ['vair/argent', 'vair/argent/ermine', 'vair/argent/"><script>', 'nope/or/gules', 'vair/or/gules/x', 'vair/or/gules/s/s', 'constructor']) assert.equal(patternOf(bad), null, bad);
  assert.deepEqual(makeArms(on('vair/or/url(#x)'))!.field.paints, ['argent']);
});

test('a pattern keeps the colour it is put on, and is named as a herald would', () => {
  assert.equal(withPattern('argent', 'ermine'), 'ermine');
  assert.equal(withPattern('argent', 'vair'), 'vair');
  assert.equal(patternOf(withPattern('vert', 'chequy'))!.base, 'vert');
  // Another pattern on one that has one: the same two colours.
  assert.equal(withPattern('chequy/vert/or/l', 'fretty'), 'fretty/vert/or/l');
  for (const p of PATTERNS) for (const c of ['or', 'argent', 'gules', 'azure', 'sable', '#ffffff', '#000000']) { const w = patternOf(withPattern(c, p.id))!; assert.ok(w.base === c && w.mark !== c, `${p.id} ${c}`); }
  assert.equal(paintName('fretty/azure/or'), 'Azure fretty Or');
  assert.equal(paintName('chequy/gules/argent', true), 'Checks, red and silver');
  const split: Arms = { ...newArms(), field: { cut: 'pale', paints: ['vair/argent/gules', 'azure'], line: 'straight', count: 6 } };
  assert.equal(blazon(split, lookup), 'Per pale Vairy Argent and Gules, and Azure.');
});

test('it says when a charge will be hard to make out', () => {
  const plain = (field: string, charge: string): Arms => ({ ...newArms(), field: { ...newArms().field, paints: [field] }, marks: [newCharge('star', [charge])] });
  assert.equal(hardToSee(plain('azure', 'or'), lookup), null);
  assert.match(hardToSee(plain('azure', 'vert'), lookup)!, /Green on blue/);
  assert.match(hardToSee(plain('gules', 'gules'), lookup)!, /same colour/);
  assert.equal(hardToSee(harrow(), lookup), null);
});

test('a charge is found under the pointer, the top one first', () => {
  const a = harrow();
  assert.equal(chargeAt(a, 165, 290)?.charge, 'fine-tower');
  assert.equal(chargeAt(a, 435, 290)?.charge, 'fine-tree');
  assert.equal(chargeAt(a, 300, 700), null);
  a.marks.push(newCharge('star', ['or'], 'left'));
  assert.equal(chargeAt(a, 165, 290)?.charge, 'star');
});

test('anything unexpected in a design is put right', () => {
  const a = makeArms({
    v: 1, shape: 'x', palette: 7, field: { cut: 'nope', paints: ['url(#x)"/><script>', 'or'] }, motto: 5,
    marks: [null, { kind: 'band', band: 'zzz' }, { kind: 'charge', charge: 'star', size: 900, x: 'NaN', art: 'https://example.com/x.png', paints: [] }, { kind: 'charge', charge: '<b>', id: 'a' }, { kind: 'charge', charge: 'star', id: 'a' }],
  })!;
  assert.equal(a.shape, 'heater');
  assert.deepEqual(a.field.paints, ['argent', 'or']);
  assert.equal(a.marks.length, 3);
  assert.deepEqual([(a.marks[0] as { size: number }).size, (a.marks[0] as { x: number }).x, (a.marks[0] as { art?: string }).art], [3, 0, undefined]);
  assert.equal(new Set(a.marks.map((m) => m.id)).size, 3);
  assert.doesNotMatch(renderArms(a, lookup), /<script|example\.com|<b>/);
  assert.equal(makeArms({ v: 2 }), null);
  assert.equal(makeArms('x'), null);
});

test('one made up keeps gold and silver next to a colour', () => {
  let seed = 3;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 200; i++) {
    const a = surprise(newArms(), DRAWN, random);
    assert.equal(hardToSee(a, lookup), null, blazon(a, lookup));
  }
});

test('on a note: a picture of the arms is shown, and arms in words stay a row', () => {
  const env = { resolveNote: () => null, resolveFile: (t: string) => `/f/${t}` };
  const pic = renderArticle('---\narms: "[[Arms of Harrow.svg]]"\n---\n', env, { player: true });
  assert.equal(pic.armsUrl, '/f/Arms of Harrow.svg');
  assert.doesNotMatch(pic.rows, /Arms/);
  const words = renderArticle('---\narms: A white tower on blue\n---\n', env, { player: true });
  assert.equal(words.armsUrl, null);
  assert.match(words.rows, /A white tower on blue/);
});

// ---------------------------------------------------------------------------

let dir: string, server: Server, url: string, vault: Vault;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-arms-'));
  fs.writeFileSync(path.join(dir, 'House Harrow.md'), '---\ntype: house\narms: "[[Arms of House Harrow.svg]]"\n---\nOld.\n');
  fs.writeFileSync(path.join(dir, 'other.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  vault = new Vault(dir, { watch: false });
  const app = createApp({ vault: dir, port: 0, site: {} } as never, { history: false, watch: false });
  await new Promise<void>((ok) => (server = app.listen(0, '127.0.0.1', () => ok())));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/arms`;
});
after(() => {
  server.close();
  vault.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
const send = (method: string, to: string, body: unknown) => fetch(`${url}${to}`, { method, headers: { 'Content-Type': 'application/json', 'X-Worldforge': '1' }, body: JSON.stringify(body) });

test('arms are saved in the vault, found again, and only ever saved over themselves', async () => {
  const made = await send('POST', '?name=Arms%20of%20House%20Harrow&note=House%20Harrow.md', harrow());
  assert.equal(made.status, 201);
  const { path: at } = (await made.json()) as { path: string };
  assert.equal(at, 'Arms of House Harrow.svg');
  // A second of the same name goes beside it.
  assert.equal(((await (await send('POST', '?name=Arms%20of%20House%20Harrow', harrow())).json()) as { path: string }).path, 'Arms of House Harrow 1.svg');

  const list = (await (await fetch(url)).json()) as { path: string; mtime: number }[];
  assert.deepEqual(list.map((l) => l.path).sort(), ['Arms of House Harrow 1.svg', 'Arms of House Harrow.svg']);
  const base = list.find((l) => l.path === at)!.mtime;

  const next = { ...harrow(), motto: 'Hold fast' };
  assert.equal((await send('PUT', `?path=${encodeURIComponent(at)}&base=${base}`, next)).status, 200);
  assert.deepEqual(readArms(fs.readFileSync(path.join(dir, at), 'utf8')), next);

  // Changed since, someone else's picture, not there, outside the vault, not a design.
  assert.equal((await send('PUT', `?path=${encodeURIComponent(at)}&base=${base - 5000}`, next)).status, 409);
  assert.equal((await send('PUT', '?path=other.svg&base=0', next)).status, 400);
  assert.equal((await send('PUT', '?path=gone.svg&base=0', next)).status, 404);
  assert.ok((await send('PUT', '?path=../x.svg&base=0', next)).status >= 400);
  assert.equal((await send('PUT', `?path=${encodeURIComponent(at)}&base=${base}`, { hello: 1 })).status, 400);
  assert.equal(fs.readFileSync(path.join(dir, 'other.svg'), 'utf8'), '<svg xmlns="http://www.w3.org/2000/svg"/>');

  const note = (await vault.index()).notes.find((n) => n.title === 'House Harrow')!;
  assert.equal(note.arms, 'Arms of House Harrow.svg');
  assert.equal(note.image, 'Arms of House Harrow.svg');

  // A new name is followed in the note that bears them.
  await vault.rename(at, 'Shields/Harrow.svg');
  assert.match(fs.readFileSync(path.join(dir, 'House Harrow.md'), 'utf8'), /^arms: "\[\[(Shields\/)?Harrow\.svg\]\]"$/m);
  assert.equal((await vault.index()).notes.find((n) => n.title === 'House Harrow')!.arms, 'Harrow.svg');
});
