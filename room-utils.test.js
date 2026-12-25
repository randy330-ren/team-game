import { makeAssembler as makeAssembler2 } from './room-utils.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCode, normCode, cleanName, sortPlayers, CODE_RE, CODE_CHARS, NAME_MAX } from './room-utils.js';

test('makeCode：4 碼、只用允許的字元', () => {
  for (let i = 0; i < 200; i++) assert.match(makeCode(), CODE_RE);
  assert.equal(makeCode(() => 0), 'AAAA');
  assert.equal(makeCode(() => 0.999999), CODE_CHARS[CODE_CHARS.length - 1].repeat(4));
});

test('CODE_RE：拒絕易混淆字元與錯誤長度', () => {
  for (const bad of ['', 'ABC', 'ABCDE', 'AB0D', 'ABOD', 'AB1D', 'ABID', 'abcd', 'AB D', 'AB-D']) assert.doesNotMatch(bad, CODE_RE);
  assert.match('K7QX', CODE_RE);
});

test('normCode：去空白、轉大寫', () => {
  assert.equal(normCode(' k7qx '), 'K7QX');
  assert.equal(normCode(null), '');
});

test('cleanName：清理並限制長度', () => {
  assert.equal(cleanName('  小明  '), '小明');
  assert.equal(cleanName('a\u0000b\nc'), 'abc');
  assert.equal(cleanName('a   b'), 'a b');
  assert.equal(cleanName('一二三四五六七八九十甲乙丙丁').length, NAME_MAX);
  assert.equal(cleanName(''), '');
  assert.equal(cleanName(undefined), '');
});

test('cleanName：表情符號不被切成半個，且 UTF-16 長度不超過上限', () => {
  const n = cleanName('😀'.repeat(20));
  assert.ok(n.length <= NAME_MAX);
  assert.equal(n, '😀'.repeat(NAME_MAX / 2));
  assert.equal(cleanName('a' + '😀'.repeat(10)), 'a' + '😀'.repeat(5));
});

test('sortPlayers：依加入時間排序，相同時間用 uid，空資料回空陣列', () => {
  const list = sortPlayers({ u2: { name: 'B', joinedAt: 5 }, u1: { name: 'A', joinedAt: 5 }, u0: { name: 'C', joinedAt: 1 } });
  assert.deepEqual(list.map(p => p.uid), ['u0', 'u1', 'u2']);
  assert.deepEqual(sortPlayers(null), []);
  assert.deepEqual(sortPlayers({ x: null }).map(p => p.name), ['']);
});

test('makeAssembler：全部到齊才送出、同一刻的變動合併', async () => {
  const { makeAssembler } = await import('./room-utils.js');
  const out = []; const q = [];
  const a = makeAssembler(['host', 'y'], (v) => out.push(v), (f) => q.push(f));
  a.set('host', 'h'); q.splice(0).forEach((f) => f());
  assert.equal(out.length, 0);
  a.set('y', 2); a.set('host', 'h2'); q.splice(0).forEach((f) => f());
  assert.equal(out.length, 1); assert.deepEqual(out[0], { host: 'h2', y: 2 });
  a.stop(); a.set('host', 'h3'); q.splice(0).forEach((f) => f());
  assert.equal(out.length, 1);
});

test('makeAssembler：host 不存在時送出 null', () => {
  const out = []; const q = [];
  const a = makeAssembler2(['host'], (v) => out.push(v), (f) => q.push(f));
  a.set('host', null); q.splice(0).forEach((f) => f());
  assert.deepEqual(out, [null]);
});
