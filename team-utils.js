// 多隊伍的純邏輯（不碰 Firebase 與畫面，可以在 node 直接測試）
import { assignDirs, MAX_PLAY } from './game-utils.js';
import { sortPlayers } from './room-utils.js';

export const TEAMS = [
  { id: 'a', name: '紅隊', col: '#e2553c' },
  { id: 'b', name: '藍隊', col: '#4a90d9' },
  { id: 'c', name: '綠隊', col: '#4fae6a' }
];
export const MAX_TEAMS = TEAMS.length;
export const TEAM_MAX = 4;      // 多隊時每隊最多 4 人
export const EX_CHOICES = [30, 60, 90, 120, 0]; // 第一隊完成後其他隊的補時（秒），0＝不限時
export const EX_DEFAULT = 60;

export const clampTn = (n) => { n = Math.floor(Number(n)); return n >= 2 && n <= MAX_TEAMS ? n : 1; };
export const teamIds = (tn) => TEAMS.slice(0, clampTn(tn)).map((t) => t.id);
export const teamInfo = (id) => TEAMS.find((t) => t.id === id) || TEAMS[0];

// 整理大廳的隊伍狀況：只看還在名單內的人，過期的隊伍欄位、隊長都忽略
// 回傳 { tn, ids, members:{id:[uid…]}, unassigned:[uid…], capt:{id:uid|null}, n }
export function layout(players, teams, capt, tn) {
  const list = sortPlayers(players).map((p) => p.uid);
  const T = clampTn(tn), ids = teamIds(T);
  const members = {}, cap = {};
  ids.forEach((id) => { members[id] = []; cap[id] = null; });
  const unassigned = [];
  for (const u of list) {
    if (T === 1) { members.a.push(u); continue; }
    const t = teams && teams[u];
    if (members[t]) members[t].push(u); else unassigned.push(u);
  }
  if (T > 1) for (const id of ids) { const c = capt && capt[id]; if (c && members[id].includes(c)) cap[id] = c; }
  return { tn: T, ids, members, unassigned, capt: cap, n: list.length };
}

// 能不能開始：回傳 { ok, msg }
export function checkStart(lay, maxPer = TEAM_MAX) {
  if (lay.tn === 1) {
    if (lay.n < 1) return { ok: false, msg: '至少要有 1 個人' };
    if (lay.n > MAX_PLAY) return { ok: false, msg: `最多 ${MAX_PLAY} 人可開始（目前 ${lay.n} 人）` };
    return { ok: true, msg: '' };
  }
  if (lay.unassigned.length) return { ok: false, msg: `還有 ${lay.unassigned.length} 人沒有分隊` };
  for (const id of lay.ids) {
    const n = lay.members[id].length, nm = teamInfo(id).name;
    if (n < 1) return { ok: false, msg: `${nm}還沒有人` };
    if (n > maxPer) return { ok: false, msg: `${nm}超過 ${maxPer} 人（目前 ${n} 人）` };
  }
  return { ok: true, msg: '' };
}

const shuffle = (arr, rand) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

// 把還沒分隊的人隨機補進人數最少的隊；回傳 { uid: id }（只含新分配的），放不下回 null
export function randomSplit(lay, rand = Math.random, maxPer = TEAM_MAX) {
  const cnt = {};
  lay.ids.forEach((id) => { cnt[id] = lay.members[id].length; });
  const out = {};
  for (const u of shuffle(lay.unassigned, rand)) {
    const open = lay.ids.filter((id) => cnt[id] < maxPer);
    if (!open.length) return null;
    const min = Math.min(...open.map((id) => cnt[id]));
    const tie = open.filter((id) => cnt[id] === min);
    const id = tie[Math.floor(rand() * tie.length)];
    out[u] = id; cnt[id]++;
  }
  return out;
}

// 幫還沒有隊長的隊隨機選隊長：優先從該隊成員選，沒有成員就從未分隊的人選（會一併加入該隊）
// 回傳 { capt:{id:uid}, teams:{uid:id} }（只含新增的）；選不到的隊就略過
export function pickCaptains(lay, rand = Math.random) {
  const capt = {}, teams = {};
  let pool = lay.unassigned.slice();
  for (const id of lay.ids) {
    if (lay.capt[id]) continue;
    const mem = lay.members[id];
    if (mem.length) { capt[id] = mem[Math.floor(rand() * mem.length)]; continue; }
    if (!pool.length) continue;
    const u = pool[Math.floor(rand() * pool.length)];
    pool = pool.filter((x) => x !== u);
    capt[id] = u; teams[u] = id;
  }
  return { capt, teams };
}

// 開局：每隊各自依加入順序分配方向。回傳 { assign:{uid:代號}, order:{id:[uid…]} }
export function assignByTeam(lay) {
  const assign = {}, order = {};
  for (const id of lay.ids) {
    const mem = lay.members[id];
    const codes = assignDirs(mem.length);
    order[id] = mem.slice();
    mem.forEach((u, i) => { assign[u] = codes[i]; });
  }
  return { assign, order };
}

// 開局後：從 assign 與 teams 還原每隊的名單（依加入順序；人在 players 內才算）
export function teamOrders(players, assign, teams, tn) {
  const ids = teamIds(tn), order = {};
  ids.forEach((id) => { order[id] = []; });
  const seen = new Set();
  const add = (u) => {
    if (seen.has(u) || !assign || !assign[u]) return;
    seen.add(u);
    const t = clampTn(tn) === 1 ? 'a' : teams && teams[u];
    if (order[t]) order[t].push(u);
  };
  for (const p of sortPlayers(players)) add(p.uid);
  for (const u of Object.keys(assign || {}).sort()) add(u); // 已斷線、不在名單內的人
  return order;
}

// 名次：先看完成的（用時短、掉洞少的在前），再看沒完成的（進度高的在前）
// done：{id:{t,f}}；prog：{id:0～1}
export function rankTeams(ids, done, prog) {
  const rows = ids.map((id) => {
    const d = done && done[id];
    return { id, fin: !!d, t: d ? d.t : -1, f: d ? d.f : 0, p: Math.max(0, Math.min(1, Number(prog && prog[id]) || 0)) };
  });
  rows.sort((a, b) => (a.fin !== b.fin ? (a.fin ? -1 : 1) : a.fin ? a.t - b.t || a.f - b.f || (a.id < b.id ? -1 : 1) : b.p - a.p || (a.id < b.id ? -1 : 1)));
  rows.forEach((r, i) => { r.rk = i + 1; });
  return rows;
}

const MEDAL = ['🥇', '🥈', '🥉'];
// 名次 → 畫面列（live＝比賽還沒結束，沒完成的顯示「進行中」）
export function rankRows(rank, orders, roster, myTeam, live) {
  return rank.map((r) => {
    const info = teamInfo(r.id);
    const names = (orders[r.id] || []).map((u) => String((roster && roster[u]) || '玩家')).join('、');
    const d = r.fin ? `${r.t.toFixed(1)} 秒・掉洞 ${r.f}` : `${live ? '進行中' : '未完成'} ${Math.round(r.p * 100)}%`;
    return { n: `${MEDAL[r.rk - 1] || ''} ${info.name}${r.id === myTeam ? '（你們）' : ''}　${names}`.trim(), d, col: info.col, me: r.id === myTeam };
  });
}

// ===== 進度（沒到終點的隊用來排名） =====
function bfs(grid, from) {
  const H = grid.length, W = grid[0].length;
  const d = grid.map((r) => r.map(() => Infinity));
  if (!from) return d;
  const q = [from]; d[from[1]][from[0]] = 0;
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || d[ny][nx] !== Infinity) continue;
      const c = grid[ny][nx];
      if (c === '#' || c === 'O') continue; // 牆與洞不能走；門算能走（拿了鑰匙就開）
      d[ny][nx] = d[y][x] + 1; q.push([nx, ny]);
    }
  }
  return d;
}
// 回傳 (x, y, hasKey) → 0～1。有鑰匙的關卡：前半是去拿鑰匙、後半是去終點
export function makeProgress(map) {
  const grid = map.map((r) => r.split(''));
  const find = (ch) => { for (let y = 0; y < grid.length; y++) { const x = grid[y].indexOf(ch); if (x >= 0) return [x, y]; } return null; };
  const S = find('S'), G = find('G'), K = find('K');
  const dG = bfs(grid, G), dK = K ? bfs(grid, K) : null;
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const part = (d, ref) => (Number.isFinite(d) && Number.isFinite(ref) && ref > 0 ? clamp(1 - d / ref) : 0);
  return (x, y, hasKey) => {
    const cx = Math.max(0, Math.min(grid[0].length - 1, Math.floor(x))), cy = Math.max(0, Math.min(grid.length - 1, Math.floor(y)));
    if (!dK) return part(dG[cy][cx], S ? dG[S[1]][S[0]] : 0);
    if (!hasKey) return 0.5 * part(dK[cy][cx], S ? dK[S[1]][S[0]] : 0);
    return 0.5 + 0.5 * part(dG[cy][cx], dG[K[1]][K[0]]);
  };
}
