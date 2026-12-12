// Firebase Realtime Database 連線層：匿名登入、建立／加入／離開房間
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getDatabase, ref, get, set, update, remove, onValue, onDisconnect, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';
import { firebaseConfig } from './firebase-config.js';
import { makeCode, normCode, cleanName, CODE_RE, MAX_PLAYERS } from './room-utils.js';
import { HB_MS } from './game-utils.js';

let app, auth, db, uid = null;
let cur = null; // { code, isHost, unsub, unConn }

export function myUid() { return uid; }
export function current() { return cur && { code: cur.code, isHost: cur.isHost }; }

export async function connect() {
  if (uid) return uid;
  app = app || initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getDatabase(app);
  uid = await new Promise((resolve, reject) => {
    const off = onAuthStateChanged(auth, (u) => { if (u) { off(); resolve(u.uid); } }, reject);
    signInAnonymously(auth).catch(reject);
  });
  return uid;
}

const roomRef = (code) => ref(db, `rooms/${code}`);
const meRef = (code) => ref(db, `rooms/${code}/players/${uid}`);

// 重新連線後，非主機玩家把自己補回名單（onDisconnect 在斷線時會把自己移除）
function keepAlive(code, name, isHost) {
  const unConn = onValue(ref(db, '.info/connected'), async (s) => {
    if (!s.val() || !cur || cur.code !== code) return;
    try {
      if (isHost) {
        await onDisconnect(roomRef(code)).remove();
      } else {
        await onDisconnect(meRef(code)).remove();
        const snap = await get(meRef(code));
        if (!snap.exists()) {
          // 大廳可補回；遊戲中只有開局名單內的人（assign 有他）能回來原位
          const room = await get(roomRef(code));
          const r = room.exists() ? room.val() : null;
          if (r && (r.state === 'lobby' || (r.assign && r.assign[uid]))) await set(meRef(code), { name, joinedAt: serverTimestamp() });
        }
      }
    } catch (e) { /* 下次連線再試 */ }
  });
  return unConn;
}

// custom：自訂房間碼（留空＝系統隨機）
export async function createRoom(rawName, custom = '') {
  await connect();
  const name = cleanName(rawName);
  if (!name) throw new Error('bad_name');
  const want = normCode(custom);
  if (want && !CODE_RE.test(want)) throw new Error('bad_code');
  await leaveRoom();
  for (let i = 0; i < (want ? 1 : 8); i++) {
    const code = want || makeCode();
    if ((await get(roomRef(code))).exists()) { if (want) throw new Error('code_taken'); continue; }
    try {
      await set(roomRef(code), {
        host: uid, state: 'lobby', level: 0, createdAt: serverTimestamp(),
        players: { [uid]: { name, joinedAt: serverTimestamp() } }
      });
    } catch (e) {
      if (want) throw new Error('code_taken'); // 剛好被別人搶先建立
      throw e;
    }
    await onDisconnect(roomRef(code)).remove();
    cur = { code, isHost: true, name };
    cur.unConn = keepAlive(code, name, true);
    return code;
  }
  throw new Error('no_code');
}

export async function joinRoom(rawCode, rawName) {
  await connect();
  const code = normCode(rawCode);
  const name = cleanName(rawName);
  if (!CODE_RE.test(code)) throw new Error('bad_code');
  if (!name) throw new Error('bad_name');
  await leaveRoom();
  const snap = await get(roomRef(code));
  if (!snap.exists()) throw new Error('no_room');
  const r = snap.val();
  if (r.state !== 'lobby' && !(r.players && r.players[uid]) && !(r.assign && r.assign[uid])) throw new Error('started');
  if (Object.keys(r.players || {}).length >= MAX_PLAYERS && !(r.players && r.players[uid])) throw new Error('full');
  await set(meRef(code), { name, joinedAt: serverTimestamp() });
  await onDisconnect(meRef(code)).remove();
  cur = { code, isHost: r.host === uid, name };
  cur.unConn = keepAlive(code, name, cur.isHost);
  return code;
}

// cb(room | null)；房間被刪除（主機離開）時收到 null
export function watchRoom(cb) {
  if (!cur) return () => {};
  if (cur.unsub) cur.unsub();
  cur.unsub = onValue(roomRef(cur.code), (s) => cb(s.exists() ? s.val() : null), () => cb(null));
  return () => { if (cur && cur.unsub) { cur.unsub(); cur.unsub = null; } };
}

// 主機：一次改多個欄位（狀態、關卡、分配…）
export function setRoom(obj) { return cur ? update(roomRef(cur.code), obj) : Promise.resolve(); }
// 玩家：送出自己的輸入（-1～1）
export function sendInput(x, y) { return cur ? set(ref(db, `rooms/${cur.code}/in/${uid}`), { x, y }) : Promise.resolve(); }
// 主機：廣播球的狀態
export function setBall(snap) { return cur ? set(ref(db, `rooms/${cur.code}/ball`), snap) : Promise.resolve(); }

// 心跳：遊戲中每 2 秒寫一次自己的時間，主機看「值有沒有在變」判斷誰斷線（不需要時鐘一致）
export function startHeartbeat() {
  if (!cur || cur.isHost || cur.hb) return;
  const code = cur.code;
  const beat = () => { if (cur && cur.code === code) set(ref(db, `rooms/${code}/hb/${uid}`), Date.now()).catch(() => {}); };
  beat();
  cur.hb = setInterval(beat, HB_MS);
}
export function stopHeartbeat() {
  if (cur && cur.hb) { clearInterval(cur.hb); cur.hb = null; }
}

export async function leaveRoom() {
  if (!cur) return;
  const c = cur;
  stopHeartbeat();
  cur = null;
  if (c.unsub) c.unsub();
  if (c.unConn) c.unConn();
  try {
    if (!c.isHost) { await remove(ref(db, `rooms/${c.code}/in/${uid}`)).catch(() => {}); await remove(ref(db, `rooms/${c.code}/hb/${uid}`)).catch(() => {}); }
    if (c.isHost) { await onDisconnect(roomRef(c.code)).cancel(); await remove(roomRef(c.code)); }
    else { await onDisconnect(meRef(c.code)).cancel(); await remove(meRef(c.code)); }
  } catch (e) { /* 離線時由 onDisconnect 處理 */ }
}
