import test from 'node:test';
import assert from 'node:assert/strict';
import { assignDirs, applyDir, sumOthers, ownerNames } from './game-utils.js';

test('assignDirs：1～4 人，5 人以上丟錯', () => {
  assert.deepEqual(assignDirs(1), ['all']);
  assert.deepEqual(assignDirs(2), ['y', 'x']);
  assert.deepEqual(assignDirs(3), ['up', 'down', 'x']);
  assert.deepEqual(assignDirs(4), ['up', 'down', 'left', 'right']);
  assert.throws(() => assignDirs(5));
});

test('applyDir：只保留負責的方向', () => {
  const v = { x: 0.5, y: -0.8 };
  assert.deepEqual(applyDir('all', v), v);
  assert.deepEqual(applyDir('y', v), { x: 0, y: -0.8 });
  assert.deepEqual(applyDir('x', v), { x: 0.5, y: 0 });
  assert.deepEqual(applyDir('up', v), { x: 0, y: -0.8 });
  assert.deepEqual(applyDir('down', v), { x: 0, y: 0 });
  assert.deepEqual(applyDir('left', v), { x: 0, y: 0 });
  assert.deepEqual(applyDir('right', v), { x: 0.5, y: 0 });
  assert.deepEqual(applyDir('nope', v), { x: 0, y: 0 });
});

test('applyDir：超出範圍與非數字會被限制', () => {
  assert.deepEqual(applyDir('all', { x: 9, y: -9 }), { x: 1, y: -1 });
  assert.deepEqual(applyDir('all', { x: NaN, y: undefined }), { x: 0, y: 0 });
  assert.deepEqual(applyDir('all', null), { x: 0, y: 0 });
});

test('sumOthers：4 人分工，上＋左會合成斜向；離開的玩家不算', () => {
  const players = { a: {}, b: {}, c: {}, d: {} };
  const assign = { a: 'up', b: 'down', c: 'left', d: 'right' };
  const inputs = { a: { x: 0, y: -1 }, b: { x: 0, y: -1 }, c: { x: -1, y: 0 }, d: { x: -1, y: 0 }, gone: { x: 1, y: 1 } };
  assert.deepEqual(sumOthers('a', players, inputs, assign), { x: -1, y: 0 });
  assert.deepEqual(sumOthers('c', players, inputs, assign), { x: 0, y: -1 });
});

test('sumOthers：合成後限制在 -1～1；沒資料回 0', () => {
  const players = { a: {}, b: {}, c: {} };
  const assign = { a: 'all', b: 'all', c: 'all' };
  assert.deepEqual(sumOthers('a', players, { b: { x: 1, y: 1 }, c: { x: 1, y: 1 } }, assign), { x: 1, y: 1 });
  assert.deepEqual(sumOthers('a', players, null, assign), { x: 0, y: 0 });
});

test('ownerNames：各方向的負責人，自己標「你」，離線標註', () => {
  const roster = { a: '主機', b: '小明' };
  assert.deepEqual(ownerNames(roster, { a: 'y', b: 'x' }, { a: 1, b: 1 }, 'a'), ['你', '你', '小明', '小明']);
  assert.deepEqual(ownerNames(roster, { a: 'all' }, { a: 1 }, 'a'), ['你', '你', '你', '你']);
  assert.deepEqual(ownerNames(roster, { a: 'up', b: 'down' }, { a: 1 }, 'a'), ['你', '小明（離線）', '—', '—']);
  assert.deepEqual(ownerNames(null, null, null, 'a'), ['—', '—', '—', '—']);
});
