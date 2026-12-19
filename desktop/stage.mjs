// `npm run desktop:update`: stage the build just made by `npm run desktop:bundle` as a quick
// update for the installed desktop app (see desktop/updates.ts). It copies the bundled server
// and the built editor to ~/.worldforge/app/<build>/, then points current.json at it. The app
// offers a restart when it sees it. Only the newest two builds are kept.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = process.env.WORLDFORGE_HOME ? path.resolve(process.env.WORLDFORGE_HOME) : path.join(os.homedir(), '.worldforge');
const dir = path.join(home, 'app');
const info = JSON.parse(fs.readFileSync('desktop/build/build.json', 'utf8'));
const folder = String(info.build);
const target = path.join(dir, folder);

fs.mkdirSync(target, { recursive: true });
for (const f of ['main.cjs', 'main.cjs.map']) if (fs.existsSync(path.join('desktop/build', f))) fs.copyFileSync(path.join('desktop/build', f), path.join(target, f));
fs.cpSync('dist', path.join(target, 'dist'), { recursive: true });

// Switch over in one step, so the app never sees half a build.
const tmp = path.join(dir, 'current.json.tmp');
fs.writeFileSync(tmp, JSON.stringify({ build: info.build, electron: info.electron, folder }, null, 2) + '\n');
fs.renameSync(tmp, path.join(dir, 'current.json'));

// Keep this build and the one before it (a running app may still be serving from it).
const builds = fs.readdirSync(dir).filter((d) => /^\d+$/.test(d)).sort((a, b) => Number(b) - Number(a));
for (const old of builds.slice(2)) fs.rmSync(path.join(dir, old), { recursive: true, force: true });

console.log(`Staged Worldforge build ${new Date(info.build).toLocaleString()} in ${target}.`);
console.log('The desktop app will offer to restart onto it. A new Electron version still needs `npm run desktop:dist` and a full install.');
