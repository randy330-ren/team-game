import test from 'node:test';
import assert from 'node:assert/strict';
import { assignDirs, dirArrows, applyDir, sumOthers, ownerNames, dirLetters, dirText, takeover, needPause, makeHbTracker, resultList } from './game-utils.js';

test('assignDirs：1～8 人，9 人以上丟錯', () => {
  assert.deepEqual(assignDirs(1), ['all']);
  assert.deepEqual(assignDirs(2), ['y', 'x']);
  assert.deepEqual(assignDirs(3), ['up', 'down', 'x']);
  assert.deepEqual(assignDirs(4), ['up', 'down', 'left', 'right']);
  assert.deepEqual(assignDirs(5), ['up', 'down', 'left', 'right', 'upright']);
  assert.deepEqual(assignDirs(6), ['up', 'down', 'left', 'right', 'upright', 'downleft']);
  assert.equal(assignDirs(8).length, 8);
  assert.equal(new Set(assignDirs(8)).size, 8);
  assert.throws(() => assignDirs(9));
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

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('applyDir：斜向只取投影分量，單軸傾斜＝0.707 的斜推', () => {
  const r = applyDir('upright', { x: 1, y: 0 }); // 往右傾
  assert.ok(near(r.x, Math.SQRT1_2) && near(r.y, -Math.SQRT1_2));
  const u = applyDir('upright', { x: 0, y: -1 }); // 往上傾
  assert.ok(near(u.x, Math.SQRT1_2) && near(u.y, -Math.SQRT1_2));
  assert.deepEqual(applyDir('upright', { x: -1, y: 1 }), { x: 0, y: 0 }); // 反方向沒力
  assert.deepEqual(applyDir('upright', { x: 1, y: -1 }), { x: 1, y: -1 }); // 順著斜線傾斜（已限制在 ±1）
  assert.deepEqual(applyDir('downleft', { x: -1, y: 1 }), { x: -1, y: 1 });
  assert.deepEqual(applyDir('upleft', { x: -1, y: -1 }), { x: -1, y: -1 });
  assert.deepEqual(applyDir('downright', { x: 1, y: 1 }), { x: 1, y: 1 });
  assert.deepEqual(applyDir('upright', { x: 1, y: 1 }), { x: 0, y: 0 }); // 垂直於斜線
});

test('applyDir：斜向加上上下左右（接替），以及握有四個方向就是全部', () => {
  const r = applyDir('uA', { x: 1, y: -1 });
  assert.deepEqual(r, { x: 1, y: -1 });
  assert.deepEqual(applyDir('udlrABCD', { x: 0.3, y: -0.2 }), { x: 0.3, y: -0.2 });
  assert.deepEqual(applyDir('udlrA', { x: 0.3, y: -0.2 }), { x: 0.3, y: -0.2 });
});

test('dirLetters／dirText／dirArrows：斜向', () => {
  assert.equal(dirLetters('upright'), 'A');
  assert.equal(dirLetters('downleft'), 'B');
  assert.equal(dirLetters('upleft'), 'C');
  assert.equal(dirLetters('downright'), 'D');
  assert.equal(dirLetters('uA'), 'uA');
  assert.equal(dirText('A'), '右上');
  assert.equal(dirText('uA'), '上＋右上');
  assert.equal(dirText('udlrA'), '全部方向');
  assert.equal(dirArrows('u'), '↑');
  assert.equal(dirArrows('A'), '↗');
  assert.equal(dirArrows('uC'), '↑↖');
  assert.equal(dirArrows('udlr'), '✥');
  assert.equal(dirArrows(''), '—');
});

test('takeover：8 人，斜向的相反方位是對角', () => {
  const o = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const b = Object.fromEntries(o.map((u, i) => [u, assignDirs(8)[i]]));
  const all = Object.fromEntries(o.map((u) => [u, true]));
  assert.deepEqual(takeover(o, b, all), { a: 'u', b: 'd', c: 'l', d: 'r', e: 'A', f: 'B', g: 'C', h: 'D' });
  const { e: _e, ...noE } = all; // 右上離線 → 左下接手
  assert.equal(takeover(o, b, noE).f, 'AB');
  const { f: _f, g: _g, ...noFG } = all; // 左下、左上離線：右上接左下、右下接左上
  const t = takeover(o, b, noFG);
  assert.equal(t.e, 'AB');
  assert.equal(t.h, 'CD');
});

test('takeover：5 人，唯一的斜向走了，由先加入且方向最少的人接', () => {
  const o = ['a', 'b', 'c', 'd', 'e'];
  const b = Object.fromEntries(o.map((u, i) => [u, assignDirs(5)[i]]));
  assert.deepEqual(takeover(o, b, { a: true, b: true, c: true, d: true }), { a: 'uA', b: 'd', c: 'l', d: 'r' });
});

test('sumOthers：斜向玩家加進合力', () => {
  const players = { a: {}, b: {}, c: {} };
  const assign = { a: 'up', b: 'down', c: 'upright' };
  assert.deepEqual(sumOthers('a', players, { c: { x: 1, y: -1 } }, assign), { x: 1, y: -1 });
});

test('hbParams：超過 8 人放寬心跳', async () => {
  const { hbParams, HB_MS, STALE_MS } = await import('./game-utils.js');
  assert.deepEqual(hbParams(8), { hbMs: HB_MS, staleMs: STALE_MS });
  assert.deepEqual(hbParams(9), { hbMs: 3000, staleMs: 8000 });
});
