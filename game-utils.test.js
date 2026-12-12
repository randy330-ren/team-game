import test from 'node:test';
import assert from 'node:assert/strict';
import { assignDirs, applyDir, sumOthers, ownerNames, dirLetters, dirText, takeover, needPause, makeHbTracker, resultList } from './game-utils.js';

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

test('ownerNames：各方向的負責人，自己標「你」，接替的標（接替）', () => {
  const roster = { a: '主機', b: '小明' };
  assert.deepEqual(ownerNames(roster, { a: 'y', b: 'x' }, null, 'a'), ['你', '你', '小明', '小明']);
  assert.deepEqual(ownerNames(roster, { a: 'all' }, null, 'a'), ['你', '你', '你', '你']);
  assert.deepEqual(ownerNames(roster, { a: 'up', b: 'down' }, { a: 'u' }, 'a'), ['你', '—', '—', '—']);
  assert.deepEqual(ownerNames(roster, { a: 'up', b: 'down' }, { a: 'ud' }, 'a'), ['你', '你（接替）', '—', '—']);
  assert.deepEqual(ownerNames(roster, { a: 'up', b: 'down' }, { b: 'ud' }, 'a'), ['小明（接替）', '小明', '—', '—']);
  assert.deepEqual(ownerNames(null, null, null, 'a'), ['—', '—', '—', '—']);
});

test('dirLetters／dirText', () => {
  assert.equal(dirLetters('all'), 'udlr');
  assert.equal(dirLetters('x'), 'lr');
  assert.equal(dirLetters('ud'), 'ud');
  assert.equal(dirLetters('up'), 'u');
  assert.equal(dirLetters('zzz'), '');
  assert.equal(dirLetters(5), '');
  assert.equal(dirText('udlr'), '全部方向');
  assert.equal(dirText('ud'), '上＋下');
  assert.equal(dirText('lu'), '上＋左');
  assert.equal(dirText('x'), '左＋右');
  assert.equal(dirText(''), '無');
});

test('applyDir：方向字母組合（接替用）', () => {
  const v = { x: 0.5, y: -0.8 };
  assert.deepEqual(applyDir('ud', v), { x: 0, y: -0.8 });
  assert.deepEqual(applyDir('lr', v), { x: 0.5, y: 0 });
  assert.deepEqual(applyDir('ul', v), { x: 0, y: -0.8 }); // 左：x 為正所以沒力
  assert.deepEqual(applyDir('ur', v), { x: 0.5, y: -0.8 });
  assert.deepEqual(applyDir('udl', { x: -1, y: 1 }), { x: -1, y: 1 });
  assert.deepEqual(applyDir('', v), { x: 0, y: 0 });
});

const ord = ['a', 'b', 'c', 'd'];
const b4 = { a: 'up', b: 'down', c: 'left', d: 'right' };
const here = (...u) => Object.fromEntries(u.map((x) => [x, true]));

test('takeover：全員在線＝原分配', () => {
  assert.deepEqual(takeover(ord, b4, here('a', 'b', 'c', 'd')), { a: 'u', b: 'd', c: 'l', d: 'r' });
});

test('takeover：優先交給相反方向的人（上下同一軸）', () => {
  assert.deepEqual(takeover(ord, b4, here('b', 'c', 'd')), { b: 'ud', c: 'l', d: 'r' });
  assert.deepEqual(takeover(ord, b4, here('a', 'b', 'd')), { a: 'u', b: 'd', d: 'lr' });
});

test('takeover：上下都不在，左右兩人各接一個（不讓一人包辦）', () => {
  assert.deepEqual(takeover(ord, b4, here('c', 'd')), { c: 'ul', d: 'dr' });
});

test('takeover：只剩一人拿到全部方向', () => {
  assert.deepEqual(takeover(ord, b4, here('c')), { c: 'udlr' });
  assert.deepEqual(takeover(['a', 'b'], { a: 'y', b: 'x' }, here('a')), { a: 'udlr' });
});

test('takeover：3 人（上、下、左右）', () => {
  const b = { a: 'up', b: 'down', c: 'x' };
  const o = ['a', 'b', 'c'];
  assert.deepEqual(takeover(o, b, here('b', 'c')), { b: 'ud', c: 'lr' });
  assert.deepEqual(takeover(o, b, here('a', 'b')), { a: 'ul', b: 'dr' }); // 左右沒人：各接一個
});

test('takeover：沒人在、或不在名單內的人不算', () => {
  assert.deepEqual(takeover(ord, b4, {}), {});
  assert.deepEqual(takeover(ord, b4, here('zzz')), {});
  assert.deepEqual(takeover(['a'], { a: 'all' }, here('a')), { a: 'udlr' });
});

test('takeover：接替的人回來後，一定回到原本方向（結果只看在線的人）', () => {
  const away = takeover(ord, b4, here('b', 'c', 'd'));
  assert.equal(away.b, 'ud');
  assert.equal(takeover(ord, b4, here('a', 'b', 'c', 'd')).b, 'd');
});

test('needPause：少於一半才暫停', () => {
  assert.equal(needPause(4, 4), false);
  assert.equal(needPause(4, 2), false);
  assert.equal(needPause(4, 1), true);
  assert.equal(needPause(3, 1), true);
  assert.equal(needPause(3, 2), false);
  assert.equal(needPause(2, 1), false);
  assert.equal(needPause(1, 1), false);
  assert.equal(needPause(0, 0), false);
});

test('makeHbTracker：值沒變超過期限就算離線，變了就回來', () => {
  const t = makeHbTracker(6000);
  t.update({ a: 1 }, 0, ['a', 'b']);
  assert.deepEqual(t.alive(1000), { a: true, b: true }); // 剛開始都先算在線
  t.update({ a: 2 }, 3000, ['a', 'b']);
  assert.deepEqual(t.alive(7000), { a: true, b: false }); // b 一直沒心跳
  t.update({ a: 3, b: 9 }, 7500, ['a', 'b']);
  assert.deepEqual(t.alive(8000), { a: true, b: true });
  assert.deepEqual(t.alive(14000), { a: false, b: false });
  t.reset();
  assert.deepEqual(t.alive(0), {});
});

test('resultList：依開局順序列出每個人負責的方向', () => {
  const roster = { a: '主機', b: '小明' };
  assert.deepEqual(resultList(['a', 'b'], roster, { a: 'up', b: 'x' }), [{ n: '主機', d: '上' }, { n: '小明', d: '左＋右' }]);
  assert.deepEqual(resultList(['b'], roster, { a: 'up', b: 'x', c: 'down' }), [{ n: '小明', d: '左＋右' }, { n: '主機', d: '上' }, { n: '玩家', d: '下' }]);
  assert.deepEqual(resultList(null, null, null), []);
});
