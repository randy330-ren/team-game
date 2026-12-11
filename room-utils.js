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
