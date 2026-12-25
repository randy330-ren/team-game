// 房間相關的純邏輯（不碰 Firebase，可以在 node 直接測試）
export const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 拿掉容易看錯的 0 O 1 I
export const CODE_RE = /^[A-HJ-NP-Z2-9]{4}$/;
export const MAX_PLAYERS = 12;
export const NAME_MAX = 12; // 以 UTF-16 長度計，和資料庫規則的 length 一致

export function makeCode(rand = Math.random) {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)];
  return s;
}

export function normCode(s) {
  return String(s || '').trim().toUpperCase();
}

// 去掉控制字元、合併空白、截到上限（不切斷表情符號的代理對）
export function cleanName(s) {
  const t = String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  let out = '';
  for (const ch of t) {
    if (out.length + ch.length > NAME_MAX) break;
    out += ch;
  }
  return out.trim();
}

// 玩家物件 → 依加入時間排序的陣列（時間相同用 uid 排，所以每支手機看到的順序一樣）
export function sortPlayers(players) {
  return Object.entries(players || {})
    .map(([uid, p]) => ({ uid, name: String((p && p.name) || ''), joinedAt: Number((p && p.joinedAt) || 0) }))
    .sort((a, b) => a.joinedAt - b.joinedAt || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
}

// 把「每個欄位各自的監聽」組回一份房間資料。所有欄位都收到第一筆後才開始發出；
// 同一個時間點內的多個變動只發一次（多欄位一起更新時，不會看到一半的資料）。
// 沒有 host 欄位＝房間不存在（或被主機關掉），發出 null。
export function makeAssembler(keys, emit, defer = (f) => queueMicrotask(f)) {
  const parts = {}, loaded = new Set();
  let pending = false, dead = false;
  const flush = () => {
    pending = false;
    if (dead || loaded.size < keys.length) return;
    emit(parts.host == null ? null : { ...parts });
  };
  return {
    set(key, val) {
      if (dead) return;
      if (val == null) delete parts[key]; else parts[key] = val;
      loaded.add(key);
      if (!pending) { pending = true; defer(flush); }
    },
    stop() { dead = true; }
  };
}
