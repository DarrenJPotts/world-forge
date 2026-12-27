import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { makeKit } from '../publish/kit.mjs';
import { buildSite, MARKER, writeSite } from '../publish/site';
import { compare, pagesAddress, readBranch, readRepo, upload } from '../server/publish';
import { Vault } from '../server/vault';
import { lookupIn, newArms, newBand, renderArms } from '../shared/arms';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-publish-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));
const put = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(tmp, file)), { recursive: true });
  fs.writeFileSync(path.join(tmp, file), text);
};
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

const site = { title: 'Marrowgate', outDir: path.join(tmp, 'site'), publishFolders: [], excludeFolders: [], players: [], indexable: false };
const build = async (kit: string, extra = {}) => buildSite(new Vault(path.join(tmp, 'vault'), { watch: false, publish: site }), { ...site, ...extra }, kit);

test('the list says what players would see differently, and nothing else', async () => {
  const kit = await makeKit(path.join(tmp, 'kit'));
  put('vault/Ilsa Varn.md', '---\npublish: true\n---\nA smuggler.\n\n:::secret\nShe is the Lamplighter.\n:::\n');
  put('vault/Harrow.md', '---\npublish: true\n---\nA town.\n');
  put('vault/Thornwick.md', '---\npublish: true\n---\nA wood.\n');
  put('vault/Orla.md', 'Not for players.\n');
  const before = (await build(kit)).pages;
  assert.deepEqual(before.map((p) => p.title).sort(), ['Harrow', 'Ilsa Varn', 'Thornwick']);

  // A secret changes: no difference for players. A link to a page doesn't change that page.
  put('vault/Ilsa Varn.md', '---\npublish: true\ngm_note: x\n---\nA smuggler.\n\n:::secret\nShe is someone else.\n:::\n');
  assert.deepEqual(compare(before, (await build(kit)).pages, () => true), []);

  put('vault/Ilsa Varn.md', '---\npublish: true\n---\nA smuggler from [[Harrow]].\n');
  put('vault/Orla.md', '---\npublish: true\n---\nNow known.\n');
  put('vault/Thornwick.md', 'A wood.\n');
  const now = await build(kit);
  assert.deepEqual(compare(before, now.pages, () => true).map((c) => [c.title, c.how]), [['Ilsa Varn', 'changed'], ['Orla', 'new'], ['Thornwick', 'hidden']]);
  assert.equal(compare(before, now.pages, (p) => p !== 'Thornwick.md').find((c) => c.title === 'Thornwick')?.how, 'gone');
  // A password locks the pages, and isn't a change by itself.
  const locked = await build(kit, { password: 'open sesame' });
  assert.ok(locked.locked && !String(locked.files.get('ilsa-varn.html')).includes('smuggler'));
  assert.deepEqual(compare(now.pages, locked.pages, () => true), []);

  await writeSite(now, site.outDir, path.join(tmp, 'vault'));
  assert.ok(fs.existsSync(path.join(site.outDir, 'interactive.js')) && fs.existsSync(path.join(site.outDir, MARKER)));
  await assert.rejects(writeSite(now, path.join(tmp, 'vault'), path.join(tmp, 'vault')), /contains the vault/);
  put('mine/keep.txt', 'mine');
  await assert.rejects(writeSite(now, path.join(tmp, 'mine'), path.join(tmp, 'vault')), /not made by Worldforge/);
});

test('uploading replaces the site as one commit, and never another branch', async () => {
  const repo = path.join(tmp, 'host.git');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q', '--bare');
  put(`out/${MARKER}`, 'x');
  put('out/index.html', 'one\r\n');
  put('out/secret.html', 'was shown once');
  const dir = path.join(tmp, 'out');
  const first = await upload(dir, repo, 'gh-pages', null);
  assert.equal(git(repo, 'rev-parse', 'gh-pages'), first);

  fs.rmSync(path.join(dir, 'secret.html'));
  put('out/index.html', 'two');
  // Without knowing the last commit (another computer): the mark says it is ours.
  const second = await upload(dir, repo, 'gh-pages', null);
  assert.equal(git(repo, 'show', 'gh-pages:index.html'), 'two');
  assert.equal(git(repo, 'rev-list', '--count', 'gh-pages'), '1');
  assert.doesNotMatch(git(repo, 'ls-tree', '-r', '--name-only', 'gh-pages'), /secret/);
  assert.equal(git(repo, 'log', '-1', '--format=%an %ae', 'gh-pages'), 'Worldforge worldforge@localhost');
  assert.equal(await upload(dir, repo, 'gh-pages', { commit: second }).then((c) => c.length), 40);

  const work = path.join(tmp, 'work');
  fs.mkdirSync(work);
  git(work, 'init', '-q');
  put('work/code.txt', 'my project');
  git(work, 'add', '.');
  git(work, '-c', 'user.name=x', '-c', 'user.email=x@localhost', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'x');
  git(work, 'push', '-q', repo, 'HEAD:refs/heads/main');
  await assert.rejects(upload(dir, repo, 'main', null), /already has other files/);
  assert.equal(git(repo, 'show', 'main:code.txt'), 'my project');
  await assert.rejects(upload(dir, path.join(tmp, 'nowhere.git'), 'gh-pages', null), /no such repository/i);
  assert.deepEqual(fs.readdirSync(tmp).filter((f) => f.startsWith('.upload')), []);
});

test('addresses', () => {
  assert.equal(readRepo(' https://github.com/ilsa/marrowgate/ '), 'https://github.com/ilsa/marrowgate');
  assert.equal(readRepo('git@github.com:ilsa/marrowgate.git'), 'git@github.com:ilsa/marrowgate.git');
  for (const bad of ['', 'marrowgate', '--upload-pack=x', 'ext::sh -c x', 'file:///c/x', 'https://ilsa:token@github.com/ilsa/x', 'https://github.com/a b']) assert.throws(() => readRepo(bad));
  assert.equal(readBranch(''), 'gh-pages');
  for (const bad of ['-f', 'a..b', 'a b', 'x.lock']) assert.throws(() => readBranch(bad));
  assert.equal(pagesAddress('https://github.com/Ilsa/marrowgate.git'), 'https://ilsa.github.io/marrowgate/');
  assert.equal(pagesAddress('git@github.com:ilsa/ilsa.github.io'), 'https://ilsa.github.io/');
  assert.equal(pagesAddress('https://example.org/ilsa/marrowgate'), '');
});

test('a coat of arms goes to the player site with the page that bears it', async () => {
  const kit = await makeKit(path.join(tmp, 'kit-arms'));
  put('arms/House Thornwick.md', '---\ntype: house\npublish: true\narms: "[[Arms of House Thornwick.svg]]"\n---\nOld.\n');
  put('arms/The Warden.md', '---\narms: "[[Arms of the Warden.svg]]"\n---\nNot for players.\n');
  put('arms/Arms of House Thornwick.svg', renderArms({ ...newArms(), marks: [newBand('chief')] }, lookupIn()));
  put('arms/Arms of the Warden.svg', renderArms(newArms(), lookupIn()));
  const out = path.join(tmp, 'site-arms');
  await writeSite(await buildSite(new Vault(path.join(tmp, 'arms'), { watch: false, publish: site }), { ...site, outDir: out }, kit), out, path.join(tmp, 'arms'));
  const files = fs.readdirSync(out, { recursive: true }).map(String);
  const svgs = files.filter((f) => f.endsWith('.svg')).map((f) => fs.readFileSync(path.join(out, f), 'utf8')).filter((s) => s.includes('worldforge-arms'));
  assert.equal(svgs.length, 1);
  assert.match(svgs[0], /a chief Or/);
  assert.ok(files.filter((f) => f.endsWith('.html')).some((f) => fs.readFileSync(path.join(out, f), 'utf8').includes('class="wa-arms"')));
});
