// 大廳畫面：建立／加入房間、玩家名單。所有文字一律用 textContent，不用 innerHTML。
import { sortPlayers, normCode, CODE_RE } from './room-utils.js';
import * as Net from './net.js';
import { applyDir, sumOthers, ownerNames, MAX_PLAY, dirLetters, dirText, takeover, needPause, makeHbTracker, resultList, dirArrows, PAUSE_SEC, STALE_MS, hbParams } from './game-utils.js';
import { TEAM_MAX, EX_CHOICES, EX_DEFAULT, clampTn, teamIds, teamInfo, layout, checkStart, randomSplit, pickCaptains, assignByTeam, teamOrders, rankTeams, rankRows, makeProgress } from './team-utils.js';

const $ = (id) => document.getElementById(id);
const ERR = {
  bad_name: '請先輸入名字',
  bad_code: '房間碼是 4 個字母或數字',
  no_room: '找不到這個房間，請確認房間碼',
  started: '這個房間已經開始遊戲了',
  full: '房間已滿（最多 12 人）',
  no_code: '建立房間失敗，請再試一次',
  code_taken: '這個房間碼已被使用，請換一個或留空',
  too_many: `目前最多 ${MAX_PLAY} 人可以開始遊戲`,
  'PERMISSION_DENIED': '沒有權限：請確認 Firebase 資料庫規則已發布'
};
const errText = (e) => {
  const m = (e && (e.message || e.code)) || '';
  if (m.startsWith('msg:')) return m.slice(4);
  if (ERR[m]) return ERR[m];
  if (/permission[_ ]denied/i.test(m)) return ERR.PERMISSION_DENIED;
  return '連線失敗，請檢查網路後再試';
};

const MAX_PLAYERS_PLAY = MAX_PLAY;
let busy = false;
const saved = () => { try { return localStorage.getItem('maze-name') || ''; } catch (e) { return ''; } };
const saveName = (n) => { try { localStorage.setItem('maze-name', n); } catch (e) { /* 略過 */ } };
const inviteLink = (code) => location.origin + location.pathname + '#' + code;

function view(name) {
  $('mpMenu').hidden = name !== 'menu';
  $('mpRoom').hidden = name !== 'room';
}
function msg(t) { $('mpMsg').textContent = t || ''; }

function open(code) {
  $('startOv').hidden = true;
  $('mpOv').hidden = false;
  $('mpName').value = saved();
  if (code) $('mpCode').value = code;
  // 用邀請連結進來的人只需要加入，不顯示建立房間
  $('mpNewCode').hidden = $('mpCreate').hidden = !!code;
  view('menu');
  msg('');
}
function close() {
  $('mpOv').hidden = true;
  if (window.Game) window.Game.showStart();
}

let lastRoom = null;
let lastSig = '';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const mini = (text, fn, cls, disabled) => {
  const b = el('button', 'mini' + (cls ? ' ' + cls : ''), text);
  b.disabled = !!disabled;
  b.addEventListener('click', () => run(fn));
  return b;
};
const pname = (room, u) => String((room.players && room.players[u] && room.players[u].name) || '玩家');
const exOf = (room) => (room.ex == null ? EX_DEFAULT : Number(room.ex));

// 玩家一列：名字、標籤（主機／隊長／你）、右邊的動作按鈕
function playerRow(room, lay, u, me, acts) {
  const li = el('li', u === me ? 'me' : '');
  li.appendChild(el('span', 'nm', pname(room, u)));
  const tags = [];
  if (u === room.host) tags.push('主機');
  if (lay.ids.some((id) => lay.capt[id] === u)) tags.push('隊長');
  if (u === me) tags.push('你');
  if (tags.length) li.appendChild(el('em', '', tags.join('・')));
  if (acts && acts.length) { const d = el('div', 'acts'); acts.forEach((a) => d.appendChild(a)); li.appendChild(d); }
  return li;
}

// 隊伍畫面：每隊一區（成員、隊長）、未分隊、我收到的邀請
function renderTeams(room, lay, me, isHost) {
  const box = $('mpTeamBox');
  box.textContent = '';
  const inv = room.inv || {};
  const myT = lay.ids.find((id) => lay.members[id].includes(me)) || null;
  const capT = lay.ids.find((id) => lay.capt[id] === me) || null;
  const freeCap = lay.ids.find((id) => !lay.capt[id]);
  const clearInv = (t) => { const o = {}; for (const tg of Object.keys(inv)) if (inv[tg] && inv[tg][t]) o[`inv/${tg}/${t}`] = null; return o; };

  if (!myT) { // 我還沒有隊：列出收到的邀請
    const mine = inv[me] || {};
    for (const id of lay.ids) {
      if (!mine[id] || lay.capt[id] !== mine[id]) continue;
      const d = el('div', 'invb');
      d.appendChild(el('span', 'nm', `${teamInfo(id).name}隊長 ${pname(room, mine[id])} 邀請你加入`));
      const full = lay.members[id].length >= TEAM_MAX;
      d.appendChild(mini(full ? '已滿' : '加入', async () => {
        if (lastRoom && layout(lastRoom.players, lastRoom.teams, lastRoom.capt, lastRoom.tn).members[id].length >= TEAM_MAX) throw new Error('msg:這一隊已經滿了');
        await Net.acceptInvite(id, Object.keys(mine));
      }, '', full));
      box.appendChild(d);
    }
  }
  for (const id of lay.ids) {
    const info = teamInfo(id), mem = lay.members[id];
    const sec = el('div', 'tsec');
    const h = el('h3');
    const dot = el('span', 'dot'); dot.style.background = info.col;
    h.append(dot, info.name, el('small', '', `${mem.length} / ${TEAM_MAX} 人`));
    sec.appendChild(h);
    const ul = el('ul', 'plist');
    for (const u of mem) {
      const acts = [];
      if (isHost) {
        if (lay.capt[id] === u) acts.push(mini('取消隊長', () => Net.setRoom({ [`capt/${id}`]: null, [`teams/${u}`]: null, ...clearInv(id) }), 'alt'));
        else if (freeCap) acts.push(mini(`當${teamInfo(freeCap).name}隊長`, () => Net.setRoom({ [`capt/${freeCap}`]: u, [`teams/${u}`]: freeCap }), 'alt'));
      }
      if (u === me && lay.capt[id] !== me) acts.push(mini('離開隊伍', () => Net.leaveTeam(), 'alt'));
      ul.appendChild(playerRow(room, lay, u, me, acts));
    }
    if (!mem.length) { const li = el('li', '', '還沒有人'); li.style.color = 'var(--dim)'; ul.appendChild(li); }
    sec.appendChild(ul);
    box.appendChild(sec);
  }
  const sec = el('div', 'tsec');
  sec.appendChild(el('h3', '', `未分隊（${lay.unassigned.length}）`));
  const ul = el('ul', 'plist');
  for (const u of lay.unassigned) {
    const acts = [];
    if (capT) {
      const sent = inv[u] && inv[u][capT] === me;
      acts.push(sent ? mini('已邀請・取消', () => Net.cancelInvite(u, capT), 'alt') : mini('邀請', () => Net.invite(u, capT), '', lay.members[capT].length >= TEAM_MAX));
    }
    if (isHost && freeCap) acts.push(mini(`當${teamInfo(freeCap).name}隊長`, () => Net.setRoom({ [`capt/${freeCap}`]: u, [`teams/${u}`]: freeCap }), 'alt'));
    ul.appendChild(playerRow(room, lay, u, me, acts));
  }
  if (!lay.unassigned.length) { const li = el('li', '', '大家都分好隊了'); li.style.color = 'var(--dim)'; ul.appendChild(li); }
  sec.appendChild(ul);
  box.appendChild(sec);
}

function renderRoom(code, room) {
  const me = Net.myUid(), isHost = room.host === me;
  const tn = clampTn(room.tn), ex = exOf(room);
  const sig = JSON.stringify([room.host, room.state, room.level, room.players, tn, ex, room.teams, room.capt, room.inv, me]);
  if (sig === lastSig) return;
  lastSig = sig;
  $('mpRoomCode').textContent = code;
  showInvite(code);
  const lay = layout(room.players, room.teams, room.capt, tn);
  const list = sortPlayers(room.players);
  // 一個隊（合作）：單純的名單；多隊：分隊畫面
  const ul = $('mpList');
  ul.textContent = '';
  ul.hidden = tn > 1;
  if (tn === 1) for (const p of list) ul.appendChild(playerRow(room, lay, p.uid, me, null));
  $('mpTeamBox').hidden = tn === 1;
  if (tn > 1) renderTeams(room, lay, me, isHost);
  $('mpCount').textContent = `${list.length} / 12 人`;
  $('mpHostBox').hidden = !isHost;
  $('mpGuestNote').hidden = isHost;
  $('mpGuestNote').textContent = tn > 1 ? '分好隊後，由主機開始遊戲…' : '等主機開始遊戲…';
  const names = (window.Game && window.Game.levels) || [];
  $('mpLvInfo').textContent = names[room.level] ? `關卡：${names[room.level]}` : '';
  if (!isHost) return;
  // 主機：玩法（隊數）、補時、分隊工具、關卡
  const tnBox = $('mpTn');
  tnBox.textContent = '';
  [[1, '合作'], [2, '2 隊競賽'], [3, '3 隊競賽']].forEach(([n, t]) => {
    const b = el('button', n === tn ? 'on' : '', t);
    b.addEventListener('click', () => { if (n !== tn) run(() => Net.setRoom({ tn: n, teams: null, capt: null, inv: null })); });
    tnBox.appendChild(b);
  });
  $('mpExBox').hidden = tn === 1;
  $('mpTeamHost').hidden = tn === 1;
  const exBox = $('mpEx');
  exBox.textContent = '';
  EX_CHOICES.forEach((v) => {
    const b = el('button', v === ex ? 'on' : '', v === 0 ? '不限時' : String(v));
    b.addEventListener('click', () => run(() => Net.setRoom({ ex: v })));
    exBox.appendChild(b);
  });
  const lv = $('mpLv');
  lv.textContent = '';
  names.forEach((n, i) => {
    const b = el('button', i === room.level ? 'on' : '', String(i + 1));
    b.addEventListener('click', () => run(() => Net.setRoom({ level: i })));
    lv.appendChild(b);
  });
  const chk = checkStart(lay);
  $('mpStart').disabled = !chk.ok;
  $('mpStart').textContent = chk.ok ? '開始遊戲' : chk.msg;
}

let qrFor = '';
async function showInvite(code) {
  const url = inviteLink(code);
  $('mpLink').value = url;
  if (qrFor === url) return;
  qrFor = url;
  try {
    const { default: qrcode } = await import('./vendor/qrcode.mjs');
    const q = qrcode(0, 'M');
    q.addData(url);
    q.make();
    $('mpQr').src = q.createDataURL(4, 4);
  } catch (e) { $('mpQr').removeAttribute('src'); }
}

function endGame() {
  Net.stopHeartbeat();
  if (hostTimer) { clearInterval(hostTimer); hostTimer = null; }
  if (window.Game && window.Game.mpActive()) window.Game.mpEnd();
}

// ===== 遊戲中：隊伍、斷線接替、暫停、心跳 =====
let tracker = makeHbTracker(STALE_MS);
let gameT0 = 0, curRound = -1, prevMembers = null, hostTimer = null, lastHeavy = 0, lastEff = {};
let tn = 1, myTeam = 'a', ids = ['a'], ORD = { a: [] }, PS = {}, PRES = {};
let progFn = null, finalFor = -1, lastRaceSig = '';
const RC = { done: {}, firstAt: null, out: {}, prog: {}, progT: 0, ended: false };
const effOf = (room, me) => {
  const e = room.eff && room.eff[me];
  return dirLetters(e) || dirLetters(room.assign && room.assign[me]) || 'udlr';
};
const sub = (obj, order) => { const o = {}; for (const u of order) if (obj && obj[u] != null) o[u] = obj[u]; return o; };

// 主機：每個人輸入加總成「自己隊」與「其他隊」的力量（每次資料更新都做，很輕）
function hostInputs(room) {
  const g = window.Game, me = Net.myUid();
  if (!g.mpActive() || room.state !== 'playing') return;
  for (const id of ids) {
    const o = sumOthers(id === myTeam ? me : '', PRES[id] || {}, room.in, lastEff);
    if (id === myTeam) g.mpOthers(o.x, o.y); else g.mpTeamIn(id, o.x, o.y);
  }
}

// 主機：算出誰還在、誰接替誰、每隊要不要暫停；其他人只讀主機寫的 eff
function hostStep(room) {
  const g = window.Game, me = Net.myUid();
  if (!g.mpActive() || room.state !== 'playing' || !room.assign) return;
  const now = performance.now();
  tracker.update(room.hb, now, Object.keys(room.players || {}));
  const alive = tracker.alive(now);
  const grace = now - gameT0 < 8000; // 開局的前幾秒，別人的手機可能還沒開始送心跳
  const eff = {};
  for (const id of ids) {
    const order = ORD[id], present = {};
    for (const u of order) if (u === me || (room.players && room.players[u] && (alive[u] || grace))) present[u] = true;
    PRES[id] = present;
    Object.assign(eff, takeover(order, room.assign, present));
    // 暫停：這一隊少於一半人就等，最多 PAUSE_SEC 秒，之後不管人數直接繼續（人數回到一半以上才重置）
    const np = Object.keys(present).length, nt = order.length, st = PS[id];
    let left = 0;
    if (!needPause(nt, np)) { st.over = false; st.start = null; }
    else if (!st.over) {
      if (st.start === null) st.start = now;
      left = PAUSE_SEC - (now - st.start) / 1000;
      if (left <= 0) { st.over = true; st.start = null; left = 0; }
    }
    RC.out[id] = np === 0 && st.over; // 整隊都不在，等過了就當棄權
    if (id === myTeam) g.mpPause(left, np, nt); else g.mpTeamPause(id, left, np, nt);
  }
  lastEff = eff;
  const sig = JSON.stringify(eff);
  if (sig !== lastEffSig) { lastEffSig = sig; Net.setRoom({ eff }).catch(() => { lastEffSig = ''; }); }
  const mine = dirLetters(eff[me]) || 'udlr';
  g.mpSetDir(mine, dirText(mine));
  hostInputs(room);
  if (ORD[myTeam].length > 4) { // 每個人自己的出力（力量條每人一列用）；自己的由 index.html 補上
    const ord = ORD[myTeam].slice().sort();
    g.mpPf(ord.map((u) => { if (u === me || !PRES[myTeam][u]) return 0; const a = applyDir(eff[u], room.in && room.in[u]); return Math.min(1, Math.hypot(a.x, a.y)); }));
  }
  showNames(room, eff);
  raceTick(room, false);
}
let lastEffSig = '';

// 5 人以上：每人一列（名字＋箭頭）；順序用 uid 排序，所有手機一致（球的 pf 也依這個順序）
function showRows(room, eff) {
  const me = Net.myUid(), ord = ORD[myTeam].slice().sort();
  const rows = ord.map((u) => {
    const base = dirLetters(room.assign[u]), cur = eff ? dirLetters(eff[u]) : base;
    const name = u === me ? '你' : roster[u] || '玩家';
    if (!cur) return { n: name + '（離線）', a: dirArrows(base) };
    const extra = [...cur].some((c) => !base.includes(c));
    return { n: name + (extra ? '（接替）' : ''), a: dirArrows(cur) };
  });
  window.Game.mpRows(rows, ord.indexOf(me));
}

function showNames(room, eff) {
  if (ORD[myTeam].length > 4) { showRows(room, eff); return; }
  const names = ownerNames(roster, sub(room.assign, ORD[myTeam]), eff ? sub(eff, ORD[myTeam]) : null, Net.myUid());
  const sig = names.join('|');
  if (sig === namesSig) return;
  namesSig = sig;
  window.Game.mpNames(names);
}

// 所有人：有人加入／斷線時發出提示音與訊息
function memberCue(room) {
  const g = window.Game, me = Net.myUid();
  const cur = new Set(Object.keys(room.players || {}));
  for (const [u, p] of Object.entries(room.players || {})) if (p && p.name) roster[u] = p.name;
  if (prevMembers) {
    for (const u of cur) if (!prevMembers.has(u) && u !== me) { g.sfx('join', 1); g.toast(`${roster[u] || '玩家'} 回來了`); }
    for (const u of prevMembers) if (!cur.has(u) && u !== me) { g.sfx('join', -1); g.toast(`${roster[u] || '玩家'} 斷線了`); }
  }
  prevMembers = cur;
}

// ===== 比賽（多隊）：完成、補時倒數、排名 =====
const r3 = (v) => Math.round(v * 1000) / 1000;
function updateProg() {
  const st = window.Game.mpTeamStates();
  for (const id of ids) { const s = st[id]; RC.prog[id] = RC.done[id] ? 1 : s && progFn ? progFn(s.x, s.y, s.k) : RC.prog[id] || 0; }
}
function raceDoc(lf, un) {
  const rank = rankTeams(ids, RC.done, RC.prog), p = {}, d = {};
  for (const r of rank) { p[r.id] = r3(r.p); if (r.fin) d[r.id] = { t: r3(r.t), f: r.f, rk: r.rk }; }
  return { fa: RC.firstAt === null ? 0 : 1, un: un ? 1 : 0, lf: Math.ceil(lf), p, ...(Object.keys(d).length ? { d } : {}) };
}
// 主機：某隊到終點了（自己的隊與其他隊都會呼叫）
function teamDone(id, t, f) {
  if (tn < 2 || RC.done[id] || RC.ended) return;
  RC.done[id] = { t, f };
  if (RC.firstAt === null) RC.firstAt = performance.now();
  if (lastRoom) raceTick(lastRoom, true);
}
// 主機：每秒算進度、補時倒數，全部完成／時間到／其他隊都棄權就結束
function raceTick(room, force) {
  if (tn < 2 || RC.ended || !room || room.state !== 'playing') return;
  const now = performance.now();
  if (!force && now - RC.progT < 1000) return;
  RC.progT = now;
  updateProg();
  const ex = exOf(room), un = ex === 0;
  const lf = RC.firstAt !== null && !un ? Math.max(0, ex - (now - RC.firstAt) / 1000) : 0;
  const rest = ids.filter((id) => !RC.done[id]);
  if (!rest.length || (rest.length && rest.every((id) => RC.out[id])) || (RC.firstAt !== null && !un && lf <= 0)) { finishRace(); return; }
  Net.setRace(raceDoc(lf, un)).catch(() => {});
}
async function finishRace() {
  if (RC.ended || tn < 2) return;
  RC.ended = true;
  updateProg();
  const res = {};
  for (const r of rankTeams(ids, RC.done, RC.prog)) res[r.id] = { rk: r.rk, t: r.fin ? r3(r.t) : -1, f: r.f, p: r.fin ? 1 : r3(r.p) };
  try { await Net.setRoom({ state: 'ended', res, race: null }); } catch (e) { RC.ended = false; }
}

// 所有人：比賽進行中的畫面（補時橫幅、完成後的即時名次）
function liveRace(room) {
  const g = window.Game, me = Net.myUid();
  if (tn < 2 || room.state !== 'playing') return;
  const rc = room.race || {};
  const sig = JSON.stringify(rc);
  if (sig === lastRaceSig) return;
  lastRaceSig = sig;
  const done = {};
  for (const id of Object.keys(rc.d || {})) done[id] = { t: rc.d[id].t, f: rc.d[id].f };
  const rank = rankTeams(ids, done, rc.p || {});
  const rows = rankRows(rank, ORD, roster, myTeam, true);
  const left = rc.un ? '不限時' : `其他隊還有 ${rc.lf || 0} 秒`;
  const first = rank.find((r) => r.fin);
  const mine = rank.find((r) => r.id === myTeam);
  g.mpRace({
    banner: rc.fa ? `🏁 ${first ? teamInfo(first.id).name : '有隊伍'}完成了！${left}` : '',
    endBtn: room.host === me && !!rc.fa,
    title: mine && mine.fin ? `你們隊完成了！目前第 ${mine.rk} 名` : '',
    text: mine && mine.fin ? `用時 ${mine.t.toFixed(1)} 秒　掉洞 ${mine.f} 次　${left}` : '',
    rows
  });
}

// 所有人：比賽結束的名次
function showEnd(room) {
  const g = window.Game;
  if (tn < 2) { g.mpShowEnd(); return; }
  if (finalFor === curRound || !room.res) return;
  finalFor = curRound;
  const rank = Object.entries(room.res).map(([id, r]) => ({ id, rk: r.rk, fin: r.t >= 0, t: r.t, f: r.f, p: r.p })).sort((a, b) => a.rk - b.rk);
  const mine = rank.find((r) => r.id === myTeam);
  g.mpFinal({
    title: mine ? (mine.rk === 1 ? '🥇 你們隊贏了！' : `你們隊第 ${mine.rk} 名`) : '比賽結束',
    text: mine && mine.fin ? `用時 ${mine.t.toFixed(1)} 秒　掉洞 ${mine.f} 次` : '這次沒有跑完',
    rows: rankRows(rank, ORD, roster, myTeam, false)
  });
}

// 房主：重玩這關／下一關（用目前還在名單內的人重新分配方向，隊伍不變）
async function restart(level) {
  const room = lastRoom;
  if (!room) return;
  const lay = layout(room.players, room.teams, room.capt, room.tn);
  const chk = checkStart(lay);
  if (!chk.ok) throw new Error('msg:' + chk.msg + '，請先回大廳調整');
  const { assign } = assignByTeam(lay);
  await Net.setRoom({ state: 'playing', level, assign, rd: (room.rd || 0) + 1, in: null, balls: null, eff: null, hb: null, race: null, res: null });
}

let roster = {};
let namesSig = '';

function startGame(room, isHost) {
  const g = window.Game, me = Net.myUid();
  const fail = (e) => { /* 暫時失敗不中斷遊戲 */ };
  tn = clampTn(room.tn);
  ids = teamIds(tn);
  ORD = teamOrders(room.players, room.assign, room.teams, tn);
  myTeam = tn === 1 ? 'a' : (room.teams && room.teams[me]) || ids.find((id) => ORD[id].includes(me)) || 'a';
  if (!ORD[myTeam]) ORD[myTeam] = [];
  const tl = tn > 1 ? ids.map(teamInfo) : [];
  g.hooks.pub = isHost ? (snaps) => Net.setBalls(snaps).catch(fail) : null;
  g.hooks.input = isHost ? null : (x, y) => Net.sendInput(x, y).catch(fail);
  g.hooks.ended = () => Net.setRoom({ state: 'ended' }).catch(fail);
  g.hooks.teamDone = isHost ? teamDone : null;
  g.hooks.endRace = isHost ? () => finishRace() : null;
  g.hooks.toLobby = () => Net.setRoom({ state: 'lobby', in: null, balls: null, assign: null, eff: null, hb: null, race: null, res: null }).catch((e) => msg(errText(e)));
  const again = (fn) => () => { g.hooks.msg(''); fn().catch((e) => g.hooks.msg(errText(e))); };
  g.hooks.again = again(() => restart(room.level || 0));
  g.hooks.next = again(() => restart(((lastRoom && lastRoom.level) || 0) + 1 >= g.levels.length ? 0 : ((lastRoom && lastRoom.level) || 0) + 1));
  g.hooks.leave = async () => { endGame(); await Net.leaveRoom(); view('menu'); msg(''); g.showStart(); };
  g.hooks.msg = (t) => { const e = document.getElementById('winMsg'); if (e) e.textContent = t || ''; };
  curRound = room.rd || 0;
  roster = {};
  for (const [u, p] of Object.entries(room.players || {})) roster[u] = (p && p.name) || '';
  namesSig = '';
  const hp = hbParams(Object.keys(room.assign || {}).length);
  tracker = makeHbTracker(hp.staleMs);
  gameT0 = performance.now(); tracker.reset(); lastEffSig = ''; lastEff = {}; prevMembers = null; lastHeavy = 0; lastRaceSig = ''; finalFor = -1;
  PS = {}; PRES = {};
  ids.forEach((id) => { PS[id] = { start: null, over: false }; PRES[id] = {}; });
  Object.assign(RC, { done: {}, firstAt: null, out: {}, prog: {}, progT: 0, ended: false });
  $('mpOv').hidden = true;
  const letters = effOf(room, me);
  g.mpBegin({ host: isHost, level: room.level || 0, dir: letters, dirT: dirText(letters), apply: applyDir, res: resultList(ORD[myTeam], roster, room.assign), team: teamInfo(myTeam), teams: tl });
  progFn = tn > 1 ? makeProgress(g.levelMap()) : null;
  if (isHost) { if (hostTimer) clearInterval(hostTimer); hostTimer = setInterval(() => { if (lastRoom) hostStep(lastRoom); }, 1000); }
  else Net.startHeartbeat(hp.hbMs);
}

// 非主機：把自己隊的球、對手的球、分配交給遊戲畫面
function feed(room) {
  const g = window.Game, me = Net.myUid(), b = room.balls || {};
  if (b[myTeam]) g.mpRemote(b[myTeam]);
  if (tn > 1) { const gh = {}; for (const id of ids) if (id !== myTeam && b[id]) gh[id] = { x: b[id].x, y: b[id].y, s: b[id].s }; g.mpGhosts(gh); }
  const letters = effOf(room, me);
  g.mpSetDir(letters, dirText(letters));
  showNames(room, room.eff || null);
}

function onRoom(code, room) {
  const g = window.Game, me = Net.myUid();
  if (!room) {
    endGame();
    Net.leaveRoom();
    lastSig = '';
    $('mpOv').hidden = false;
    view('menu');
    msg('房間已關閉（主機離開了）');
    return;
  }
  lastRoom = room;
  const isHost = room.host === me;
  if (room.state === 'playing' && (!g.mpActive() || (room.rd || 0) !== curRound)) { if (g.mpActive()) endGame(); startGame(room, isHost); }
  else if (room.state === 'lobby' && g.mpActive()) { endGame(); $('mpOv').hidden = false; view('room'); lastSig = ''; }
  if (g.mpActive()) {
    if (room.state === 'ended') showEnd(room);
    memberCue(room);
    if (isHost) {
      hostInputs(room);
      const now = performance.now();
      if (now - lastHeavy >= 100) { lastHeavy = now; hostStep(room); }
    } else feed(room);
    liveRace(room);
  }
  if (room.state === 'lobby') renderRoom(code, room);
}

function enterRoom(code) {
  view('room');
  msg('');
  lastSig = '';
  Net.watchRoom((room) => onRoom(code, room));
}

async function run(fn) {
  if (busy) return;
  busy = true;
  msg('連線中…');
  try { await fn(); if ($('mpMsg').textContent === '連線中…') msg(''); } catch (e) { msg(errText(e)); } finally { busy = false; }
}

$('mpBtn').addEventListener('click', () => {
  // 先在點擊當下啟用陀螺儀（iOS 需要使用者手勢），再進大廳
  if (window.Game) { window.Game.enableGyro(); window.Game.askSound(() => open()); } else open();
});
$('mpBack').addEventListener('click', close);

// 進遊戲前一定先問過音效；邀請連結進來的人沒有按過起始畫面，這裡也順便在點擊當下啟用陀螺儀
const gate = (fn) => { const g = window.Game; if (g) { g.enableGyro(); g.askSound(fn); } else fn(); };

$('mpCreate').addEventListener('click', () => gate(() => {
  const name = $('mpName').value;
  const custom = $('mpNewCode').value;
  run(async () => {
    const code = await Net.createRoom(name, custom);
    saveName($('mpName').value.trim());
    enterRoom(code);
  });
}));

$('mpJoin').addEventListener('click', () => gate(() => {
  const name = $('mpName').value;
  const code = normCode($('mpCode').value);
  run(async () => {
    await Net.joinRoom(code, name);
    saveName($('mpName').value.trim());
    enterRoom(code);
  });
}));

for (const id of ['mpCode', 'mpNewCode']) $(id).addEventListener('input', (e) => { e.target.value = normCode(e.target.value).slice(0, 4); });

$('mpCopy').addEventListener('click', async () => {
  const url = $('mpLink').value;
  try { await navigator.clipboard.writeText(url); msg('已複製邀請連結'); }
  catch (e) { $('mpLink').select(); msg('請長按連結手動複製'); }
});

$('mpStart').addEventListener('click', () => run(async () => {
  const room = lastRoom;
  if (!room) return;
  const lay = layout(room.players, room.teams, room.capt, room.tn);
  const chk = checkStart(lay);
  if (!chk.ok) throw new Error('msg:' + chk.msg);
  const { assign } = assignByTeam(lay);
  await Net.setRoom({ state: 'playing', level: room.level || 0, assign, rd: (room.rd || 0) + 1, in: null, balls: null, eff: null, hb: null, race: null, res: null });
  msg('');
}));

// 主機的分隊工具
$('mpRandCap').addEventListener('click', () => run(async () => {
  const room = lastRoom;
  if (!room) return;
  const pc = pickCaptains(layout(room.players, room.teams, room.capt, room.tn));
  const o = {};
  for (const [t, u] of Object.entries(pc.capt)) o[`capt/${t}`] = u;
  for (const [u, t] of Object.entries(pc.teams)) o[`teams/${u}`] = t;
  if (!Object.keys(o).length) throw new Error('msg:沒有可以選的人（每隊都已經有隊長了）');
  await Net.setRoom(o);
}));
$('mpRandTeams').addEventListener('click', () => run(async () => {
  const room = lastRoom;
  if (!room) return;
  const out = randomSplit(layout(room.players, room.teams, room.capt, room.tn));
  if (!out) throw new Error('msg:放不下：每隊最多 ' + TEAM_MAX + ' 人');
  const o = {};
  for (const [u, t] of Object.entries(out)) o[`teams/${u}`] = t;
  if (!Object.keys(o).length) throw new Error('msg:大家都已經分好隊了');
  await Net.setRoom(o);
}));
$('mpResetTeams').addEventListener('click', () => run(() => Net.setRoom({ teams: null, capt: null, inv: null })));

$('mpLeave').addEventListener('click', async () => {
  await Net.leaveRoom();
  view('menu');
  msg('');
});

$('mpShare').addEventListener('click', async () => {
  const code = $('mpRoomCode').textContent;
  const url = inviteLink(code);
  try {
    if (navigator.share) { await navigator.share({ title: '一起扛的迷宮', text: `房間碼 ${code}`, url }); return; }
  } catch (e) { return; }
  try { await navigator.clipboard.writeText(url); msg('已複製邀請連結'); } catch (e) { msg(url); }
});

// 用邀請連結打開（網址 #ABCD）
const h = normCode(location.hash.slice(1));
if (CODE_RE.test(h)) {
  history.replaceState(null, '', location.pathname + location.search);
  open(h);
}

window.Lobby = { open, close };
