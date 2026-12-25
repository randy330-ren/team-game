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
  await assertSucceeds(update(ref(db('a'), `rooms/${R}`), { state: 'playing', level: 2, assign: { a: 'up', b: 'down' }, in: null, balls: null }));
  await assertFails(update(ref(db('a'), `rooms/${R}`), { assign: { a: 'diagonal' } }));
});

test('只有主機能寫球的位置，欄位範圍被檢查', async () => {
  await seed(playing());
  await assertSucceeds(set(ref(db('a'), `rooms/${R}/balls/a`), ball));
  await assertFails(set(ref(db('b'), `rooms/${R}/balls/a`), ball));
  await assertFails(set(ref(db('a'), `rooms/${R}/balls/a`), { ...ball, x: 999 }));
  await assertFails(set(ref(db('a'), `rooms/${R}/balls/a`), { ...ball, ph: 9 }));
  await assertFails(set(ref(db('a'), `rooms/${R}/balls/a`), { ...ball, evil: 1 }));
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

// ===== 連線遊玩 PR 3A：接替、心跳、重新加入、重玩 =====
const dropped = (extra = {}) => playing({ players: { a: { name: '主機', joinedAt: now() } }, ...extra }); // b 斷線被移出名單

test('接替分配 eff：只有主機能寫，格式限方向字母', async () => {
  await seed(playing());
  await assertSucceeds(set(ref(db('a'), `rooms/${R}/eff`), { a: 'ud' }));
  await assertSucceeds(set(ref(db('a'), `rooms/${R}/eff`), { a: 'ul', b: 'dr' }));
  await assertFails(set(ref(db('b'), `rooms/${R}/eff`), { b: 'udlr' }));
  await assertFails(set(ref(db('a'), `rooms/${R}/eff`), { a: 'up' }));
  await assertFails(set(ref(db('a'), `rooms/${R}/eff`), { a: 'udlrx' }));
  await assertFails(set(ref(db('a'), `rooms/${R}/eff`), { a: '' }));
});

test('心跳 hb：只能寫自己的、必須在名單內且遊戲中、必須是數字', async () => {
  await seed(playing());
  await assertSucceeds(set(ref(db('b'), `rooms/${R}/hb/b`), now()));
  await assertFails(set(ref(db('b'), `rooms/${R}/hb/a`), now()));
  await assertFails(set(ref(db('b'), `rooms/${R}/hb/b`), 'x'));
  await assertFails(set(ref(db('stranger'), `rooms/${R}/hb/stranger`), now()));
  await assertSucceeds(remove(ref(db('b'), `rooms/${R}/hb/b`)));
  await seed(dropped());
  await assertFails(set(ref(db('b'), `rooms/${R}/hb/b`), now())); // 已被移出名單
  await seed(room('a', { players: { a: { name: '主機', joinedAt: now() }, b: { name: '小明', joinedAt: now() } } }));
  await assertFails(set(ref(db('b'), `rooms/${R}/hb/b`), now())); // 大廳不能寫
});

test('遊戲中斷線的人可用原本的位置回來；沒在開局名單內的人不行', async () => {
  await seed(dropped());
  await assertSucceeds(set(ref(db('b'), `rooms/${R}/players/b`), { name: '小明', joinedAt: now() }));
  await seed(dropped());
  await assertFails(set(ref(db('stranger'), `rooms/${R}/players/stranger`), { name: '路人', joinedAt: now() }));
  await assertFails(set(ref(db('b'), `rooms/${R}/players/c`), { name: '冒名', joinedAt: now() }));
  await seed(dropped({ state: 'ended' }));
  await assertSucceeds(set(ref(db('b'), `rooms/${R}/players/b`), { name: '小明', joinedAt: now() }));
  await assertFails(set(ref(db('stranger'), `rooms/${R}/players/stranger`), { name: '路人', joinedAt: now() }));
});

test('回大廳後（assign 被清掉）不能再用舊身分插隊進遊戲', async () => {
  await seed(room('a', { state: 'playing', players: { a: { name: '主機', joinedAt: now() } } })); // 沒有 assign
  await assertFails(set(ref(db('b'), `rooms/${R}/players/b`), { name: '小明', joinedAt: now() }));
});

test('暫停與事件欄位：只有主機能寫，範圍被檢查', async () => {
  await seed(playing());
  await assertSucceeds(set(ref(db('a'), `rooms/${R}/balls/a`), { ...ball, ph: 5, pz: 42, np: 1, nt: 4, wh: 7 }));
  await assertFails(set(ref(db('b'), `rooms/${R}/balls/a`), { ...ball, ph: 5 }));
  await assertFails(set(ref(db('a'), `rooms/${R}/balls/a`), { ...ball, ph: 6 }));
  await assertFails(set(ref(db('a'), `rooms/${R}/balls/a`), { ...ball, pz: 100 }));
  await assertFails(set(ref(db('a'), `rooms/${R}/balls/a`), { ...ball, np: 13 }));
  await assertFails(set(ref(db('a'), `rooms/${R}/balls/a`), { ...ball, wh: -1 }));
});

test('重玩／下一關：主機一次寫入新一輪（rd、assign、清掉 in／ball／eff／hb）；非主機不行', async () => {
  await seed(playing({ state: 'ended', rd: 1, eff: { a: 'u' }, hb: { b: now() }, in: { b: { x: 0, y: 0 } }, balls: { a: ball } }));
  await assertFails(update(ref(db('b'), `rooms/${R}`), { state: 'playing', rd: 2 }));
  await assertSucceeds(update(ref(db('a'), `rooms/${R}`), { state: 'playing', level: 4, assign: { a: 'y', b: 'x' }, rd: 2, in: null, balls: null, eff: null, hb: null }));
  await assertFails(update(ref(db('a'), `rooms/${R}`), { rd: -1 }));
  await assertFails(update(ref(db('a'), `rooms/${R}`), { rd: 1e6 }));
});

// ===== 連線遊玩 PR 3B：最多 8 人（斜向）=====
test('8 人分配：斜向代號可寫入、亂寫的代號被擋', async () => {
  await seed(room('a', { players: { a: { name: '主機', joinedAt: now() } } }));
  const assign = { a: 'up', b: 'down', c: 'left', d: 'right', e: 'upright', f: 'downleft', g: 'upleft', h: 'downright' };
  await assertSucceeds(update(ref(db('a'), `rooms/${R}`), { state: 'playing', assign, rd: 1 }));
  await assertFails(update(ref(db('a'), `rooms/${R}`), { assign: { a: 'rightup' } }));
  await assertFails(update(ref(db('b'), `rooms/${R}`), { assign }));
});

test('接替分配 eff：斜向字母 A～D 可用，其他字母不行', async () => {
  await seed(playing());
  await assertSucceeds(set(ref(db('a'), `rooms/${R}/eff`), { a: 'uA', b: 'dBCD' }));
  await assertSucceeds(set(ref(db('a'), `rooms/${R}/eff`), { a: 'udlrABCD' }));
  await assertFails(set(ref(db('a'), `rooms/${R}/eff`), { a: 'E' }));
  await assertFails(set(ref(db('a'), `rooms/${R}/eff`), { a: 'udlrABCDu' }));
});

test('每人出力 pf：只有主機能寫、範圍 0～1', async () => {
  await seed(playing());
  await assertSucceeds(set(ref(db('a'), `rooms/${R}/balls/a`), { ...ball, pf: [0, 0.5, 1, 0, 0, 0, 0, 0] }));
  await assertFails(set(ref(db('b'), `rooms/${R}/balls/a`), { ...ball, pf: [0] }));
  await assertFails(set(ref(db('a'), `rooms/${R}/balls/a`), { ...ball, pf: [2] }));
});

// ===== 多隊競賽 =====
const lobbyTeams = (extra = {}) => room('a', { players: { a: { name: '主機', joinedAt: now() }, b: { name: 'B', joinedAt: now() }, c: { name: 'C', joinedAt: now() } }, ...extra });

test('隊數與補時：只有主機能設定、範圍檢查', async () => {
  await seed(lobbyTeams());
  await assertSucceeds(update(ref(db('a'), `rooms/${R}`), { tn: 3, ex: 90 }));
  await assertSucceeds(update(ref(db('a'), `rooms/${R}`), { ex: 0 }));
  await assertFails(update(ref(db('a'), `rooms/${R}`), { tn: 4 }));
  await assertFails(update(ref(db('a'), `rooms/${R}`), { ex: 601 }));
  await assertFails(update(ref(db('b'), `rooms/${R}`), { tn: 2 }));
});

test('隊長：只有主機能指定', async () => {
  await seed(lobbyTeams({ tn: 2 }));
  await assertSucceeds(set(ref(db('a'), `rooms/${R}/capt/a`), 'b'));
  await assertFails(set(ref(db('b'), `rooms/${R}/capt/b`), 'b'));
  await assertFails(set(ref(db('a'), `rooms/${R}/capt/z`), 'b'));
});

test('邀請：只有該隊隊長能發；本人要有邀請才能加入隊伍，也能自己離開', async () => {
  await seed(lobbyTeams({ tn: 2, capt: { a: 'b', b: 'c' } }));
  await assertFails(set(ref(db('a'), `rooms/${R}/inv/a/a`), 'b')); // 邀請者不是該隊隊長
  await assertFails(set(ref(db('c'), `rooms/${R}/inv/a/a`), 'c'));
  await assertSucceeds(set(ref(db('b'), `rooms/${R}/inv/a/a`), 'b'));
  await assertFails(set(ref(db('a'), `rooms/${R}/teams/a`), 'b')); // 沒邀請不能進
  await assertSucceeds(update(ref(db('a'), `rooms/${R}`), { 'teams/a': 'a', 'inv/a/a': null }));
  await assertFails(set(ref(db('b'), `rooms/${R}/teams/a`), 'b')); // 不能替別人寫
  await assertSucceeds(remove(ref(db('a'), `rooms/${R}/teams/a`)));
});

test('分隊只能在大廳', async () => {
  await seed(lobbyTeams({ tn: 2, capt: { a: 'b' }, inv: { a: { a: 'b' } }, state: 'playing', assign: { a: 'up', b: 'down' } }));
  await assertFails(set(ref(db('a'), `rooms/${R}/teams/a`), 'a'));
});

test('各隊的球 balls/b、balls/c：只有主機能寫，隊代號只能 a～c', async () => {
  await seed(playing());
  await assertSucceeds(set(ref(db('a'), `rooms/${R}/balls/b`), ball));
  await assertSucceeds(set(ref(db('a'), `rooms/${R}/balls/c`), ball));
  await assertFails(set(ref(db('a'), `rooms/${R}/balls/d`), ball));
  await assertFails(set(ref(db('b'), `rooms/${R}/balls/b`), ball));
  await assertFails(set(ref(db('a'), `rooms/${R}/ball`), ball)); // 舊節點已不接受
});

test('競賽狀態 race／結果 res：只有主機能寫', async () => {
  await seed(playing());
  await assertSucceeds(set(ref(db('a'), `rooms/${R}/race`), { fa: 1, un: 0, lf: 40, p: { a: 0.5, b: 1 }, d: { b: { t: 30.2, f: 1, rk: 1 } } }));
  await assertFails(set(ref(db('b'), `rooms/${R}/race`), { fa: 1 }));
  await assertSucceeds(set(ref(db('a'), `rooms/${R}/res`), { a: { rk: 2, t: -1, f: 0, p: 0.4 }, b: { rk: 1, t: 30.2, f: 1, p: 1 } }));
  await assertFails(set(ref(db('b'), `rooms/${R}/res/a`), { rk: 1, t: 1, f: 0, p: 1 }));
});

test('重新開局：主機一次清掉 balls、race、res', async () => {
  await seed(playing({ state: 'ended', rd: 1, balls: { a: ball, b: ball }, race: { fa: 1 }, res: { a: { rk: 1, t: 3, f: 0, p: 1 } } }));
  await assertSucceeds(update(ref(db('a'), `rooms/${R}`), { state: 'playing', rd: 2, in: null, balls: null, eff: null, hb: null, race: null, res: null }));
});
