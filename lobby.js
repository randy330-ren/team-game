// 大廳畫面：建立／加入房間、玩家名單。所有文字一律用 textContent，不用 innerHTML。
import { sortPlayers, normCode, CODE_RE } from './room-utils.js';
import * as Net from './net.js';
import { assignDirs, applyDir, sumOthers, ownerNames, MAX_PLAY } from './game-utils.js';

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

function endGame() { if (window.Game && window.Game.mpActive()) window.Game.mpEnd(); }

let roster = {};
let namesSig = '';
function updateNames(room) {
  const names = ownerNames(roster, room.assign, room.players, Net.myUid());
  const sig = names.join('|');
  if (sig === namesSig) return;
  namesSig = sig;
  window.Game.mpNames(names);
}

function startGame(room, isHost) {
  const g = window.Game, me = Net.myUid();
  const dir = (room.assign && room.assign[me]) || 'all';
  const fail = (e) => { /* 暫時失敗不中斷遊戲 */ };
  g.hooks.pub = isHost ? (s) => Net.setBall(s).catch(fail) : null;
  g.hooks.input = isHost ? null : (x, y) => Net.sendInput(x, y).catch(fail);
  g.hooks.ended = () => Net.setRoom({ state: 'ended' }).catch(fail);
  g.hooks.toLobby = () => Net.setRoom({ state: 'lobby', in: null, ball: null, assign: null }).catch((e) => msg(errText(e)));
  g.hooks.leave = async () => { endGame(); await Net.leaveRoom(); view('menu'); msg(''); g.showStart(); };
  roster = {};
  for (const [u, p] of Object.entries(room.players || {})) roster[u] = (p && p.name) || '';
  namesSig = '';
  $('mpOv').hidden = true;
  g.mpBegin({ host: isHost, level: room.level || 0, dir, apply: applyDir });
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
  if (room.state === 'playing' && !g.mpActive()) startGame(room, isHost);
  else if (room.state === 'lobby' && g.mpActive()) { endGame(); $('mpOv').hidden = false; view('room'); lastSig = ''; }
  else if (room.state === 'ended' && g.mpActive()) g.mpShowEnd();
  if (g.mpActive()) {
    updateNames(room);
    if (isHost) { const o = sumOthers(me, room.players, room.in, room.assign); g.mpOthers(o.x, o.y); }
    else if (room.ball) g.mpRemote(room.ball); // 剛開始的第一筆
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
  if (window.Game) window.Game.enableGyro();
  open();
});
$('mpBack').addEventListener('click', close);

$('mpCreate').addEventListener('click', () => {
  const name = $('mpName').value;
  const custom = $('mpNewCode').value;
  run(async () => {
    const code = await Net.createRoom(name, custom);
    saveName($('mpName').value.trim());
    enterRoom(code);
  });
});

$('mpJoin').addEventListener('click', () => {
  const name = $('mpName').value;
  const code = normCode($('mpCode').value);
  run(async () => {
    await Net.joinRoom(code, name);
    saveName($('mpName').value.trim());
    enterRoom(code);
  });
});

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
  await Net.setRoom({ state: 'playing', level: room.level || 0, assign, in: null, ball: null });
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
