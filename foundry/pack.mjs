// Packs the add-on for Foundry into foundry/worldforge-codex.zip, which its module.json points at.
// `npm run foundry:pack` after changing anything in foundry/worldforge-codex.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { crc32 } from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(here, 'worldforge-codex');
export const ZIP = path.join(here, 'worldforge-codex.zip');

/** The same files always make the same bytes: nothing in it depends on when it was packed. */
export function pack() {
  const files = fs.readdirSync(SRC, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
    .map((f) => path.join(f.parentPath, f.name)).sort()
    // Git may give Windows line ends to a checkout.
    .map((abs) => ({ name: Buffer.from(path.relative(SRC, abs).split(path.sep).join('/')), data: Buffer.from(fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n')) }));
  const parts = [];
  const list = [];
  let at = 0;
  for (const { name, data } of files) {
    const info = Buffer.alloc(26);
    info.writeUInt16LE(20, 0);
    info.writeUInt16LE(0x0800, 2);
    info.writeUInt16LE(0x21, 8);
    info.writeUInt32LE(crc32(data), 10);
    info.writeUInt32LE(data.length, 14);
    info.writeUInt32LE(data.length, 18);
    info.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    list.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), info, tail, name);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), info, name, data);
    at += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  fs.writeFileSync(ZIP, pack());
  console.log(`Packed ${ZIP}`);
}
