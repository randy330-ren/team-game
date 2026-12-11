import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { ref, get, set, update, remove } from 'firebase/database';

let env;
const R = 'K7QX';
const now = () => Date.now();
const room = (host, extra = {}) => ({ host, state: 'lobby', level: 0, createdAt: now(), players: { [host]: { name: '主機', joinedAt: now() } }, ...extra });

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-team-game',
    database: { rules: readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8'), host: '127.0.0.1', port: 9000 }
  });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearDatabase(); });

const db = (uid) => (uid ? env.authenticatedContext(uid).database() : env.unauthenticatedContext().database());
const seed = (data) => env.withSecurityRulesDisabled(async (c) => { await set(ref(c.database(), `rooms/${R}`), data); });

test('未登入不能讀寫', async () => {
  await assertFails(set(ref(db(), `rooms/${R}`), room('a')));
  await seed(room('a'));
  await assertFails(get(ref(db(), `rooms/${R}`)));
});

test('登入者可建立房間、代號格式不對被擋', async () => {
  await assertSucceeds(set(ref(db('a'), `rooms/${R}`), room('a')));
  await assertFails(set(ref(db('a'), 'rooms/K7Q'), room('a')));
  await assertFails(set(ref(db('a'), 'rooms/K0QX'), room('a')));
  await assertFails(set(ref(db('a'), 'rooms/k7qx'), room('a')));
});

test('不能用別人當主機建房、不能覆蓋別人的房', async () => {
  await assertFails(set(ref(db('a'), 'rooms/ABCD'), room('b')));
  await seed(room('a'));
  await assertFails(set(ref(db('b'), `rooms/${R}`), room('b')));
});

test('欄位檢查：缺欄位、多餘欄位、非法狀態、名字長度', async () => {
  await assertFails(set(ref(db('a'), `rooms/${R}`), { host: 'a', state: 'lobby' }));
  await assertFails(set(ref(db('a'), `rooms/${R}`), room('a', { evil: 1 })));
  await assertFails(set(ref(db('a'), `rooms/${R}`), room('a', { state: 'hacked' })));
  await assertFails(set(ref(db('a'), `rooms/${R}`), room('a', { createdAt: now() + 1e9 })));
  await assertFails(set(ref(db('a'), `rooms/${R}`), room('a', { players: { a: { name: '', joinedAt: now() } } })));
  await assertFails(set(ref(db('a'), `rooms/${R}`), room('a', { players: { a: { name: 'x'.repeat(13), joinedAt: now() } } })));
  await assertFails(set(ref(db('a'), `rooms/${R}`), room('a', { players: { a: { name: 'ok', joinedAt: now(), x: 1 } } })));
});

test('主機可改狀態與關卡，非主機不行', async () => {
  await seed(room('a'));
  await assertSucceeds(update(ref(db('a'), `rooms/${R}`), { state: 'playing', level: 3 }));
  await assertFails(update(ref(db('b'), `rooms/${R}`), { state: 'ended' }));
  await assertFails(update(ref(db('b'), `rooms/${R}`), { level: 5 }));
  await assertFails(update(ref(db('b'), `rooms/${R}`), { host: 'b' }));
});

test('其他人可在大廳加入自己的位置，不能寫別人的', async () => {
  await seed(room('a'));
  await assertSucceeds(set(ref(db('b'), `rooms/${R}/players/b`), { name: '小明', joinedAt: now() }));
  await assertFails(set(ref(db('b'), `rooms/${R}/players/c`), { name: '冒名', joinedAt: now() }));
  await assertFails(update(ref(db('b'), `rooms/${R}/players/a`), { name: '改名' }));
  await assertFails(remove(ref(db('b'), `rooms/${R}/players/a`)));
});

test('不能加入不存在的房間或已開始的房間', async () => {
  await assertFails(set(ref(db('b'), `rooms/ABCD/players/b`), { name: '小明', joinedAt: now() }));
  await seed(room('a', { state: 'playing' }));
  await assertFails(set(ref(db('b'), `rooms/${R}/players/b`), { name: '小明', joinedAt: now() }));
});

test('已在房內的玩家可改自己名字、可離開', async () => {
  await seed(room('a', { state: 'playing', players: { a: { name: '主機', joinedAt: now() }, b: { name: '小明', joinedAt: now() } } }));
  await assertSucceeds(update(ref(db('b'), `rooms/${R}/players/b`), { name: '小明2' }));
  await assertSucceeds(remove(ref(db('b'), `rooms/${R}/players/b`)));
});

test('只有主機能刪房間', async () => {
  await seed(room('a'));
  await assertFails(remove(ref(db('b'), `rooms/${R}`)));
  await assertSucceeds(remove(ref(db('a'), `rooms/${R}`)));
});

test('不能列出所有房間、不能讀根目錄', async () => {
  await seed(room('a'));
  await assertFails(get(ref(db('a'), 'rooms')));
  await assertFails(get(ref(db('a'), '/')));
  await assertSucceeds(get(ref(db('a'), `rooms/${R}`)));
});

const playing = (extra = {}) => room('a', { state: 'playing', assign: { a: 'up', b: 'down' }, players: { a: { name: '主機', joinedAt: now() }, b: { name: '小明', joinedAt: now() } }, ...extra });
const ball = { x: 1.5, y: 1.5, s: 1, r: 0, ph: 1, fl: 0, k: 0, t: 1.2, cd: 0, f: [0, 0, 0, 0] };

test('主機可開始遊戲（狀態、關卡、分配一次寫入），非主機不行', async () => {
  await seed(room('a', { players: { a: { name: '主機', joinedAt: now() }, b: { name: '小明', joinedAt: now() } } }));
  await assertFails(update(ref(db('b'), `rooms/${R}`), { state: 'playing', assign: { a: 'all' } }));
  await assertSucceeds(update(ref(db('a'), `rooms/${R}`), { state: 'playing', level: 2, assign: { a: 'up', b: 'down' }, in: null, ball: null }));
  await assertFails(update(ref(db('a'), `rooms/${R}`), { assign: { a: 'diagonal' } }));
});

test('只有主機能寫球的位置，欄位範圍被檢查', async () => {
  await seed(playing());
  await assertSucceeds(set(ref(db('a'), `rooms/${R}/ball`), ball));
  await assertFails(set(ref(db('b'), `rooms/${R}/ball`), ball));
  await assertFails(set(ref(db('a'), `rooms/${R}/ball`), { ...ball, x: 999 }));
  await assertFails(set(ref(db('a'), `rooms/${R}/ball`), { ...ball, ph: 9 }));
  await assertFails(set(ref(db('a'), `rooms/${R}/ball`), { ...ball, evil: 1 }));
});

test('玩家只能寫自己的輸入，必須在遊戲中、數值在 -1～1', async () => {
  await seed(playing());
  await assertSucceeds(set(ref(db('b'), `rooms/${R}/in/b`), { x: 0.5, y: -1 }));
  await assertFails(set(ref(db('b'), `rooms/${R}/in/a`), { x: 0, y: 0 }));
  await assertFails(set(ref(db('b'), `rooms/${R}/in/b`), { x: 2, y: 0 }));
  await assertFails(set(ref(db('b'), `rooms/${R}/in/b`), { x: 0, y: 0, z: 1 }));
  await assertFails(set(ref(db('stranger'), `rooms/${R}/in/stranger`), { x: 0, y: 0 }));
  await assertSucceeds(remove(ref(db('b'), `rooms/${R}/in/b`)));
});

test('大廳狀態不能寫輸入；輸入與球都不能被其他人覆蓋整個房間', async () => {
  await seed(room('a', { players: { a: { name: '主機', joinedAt: now() }, b: { name: '小明', joinedAt: now() } } }));
  await assertFails(set(ref(db('b'), `rooms/${R}/in/b`), { x: 0, y: 0 }));
  await seed(playing());
  await assertFails(set(ref(db('b'), `rooms/${R}`), playing()));
});
