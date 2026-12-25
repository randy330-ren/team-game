// 方向分配與力量合成（純邏輯，可在 node 測試）
export const MAX_PLAY = 8; // 最多 8 人一起玩（5 人起出現斜向）
export const DIR_CODES = ['all', 'y', 'x', 'up', 'down', 'left', 'right', 'upright', 'downleft', 'upleft', 'downright'];

// 依人數回傳每位玩家的方向代號（順序＝玩家加入順序）
export function assignDirs(n) {
  if (n <= 1) return ['all'];
  if (n === 2) return ['y', 'x'];
  if (n === 3) return ['up', 'down', 'x'];
  if (n === 4) return ['up', 'down', 'left', 'right'];
  // 5～8 人：上下左右先到齊，再成對補斜向（右上＋左下、左上＋右下）
  if (n <= MAX_PLAY) return ['up', 'down', 'left', 'right', 'upright', 'downleft', 'upleft', 'downright'].slice(0, n);
  throw new Error('too_many');
}

const c1 = (v) => Math.max(-1, Math.min(1, Number.isFinite(v) ? v : 0));

// 方向代號 → 方向字母（u 上、d 下、l 左、r 右）；已經是字母組合就直接用
// 方向字母：u 上、d 下、l 左、r 右、A 右上、B 左下、C 左上、D 右下
export const DIR_LETTERS = { all: 'udlr', y: 'ud', x: 'lr', up: 'u', down: 'd', left: 'l', right: 'r', upright: 'A', downleft: 'B', upleft: 'C', downright: 'D' };
export function dirLetters(code) {
  if (typeof code !== 'string') return '';
  if (DIR_LETTERS[code]) return DIR_LETTERS[code];
  return /^[udlrABCD]{1,8}$/.test(code) ? code : '';
}
const NAME = { u: '上', d: '下', l: '左', r: '右', A: '右上', B: '左下', C: '左上', D: '右下' };
const ARROW = { u: '↑', d: '↓', l: '←', r: '→', A: '↗', B: '↙', C: '↖', D: '↘' };
const ORDER = 'udlrABCD'.split('');
const hasAll4 = (L) => 'udlr'.split('').every((c) => L.includes(c));
// 方向字母 → 畫面文字（udlr＝全部方向、ud＝上＋下…）
export function dirText(letters) {
  const L = dirLetters(letters);
  if (hasAll4(L)) return '全部方向';
  return ORDER.filter((c) => L.includes(c)).map((c) => NAME[c]).join('＋') || '無';
}
// 方向字母 → 箭頭（力量條用）；四個方向都有＝✥
export function dirArrows(letters) {
  const L = dirLetters(letters);
  if (hasAll4(L)) return '✥';
  return ORDER.filter((c) => L.includes(c)).map((c) => ARROW[c]).join('') || '—';
}

const DIAG = { A: [1, -1], B: [-1, 1], C: [-1, -1], D: [1, 1] };

// 只保留這位玩家負責的方向（畫面座標：y 負＝上、x 負＝左）；code 可以是代號或字母組合
export function applyDir(code, v) {
  const L = dirLetters(code);
  const x = c1(v && v.x), y = c1(v && v.y);
  if (hasAll4(L)) return { x, y };
  const ax = L.includes('l') && L.includes('r') ? x : L.includes('l') ? Math.min(0, x) : L.includes('r') ? Math.max(0, x) : 0;
  const ay = L.includes('u') && L.includes('d') ? y : L.includes('u') ? Math.min(0, y) : L.includes('d') ? Math.max(0, y) : 0;
  // 斜向：只取傾斜量投影到那條斜線的分量並放大 √2，所以朝斜向正前方傾斜一個軸的力道＝一個上下左右的人
  let dx = 0, dy = 0;
  for (const c of 'ABCD') {
    if (!L.includes(c)) continue;
    const [ux, uy] = DIAG[c], p = Math.max(0, (x * ux + y * uy) / Math.SQRT2);
    dx += p * ux; dy += p * uy;
  }
  return { x: c1(ax + dx), y: c1(ay + dy) };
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

// 回傳上、下、左、右各自的負責人文字（名字；自己「你」；替別人接手的加（接替）；沒人負責回 '—'）
// base＝開局的分配、eff＝目前實際分配（含接替）；eff 沒給就用 base
export function ownerNames(roster, base, eff, me) {
  const cur = eff || base || {};
  return ['u', 'd', 'l', 'r'].map((L) => {
    const names = Object.keys(cur)
      .filter((u) => dirLetters(cur[u]).includes(L))
      .map((u) => {
        const n = u === me ? '你' : String((roster && roster[u]) || '玩家');
        const mine = base && base[u] ? dirLetters(base[u]).includes(L) : true;
        return n + (mine ? '' : '（接替）');
      });
    return names.length ? names.join('、') : '—';
  });
}

// ===== 斷線接替、暫停、心跳 =====
export const PAUSE_SEC = 60;   // 人數不足時最多等幾秒
export const STALE_MS = 6000;  // 心跳多久沒變就當作離線
export const HB_MS = 2000;     // 心跳間隔
// 人多時放寬心跳，降低寫入量與誤判（9 人以上）
export function hbParams(n) { return n > 8 ? { hbMs: 3000, staleMs: 8000 } : { hbMs: HB_MS, staleMs: STALE_MS }; }
const OPP = { u: 'd', d: 'u', l: 'r', r: 'l', A: 'B', B: 'A', C: 'D', D: 'C' };

// 還在的人接手沒人負責的方向。order＝開局的玩家順序、base＝開局分配、present＝{uid:true}
// 規則：優先給「負責相反方向」的人（上下或左右同一軸最好控制），但不能比最少方向的人多；否則給方向最少的人，同數量給先加入的
// 回傳 {uid: 方向字母}（只含還在的人）；沒有人在回 {}
export function takeover(order, base, present) {
  const pres = (order || []).filter((u) => present && present[u] && base && base[u]);
  if (!pres.length) return {};
  const hold = {};
  pres.forEach((u) => { hold[u] = dirLetters(base[u]).split(''); });
  const orphan = [];
  for (const u of order) if (base[u] && !(present && present[u])) orphan.push(...dirLetters(base[u]).split(''));
  orphan.sort((a, b) => 'udlrABCD'.indexOf(a) - 'udlrABCD'.indexOf(b));
  for (const L of orphan) {
    const min = Math.min(...pres.map((u) => hold[u].length));
    const pick = pres.find((u) => hold[u].includes(OPP[L]) && hold[u].length <= min) || pres.find((u) => hold[u].length === min);
    hold[pick].push(L);
  }
  const out = {};
  for (const u of pres) out[u] = ORDER.filter((c) => hold[u].includes(c)).join('');
  return out;
}

// 還在的人少於原本的一半就暫停
export function needPause(total, present) {
  return total > 0 && present * 2 < total;
}

// 主機端的心跳追蹤：只看「值有沒有變」，不比較兩支手機的時鐘
export function makeHbTracker(staleMs = STALE_MS) {
  const m = {};
  return {
    update(hb, now, uids) {
      for (const u of uids || []) {
        const v = hb ? hb[u] : undefined, r = m[u];
        if (!r) m[u] = { v, t: now };
        else if (r.v !== v) { r.v = v; r.t = now; }
      }
    },
    alive(now) {
      const o = {};
      for (const u of Object.keys(m)) o[u] = now - m[u].t <= staleMs;
      return o;
    },
    reset() { for (const k of Object.keys(m)) delete m[k]; }
  };
}

// 結算畫面用：依開局順序列出每個人負責的方向（名字來自名單，缺的顯示「玩家」）
export function resultList(order, roster, base) {
  const seen = new Set();
  const list = [...(order || []), ...Object.keys(base || {}).sort()].filter((u) => base && base[u] && !seen.has(u) && seen.add(u));
  return list.map((u) => ({ n: String((roster && roster[u]) || '玩家'), d: dirText(base[u]) }));
}
