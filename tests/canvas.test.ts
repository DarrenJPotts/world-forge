import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addNode, canvasText, facingSides, freeSpot, movedWith, moveNodes, parseCanvas, removeIds, type CanvasNode } from '../shared/canvas';
import { Vault } from '../server/vault';

const box = (id: string, x: number, y: number, o: Partial<CanvasNode> = {}): CanvasNode => ({ id, type: 'text', x, y, width: 100, height: 60, text: id, ...o });
const TEXT = `{
	"nodes":[
		{"id":"g","type":"group","x":-20,"y":-20,"width":300,"height":200,"label":"Port","background":"sea.png"},
		{"id":"a","type":"file","x":0,"y":0,"width":100,"height":60,"file":"People/Ann.md"},
		{"id":"b","type":"text","x":400,"y":0,"width":100,"height":60,"text":"Owes [[Ann]] money"}
	],
	"edges":[
		{"id":"e","fromNode":"a","fromSide":"right","toNode":"b","toSide":"left","label":"debt"}
	],
	"metadata":{"version":"1.0"}
}`;

test('a board is written back as it was, unknown parts and all', () => {
  assert.equal(canvasText(parseCanvas(TEXT)), TEXT);
  assert.deepEqual(parseCanvas(''), { nodes: [], edges: [] });
  assert.throws(() => parseCanvas('[1]'));
  assert.equal(parseCanvas('{"nodes":[{"id":"x"},null]}').nodes.length, 0);
});

test('a frame takes what is in it along, and lines go with their cards', () => {
  const c = parseCanvas(TEXT);
  const moved = moveNodes(c, movedWith(c, new Set(['g'])), 40, 0);
  assert.deepEqual(moved.nodes.map((n) => n.x), [20, 40, 400]);
  assert.deepEqual(removeIds(c, new Set(['a'])).edges, []);
  assert.equal(addNode(c, box('f', 0, 0, { type: 'group' })).nodes[0].id, 'f');
  assert.deepEqual(facingSides(box('a', 0, 0), box('b', 300, 10)), ['right', 'left']);
  assert.deepEqual(facingSides(box('a', 0, 0), box('b', 10, 300)), ['bottom', 'top']);
  assert.notEqual(freeSpot(c, box('n', 0, 0)).x, 0);
});

test('boards follow renamed notes, and never overwrite a newer file', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-board-'));
  try {
    fs.mkdirSync(path.join(root, 'People'));
    fs.writeFileSync(path.join(root, 'People/Ann.md'), 'Ann');
    fs.writeFileSync(path.join(root, 'Plot.canvas'), TEXT);
    const vault = new Vault(root, { watch: false });
    await vault.rename('People/Ann.md', 'Heroes/Anna.md');
    const { text, mtime } = await vault.readBoard('Plot.canvas');
    assert.equal(text, TEXT.replace('People/Ann.md', 'Heroes/Anna.md').replace('[[Ann]]', '[[Anna|Ann]]'));
    const next = await vault.writeBoard('Plot.canvas', TEXT, mtime);
    fs.utimesSync(path.join(root, 'Plot.canvas'), new Date(), new Date(Date.now() + 5000));
    await assert.rejects(vault.writeBoard('Plot.canvas', TEXT, next), /another program/);
    await assert.rejects(vault.writeBoard('Plot.canvas', TEXT, 0), /already/);
    await assert.rejects(vault.writeBoard('Plot.md', TEXT, 0), /canvas/);
    await assert.rejects(vault.writeBoard('New.canvas', 'nope', 0), /Not a whiteboard/);
    assert.ok((await vault.writeBoard('Ideas/New.canvas', canvasText(parseCanvas('')), 0)) > 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
