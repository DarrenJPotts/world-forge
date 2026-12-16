// Renders desktop/resources/icon.png (the app icon) from Worldforge's compass emblem.
// Run with: npx esbuild desktop/make-icon.ts --bundle --platform=node --format=cjs --external:electron --outfile=desktop/build/make-icon.cjs && electron desktop/build/make-icon.cjs
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { EMBLEM } from '../shared/icons';

const SIZE = 512;
const svg = EMBLEM.replace('<svg class="wa-emblem"', `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE * 0.74}" height="${SIZE * 0.74}" style="color:#d9b25e"`);
const html = `<!doctype html><html><body style="margin:0;width:${SIZE}px;height:${SIZE}px;background:transparent;display:grid;place-items:center">
<div style="width:${SIZE * 0.94}px;height:${SIZE * 0.94}px;border-radius:22%;background:radial-gradient(circle at 50% 38%,#4a2240,#1c1020 72%);box-shadow:inset 0 0 0 ${SIZE * 0.018}px #c39a45;display:grid;place-items:center">${svg}</div></body></html>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: SIZE, height: SIZE, show: false, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await new Promise((r) => setTimeout(r, 300));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: SIZE, height: SIZE });
  const out = path.resolve('desktop/resources/icon.png');
  fs.writeFileSync(out, image.resize({ width: SIZE, height: SIZE }).toPNG());
  console.log('wrote', out);
  app.quit();
});
