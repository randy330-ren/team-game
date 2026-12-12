// 大廳畫面：建立／加入房間、玩家名單。所有文字一律用 textContent，不用 innerHTML。
import { sortPlayers, normCode, CODE_RE } from './room-utils.js';
import * as Net from './net.js';
import { assignDirs, applyDir, sumOthers, ownerNames, MAX_PLAY, dirLetters, dirText, takeover, needPause, makeHbTracker, resultList, dirArrows, PAUSE_SEC, STALE_MS } from './game-utils.js';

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

function renderRoom(code, room) {
  const me = Net.myUid();
  const sig = JSON.stringify([room.host, room.state, room.level, room.players]);
  if (sig === lastSig) return;
  lastSig = sig;
  $('mpRoomCode').textContent = code;
  showInvite(code);
  const ul = $('mpList');
  ul.textContent = '';
  const list = sortPlayers(room.players);
  for (const p of list) {
    const li = document.createElement('li');
    const n = document.createElement('span');
    n.textContent = p.name;
    li.appendChild(n);
    const tags = [];
    if (p.uid === room.host) tags.push('主機');
    if (p.uid === me) tags.push('你');
    if (tags.length) {
      const t = document.createElement('em');
      t.textContent = tags.join('・');
      li.appendChild(t);
    }
    ul.appendChild(li);
  }
  $('mpCount').textContent = `${list.length} / 12 人`;
  $('mpHostBox').hidden = room.host !== me;
  $('mpGuestNote').hidden = room.host === me;
  const names = (window.Game && window.Game.levels) || [];
  $('mpLvInfo').textContent = names[room.level] ? `關卡：${names[room.level]}` : '';
  const lv = $('mpLv');
  lv.textContent = '';
  names.forEach((n, i) => {
    const b = document.createElement('button');
    b.textContent = String(i + 1);
    if (i === room.level) b.className = 'on';
    b.addEventListener('click', () => run(() => Net.setRoom({ level: i })));
    lv.appendChild(b);
  });
  const over = list.length > MAX_PLAYERS_PLAY;
  $('mpStart').disabled = over;
  $('mpStart').textContent = over ? `最多 ${MAX_PLAYERS_PLAY} 人可開始（目前 ${list.length} 人）` : '開始遊戲';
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

// ===== 遊戲中：斷線接替、暫停、心跳 =====
const tracker = makeHbTracker(STALE_MS);
let gameT0 = 0, curRound = -1, baseOrder = [], prevMembers = null, lastEffSig = '', pauseStart = null, pauseOver = false, hostTimer = null;
const effOf = (room, me) => {
  const e = room.eff && room.eff[me];
  return dirLetters(e) || dirLetters(room.assign && room.assign[me]) || 'udlr';
};

// 主機：算出誰還在、誰接替誰、要不要暫停；其他人只讀主機寫的 eff
function hostStep(room) {
  const g = window.Game, me = Net.myUid();
  if (!g.mpActive() || room.state !== 'playing' || !room.assign) return;
  const now = performance.now();
  tracker.update(room.hb, now, Object.keys(room.players || {}));
  const alive = tracker.alive(now), present = {};
  const grace = now - gameT0 < 8000; // 開局的前幾秒，別人的手機可能還沒開始送心跳
  for (const u of baseOrder) if (u === me || (room.players && room.players[u] && (alive[u] || grace))) present[u] = true;
  const eff = takeover(baseOrder, room.assign, present);
  const sig = JSON.stringify(eff);
  if (sig !== lastEffSig) { lastEffSig = sig; Net.setRoom({ eff }).catch(() => { lastEffSig = ''; }); }
  // 暫停：少於一半人就等，最多 PAUSE_SEC 秒，之後不管人數直接繼續（人數回到一半以上才重置）
  const np = Object.keys(present).length, nt = baseOrder.length;
  if (!needPause(nt, np)) { pauseOver = false; pauseStart = null; g.mpPause(0, np, nt); }
  else if (!pauseOver) {
    if (pauseStart === null) pauseStart = now;
    const left = PAUSE_SEC - (now - pauseStart) / 1000;
    if (left <= 0) { pauseOver = true; pauseStart = null; g.mpPause(0, np, nt); }
    else g.mpPause(left, np, nt);
  } else g.mpPause(0, np, nt);
  const mine = dirLetters(eff[me]) || 'udlr';
  g.mpSetDir(mine, dirText(mine));
  const o = sumOthers(me, present, room.in, eff);
  g.mpOthers(o.x, o.y);
  if (nt > 4) { // 每個人自己的出力（力量條每人一列用）；自己的由 index.html 補上
    const ord = Object.keys(room.assign).sort();
    g.mpPf(ord.map((u) => { if (u === me || !present[u]) return 0; const a = applyDir(eff[u], room.in && room.in[u]); return Math.min(1, Math.hypot(a.x, a.y)); }));
  }
  showNames(room, eff);
}

// 5 人以上：每人一列（名字＋箭頭）；順序用 uid 排序，所有手機一致（球的 pf 也依這個順序）
function showRows(room, eff) {
  const me = Net.myUid(), ord = Object.keys(room.assign || {}).sort();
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
  if (Object.keys(room.assign || {}).length > 4) { showRows(room, eff); return; }
  const names = ownerNames(roster, room.assign, eff, Net.myUid());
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

// 房主：重玩這關／下一關（用目前還在名單內的人重新分配方向）
async function restart(level) {
  const room = lastRoom;
  if (!room) return;
  const list = sortPlayers(room.players);
  if (list.length > MAX_PLAY) throw new Error('too_many');
  const codes = assignDirs(list.length);
  const assign = {};
  list.forEach((p, i) => { assign[p.uid] = codes[i]; });
  await Net.setRoom({ state: 'playing', level, assign, rd: (room.rd || 0) + 1, in: null, ball: null, eff: null, hb: null });
}

let roster = {};
let namesSig = '';

function startGame(room, isHost) {
  const g = window.Game, me = Net.myUid();
  const fail = (e) => { /* 暫時失敗不中斷遊戲 */ };
  g.hooks.pub = isHost ? (s) => Net.setBall(s).catch(fail) : null;
  g.hooks.input = isHost ? null : (x, y) => Net.sendInput(x, y).catch(fail);
  g.hooks.ended = () => Net.setRoom({ state: 'ended' }).catch(fail);
  g.hooks.toLobby = () => Net.setRoom({ state: 'lobby', in: null, ball: null, assign: null, eff: null, hb: null }).catch((e) => msg(errText(e)));
  const again = (fn) => () => { g.hooks.msg(''); fn().catch((e) => g.hooks.msg(errText(e))); };
  g.hooks.again = again(() => restart(room.level || 0));
  g.hooks.next = again(() => restart(((lastRoom && lastRoom.level) || 0) + 1 >= g.levels.length ? 0 : ((lastRoom && lastRoom.level) || 0) + 1));
  g.hooks.leave = async () => { endGame(); await Net.leaveRoom(); view('menu'); msg(''); g.showStart(); };
  g.hooks.msg = (t) => { const e = document.getElementById('winMsg'); if (e) e.textContent = t || ''; };
  curRound = room.rd || 0;
  roster = {};
  for (const [u, p] of Object.entries(room.players || {})) roster[u] = (p && p.name) || '';
  // 開局順序（先加入的排前面）：接替時同數量的人依這個順序決定
  baseOrder = sortPlayers(room.players).map((p) => p.uid).filter((u) => room.assign && room.assign[u]);
  for (const u of Object.keys(room.assign || {})) if (!baseOrder.includes(u)) baseOrder.push(u);
  namesSig = '';
  gameT0 = performance.now(); tracker.reset(); lastEffSig = ''; pauseStart = null; pauseOver = false; prevMembers = null;
  $('mpOv').hidden = true;
  const letters = effOf(room, me);
  g.mpBegin({ host: isHost, level: room.level || 0, dir: letters, dirT: dirText(letters), apply: applyDir, res: resultList(baseOrder, roster, room.assign) });
  if (isHost) { if (hostTimer) clearInterval(hostTimer); hostTimer = setInterval(() => { if (lastRoom) hostStep(lastRoom); }, 1000); }
  else Net.startHeartbeat();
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
  if (g.mpActive() && !isHost && room.ball) g.mpRemote(room.ball);
  if (room.state === 'playing' && (!g.mpActive() || (room.rd || 0) !== curRound)) { if (g.mpActive()) endGame(); startGame(room, isHost); }
  else if (room.state === 'lobby' && g.mpActive()) { endGame(); $('mpOv').hidden = false; view('room'); lastSig = ''; }
  else if (room.state === 'ended' && g.mpActive()) g.mpShowEnd();
  if (g.mpActive()) {
    memberCue(room);
    if (isHost) hostStep(room);
    else {
      const letters = effOf(room, me);
      g.mpSetDir(letters, dirText(letters));
      showNames(room, room.eff || null);
      if (room.ball) g.mpRemote(room.ball); // 剛開始的第一筆
    }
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
  const list = sortPlayers(room.players);
  if (list.length > MAX_PLAY) throw new Error('too_many');
  const codes = assignDirs(list.length);
  const assign = {};
  list.forEach((p, i) => { assign[p.uid] = codes[i]; });
  await Net.setRoom({ state: 'playing', level: room.level || 0, assign, rd: (room.rd || 0) + 1, in: null, ball: null, eff: null, hb: null });
  msg('');
}));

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
