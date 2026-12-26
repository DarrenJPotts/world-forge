import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_TABS, closeOthers, closeTab, cycle, moveTab, navigate, openInNewTab, pruneMissing, restore, samePage, type Tabs } from '../src/components/tabs';

const A = '#/note/A.md';
const B = '#/note/B.md';
const C = '#/timeline';
const show = (t: Tabs) => t.tabs.map((tab) => (tab.id === t.active ? `*${tab.hash}` : tab.hash));
const three = (): Tabs => ({ tabs: [{ id: 'a', hash: A }, { id: 'b', hash: B }, { id: 'c', hash: C }], active: 'b' });

test('following a link replaces the page in the active tab', () => {
  let t = navigate(NO_TABS, A, 'a');
  assert.deepEqual(show(t), [`*${A}`]);
  t = navigate(t, B);
  assert.deepEqual(show(t), [`*${B}`]);
});

test('going to a page already open in another tab brings that tab forward', () => {
  const t = navigate(three(), C);
  assert.deepEqual(show(t), [A, B, `*${C}`]);
});

test('addresses match however they are encoded', () => {
  assert.ok(samePage('#/note/Session%2022.md', '#/note/Session 22.md'));
  assert.equal(navigate({ tabs: [{ id: 'x', hash: '#/note/a%20b.md' }], active: 'x' }, '#/note/a b.md').tabs[0].hash, '#/note/a%20b.md');
});

test('new tabs open next to the active one, in front or behind', () => {
  assert.deepEqual(show(openInNewTab(three(), '#/world', 'w')), [A, B, '*#/world', C]);
  assert.deepEqual(show(openInNewTab(three(), '#/world', 'w', false)), [A, `*${B}`, '#/world', C]);
  assert.deepEqual(show(openInNewTab(three(), A)), [`*${A}`, B, C]);
});

test('closing the active tab brings forward its right neighbour, else its left', () => {
  assert.deepEqual(show(closeTab(three(), 'b')), [A, `*${C}`]);
  assert.deepEqual(show(closeTab({ ...three(), active: 'c' }, 'c')), [A, `*${B}`]);
  assert.deepEqual(show(closeTab(three(), 'a')), [`*${B}`, C]);
  assert.deepEqual(closeTab({ tabs: [{ id: 'a', hash: A }], active: 'a' }, 'a'), NO_TABS);
  assert.deepEqual(show(closeOthers(three(), 'c')), [`*${C}`]);
});

test('tabs can be dragged into a new order', () => {
  assert.deepEqual(show(moveTab(three(), 'a', 3)), [`*${B}`, C, A]);
  assert.deepEqual(show(moveTab(three(), 'c', 0)), [C, A, `*${B}`]);
  assert.deepEqual(show(moveTab(three(), 'a', 1)), [A, `*${B}`, C]);
});

test('Ctrl+Tab cycles round', () => {
  assert.equal(cycle(three(), 1)?.id, 'c');
  assert.equal(cycle({ ...three(), active: 'c' }, 1)?.id, 'a');
  assert.equal(cycle({ ...three(), active: 'a' }, -1)?.id, 'c');
  assert.equal(cycle(NO_TABS, 1), null);
});

test('saved tabs come back, keeping the page now in view in front', () => {
  const now = navigate(NO_TABS, '#/world', 'n');
  assert.deepEqual(show(restore(three(), now)), [A, B, '*#/world', C]);
  const already = navigate(NO_TABS, C, 'n');
  assert.deepEqual(show(restore(three(), already)), [A, B, `*${C}`]);
  // Junk in storage is ignored.
  assert.deepEqual(show(restore({ tabs: [{ id: 'z', hash: 'javascript:alert(1)' }], active: 'z' }, now)), ['*#/world']);
});

test('tabs for notes that no longer exist are dropped, but never the one in view', () => {
  const t = pruneMissing({ ...three(), active: 'a' }, () => false);
  assert.deepEqual(show(t), [`*${A}`, C]);
});

test('tabs for folders that no longer exist are dropped too', () => {
  const folder = (id: string, path: string) => ({ id, hash: `#/folder/${encodeURIComponent(path)}` });
  const t = { tabs: [folder('a', '04 - NPCs'), folder('b', 'Gone/Sub'), folder('c', 'Also gone')], active: 'c' };
  assert.deepEqual(pruneMissing(t, (p, isFolder) => isFolder && p === '04 - NPCs').tabs.map((x) => x.id), ['a', 'c']);
});
