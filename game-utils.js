// 方向分配與力量合成（純邏輯，可在 node 測試）
export const MAX_PLAY = 4; // 這一版最多 4 人一起玩（5 人以上的斜向之後再做）
export const DIR_CODES = ['all', 'y', 'x', 'up', 'down', 'left', 'right'];

// 依人數回傳每位玩家的方向代號（順序＝玩家加入順序）
export function assignDirs(n) {
  if (n <= 1) return ['all'];
  if (n === 2) return ['y', 'x'];
  if (n === 3) return ['up', 'down', 'x'];
  if (n === 4) return ['up', 'down', 'left', 'right'];
  throw new Error('too_many');
}

const c1 = (v) => Math.max(-1, Math.min(1, Number.isFinite(v) ? v : 0));

// 只保留這位玩家負責的方向（畫面座標：y 負＝上、x 負＝左）
export function applyDir(code, v) {
  const x = c1(v && v.x), y = c1(v && v.y);
  switch (code) {
    case 'y': return { x: 0, y };
    case 'x': return { x, y: 0 };
    case 'up': return { x: 0, y: Math.min(0, y) };
    case 'down': return { x: 0, y: Math.max(0, y) };
    case 'left': return { x: Math.min(0, x), y: 0 };
    case 'right': return { x: Math.max(0, x), y: 0 };
    case 'all': return { x, y };
    default: return { x: 0, y: 0 };
  }
}

// 把其他玩家的輸入依分配加總（只算還在名單內的人，排除自己）
export function sumOthers(me, players, inputs, assign) {
  let x = 0, y = 0;
  for (const uid of Object.keys(players || {})) {
    if (uid === me || !inputs || !inputs[uid]) continue;
    const a = applyDir(assign && assign[uid], inputs[uid]);
    x += a.x; y += a.y;
  }
  return { x: c1(x), y: c1(y) };
}

const OWN = [['all', 'y', 'up'], ['all', 'y', 'down'], ['all', 'x', 'left'], ['all', 'x', 'right']]; // 上、下、左、右

// 回傳 4 個方向各自的負責人文字（名字；自己加（你）；已離開的加（離線）；沒人負責回 '—'）
export function ownerNames(roster, assign, present, me) {
  return OWN.map((codes) => {
    const names = Object.keys(assign || {})
      .filter((u) => codes.includes(assign[u]))
      .map((u) => {
        const n = u === me ? '你' : String((roster && roster[u]) || '玩家');
        return n + (u === me ? '' : present && present[u] ? '' : '（離線）');
      });
    return names.length ? names.join('、') : '—';
  });
}
