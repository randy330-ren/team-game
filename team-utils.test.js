import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { layout, checkStart, randomSplit, pickCaptains, assignByTeam, teamOrders, rankTeams, rankRows, makeProgress, clampTn, teamIds } from './team-utils.js';

const pl = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => ['u' + i, { name: 'P' + i, joinedAt: i + 1 }]));

test('clampTn / teamIds', () => {
  assert.equal(clampTn(0), 1); assert.equal(clampTn(2), 2); assert.equal(clampTn(3), 3); assert.equal(clampTn(4), 1);
  assert.deepEqual(teamIds(3), ['a', 'b', 'c']);
});

test('layout：忽略過期隊伍與隊長；合作模式全在 a 隊', () => {
  const lay = layout(pl(4), { u0: 'a', u1: 'b', u2: 'z', ghost: 'a' }, { a: 'u1', b: 'u1' }, 2);
  assert.deepEqual(lay.members, { a: ['u0'], b: ['u1'] });
  assert.deepEqual(lay.unassigned, ['u2', 'u3']);
  assert.equal(lay.capt.a, null); assert.equal(lay.capt.b, 'u1');
  assert.deepEqual(layout(pl(3), {}, {}, 1).members.a, ['u0', 'u1', 'u2']);
});

test('checkStart', () => {
  assert.equal(checkStart(layout(pl(9), {}, {}, 1)).ok, false);
  assert.equal(checkStart(layout(pl(8), {}, {}, 1)).ok, true);
  assert.equal(checkStart(layout(pl(4), {}, {}, 2)).ok, false);
  const t = { u0: 'a', u1: 'a', u2: 'b', u3: 'b' };
  assert.equal(checkStart(layout(pl(4), t, {}, 2)).ok, true);
  assert.equal(checkStart(layout(pl(4), { u0: 'a', u1: 'a', u2: 'a', u3: 'a' }, {}, 2)).ok, false); // 藍隊沒人
  const five = { u0: 'a', u1: 'a', u2: 'a', u3: 'a', u4: 'a', u5: 'b' };
  assert.equal(checkStart(layout(pl(6), five, {}, 2)).ok, false); // 5 人超過 4
});

test('randomSplit：平均、每隊不超過 4、不動已分隊的人', () => {
  const lay = layout(pl(12), { u0: 'a' }, {}, 3);
  const r = randomSplit(lay);
  assert.equal(Object.keys(r).length, 11); assert.ok(!('u0' in r));
  const cnt = { a: 1, b: 0, c: 0 }; Object.values(r).forEach((t) => cnt[t]++);
  assert.deepEqual(Object.values(cnt), [4, 4, 4]);
  assert.equal(randomSplit(layout(pl(9), {}, {}, 2)), null);
});

test('pickCaptains：優先成員，沒成員從未分隊選', () => {
  const lay = layout(pl(4), { u0: 'a' }, {}, 2);
  const r = pickCaptains(lay, () => 0);
  assert.equal(r.capt.a, 'u0'); assert.equal(r.capt.b, 'u1'); assert.deepEqual(r.teams, { u1: 'b' });
});

test('assignByTeam / teamOrders：每隊各自分配方向', () => {
  const lay = layout(pl(5), { u0: 'a', u1: 'a', u2: 'a', u3: 'b', u4: 'b' }, {}, 2);
  const { assign, order } = assignByTeam(lay);
  assert.deepEqual(order, { a: ['u0', 'u1', 'u2'], b: ['u3', 'u4'] });
  assert.equal(assign.u0, 'up'); assert.equal(assign.u3, 'y'); assert.equal(assign.u4, 'x');
  const left = pl(5); delete left.u1;
  assert.deepEqual(teamOrders(left, assign, { u0: 'a', u1: 'a', u2: 'a', u3: 'b', u4: 'b' }, 2).a, ['u0', 'u2', 'u1']);
});

test('rankTeams：完成者依用時、掉洞；沒完成者依進度', () => {
  const r = rankTeams(['a', 'b', 'c'], { b: { t: 30, f: 1 }, c: { t: 30, f: 0 } }, { a: 0.9 });
  assert.deepEqual(r.map((x) => x.id), ['c', 'b', 'a']);
  const r2 = rankTeams(['a', 'b'], {}, { a: 0.2, b: 0.6 });
  assert.deepEqual(r2.map((x) => x.id), ['b', 'a']);
});

test('rankRows：文字', () => {
  const rk = rankTeams(['a', 'b'], { b: { t: 12.34, f: 2 } }, { a: 0.5 });
  const rows = rankRows(rk, { a: ['u0'], b: ['u1'] }, { u0: '小明', u1: '小美' }, 'a', false);
  assert.match(rows[0].n, /藍隊.*小美/); assert.match(rows[0].d, /12\.3 秒・掉洞 2/);
  assert.equal(rows[1].me, true); assert.match(rows[1].d, /未完成 50%/);
});

test('makeProgress：8 關起點到終點都有路、進度由 0 到 1', () => {
  const src = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const m = src.match(/const LEVELS=\[([\s\S]*?)\n\];/);
  assert.ok(m);
  const levels = (0, eval)('[' + m[1] + ']');
  assert.equal(levels.length, 8);
  for (const L of levels) {
    const p = makeProgress(L.map);
    let S, G, K;
    L.map.forEach((row, y) => [...row].forEach((c, x) => { if (c === 'S') S = [x + .5, y + .5]; if (c === 'G') G = [x + .5, y + .5]; if (c === 'K') K = [x + .5, y + .5]; }));
    assert.ok(p(S[0], S[1], false) < 0.05, L.name);
    assert.ok(p(G[0], G[1], true) > 0.95, L.name);
    if (K) assert.ok(p(K[0], K[1], false) > 0.45 && p(K[0], K[1], false) <= 0.5, L.name);
  }
});
