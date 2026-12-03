// 株カード ボード(盤のゲーム)の決まり(screen122)。通信はしない。サーバーと、テストで、同じものを使う。
// English: rules of the "Stock Cards Board" game — a 20-square board where four players buy stock squares, pay tolls and upgrade with the cards they hold.
//          Pure functions only: the state goes in, events come out. Tolls and prices follow each stock's color, which is its rank by 24-hour price move (CoinGecko API data).
//
//  ・4人で、20マスの盤を回る(角4 + 株のマス16)。1ゲームは、決まったターン数(はじめは10)。さいごは、総資産(コイン + マスの価値)の多い順。
//  ・お金は、盤の中だけのコイン。全員が、同じ額から始める。ゲームのポイントも、トークンも、動かない。
//  ・数字(はじめのコイン・通行料)は、何千ゲームか回して決めた: 5ゲームに1回くらい、さいごの3ターンに、だれかが倒産する。
//  ・株のマスの値段と通行料は、その銘柄の「きょうの色」(24時間の値動きの大きさの順。1〜5)で決まる。よく動いた銘柄ほど、高い。
//  ・持ちこんだカード(5枚まで)と同じ銘柄のマスは、2割引きで買えて、はじめから2段になる。カードは、減らない。
//  ・自分のマスに止まると、そのマスの通行料の半分をもらえて、増資もできる(1回に1段、3段まで)。段が上がると、通行料が上がる。
//  ・ほかの人のマスに止まると、通行料を払う。コインが足りないときは、自分のマスを、価値の半分で手放して払う。それでも足りないと倒産。だれかが倒産したら、その場でおしまい(倒産した人が、最下位)。
//  ・逆転のしかけ: 持ちこみは5枚まで(足りない分は、貸しカード)。ひとりだけ最下位の人は、サイコロを2つ振って、好きなほうをえらぶ。さいごの3ターンは、通行料が2倍。
//  ・この版(第1弾)は、1人 対 CPU 3人。角の3つは「ひとやすみ」(あとの版で、やっかい者とミニゲームに入れかえる)。

/**
 * 盤の決まり。corners: 角のマス(番号 → 種類)。coins: はじめのコイン。lap: スタートを通るたびにもらうコイン。
 * price・toll: 色(1〜5)ごとの、買う値段と通行料(1段め)。levelMul: 段(1〜3)ごとの通行料の倍率。upRate: 増資の値段(買う値段に掛ける)。cardOff: カードがあるときの値引き。
 * cardLevel: カードがある銘柄を買ったときの、はじめの段。
 * homeRate: 自分のマスに止まったときにもらうコイン(そのマスの通行料に掛ける)。sellRate: 通行料を払えないときに、マスを手放して入るコイン(マスの価値に掛ける)。
 * lastTurns・lastMul: さいごの何ターンは、通行料を何倍にするか。cpuKeep: CPU が手もとに残しておくコイン。
 * ttlMs: 遊びかけのゲームを覚えておく時間。maxGames: 同時に覚えておくゲームの数。perMin: 1つの接続元が、1分に送れる操作の数。pawnPerMin: コマの絵の一覧を、1分に読める回数(本体のサーバーだけ)
 */
export const BOARD = {
  squares: 20, corners: { 0: "start", 5: "rest", 10: "rest", 15: "rest" }, players: 4, turns: 10, hand: 5, coins: 1000, lap: 200,
  price: { 1: 100, 2: 120, 3: 150, 4: 180, 5: 220 }, toll: { 1: 60, 2: 80, 3: 110, 4: 150, 5: 200 }, levelMul: [0, 1, 2, 3.5], maxLevel: 3,
  upRate: 0.6, cardOff: 0.2, cardLevel: 2, homeRate: 0.5, sellRate: 0.5, lastTurns: 3, lastMul: 2, cpuKeep: 120,
  ttlMs: 3 * 3600e3, maxGames: 3000, perMin: 90, pawnPerMin: 30,
};
export class BoardError extends Error { constructor(message, status = 400) { super(message); this.status = status; this.explained = true; } }
const CPU_NAMES = ["cpu1", "cpu2", "cpu3"]; // 画面で、名前(CPU あお・もも・みどり)に直す

const shuffle = (list, rand) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const kOf = (v) => (Number.isInteger(v) && v >= 1 && v <= 5 ? v : 1);
/** 持ちこむカード: want(銘柄の ID の並び)のうち、いまの中身にあるものを hand 枚まで。足りない分は、貸しカード(中身から、でたらめに) */
function dealHand(rows, want, rand, C, fill = true) {
  const by = new Map(rows.map((r) => [r.id, r])), hand = [];
  for (const id of Array.isArray(want) ? want : []) { const r = by.get(String(id)); if (r && !hand.some((h) => h.id === r.id)) hand.push({ id: r.id, symbol: r.symbol, k: kOf(r.k) }); if (hand.length >= C.hand) break; }
  if (fill) for (const r of shuffle(rows, rand)) { if (hand.length >= Math.min(C.hand, rows.length)) break; if (!hand.some((h) => h.id === r.id)) hand.push({ id: r.id, symbol: r.symbol, k: kOf(r.k), loan: true }); }
  return hand;
}
/**
 * 新しいゲーム。rows: いまの中身(id・symbol・name・k(きょうの色)・img)。cards: 自分が持ちこむカードの、銘柄の ID(5枚まで)。rand(n): 0 以上 n 未満の整数。
 * 株のマスは16。中身が16より少ないときは、同じ銘柄のマスが2つできる。並びは、ゲームごとに混ぜる
 */
export function boardNew(rows, cards, rand, C = BOARD) {
  const list = (rows || []).filter((r) => r && r.id && r.symbol); if (!list.length) throw new BoardError("株のデータを取れていないため、いまは始められません。少し待ってから、もう一度お試しください。", 503);
  const n = C.squares - Object.keys(C.corners).length, pool = []; while (pool.length < n) pool.push(...shuffle(list, rand)); const stocks = pool.slice(0, n); let si = 0;
  const sq = Array.from({ length: C.squares }, (_, i) => { if (C.corners[i]) return { kind: C.corners[i] }; const r = stocks[si++]; return { kind: "stock", id: r.id, symbol: r.symbol, name: r.name || r.symbol, k: kOf(r.k), img: r.img || null, owner: -1, lv: 0 }; });
  const players = [{ name: "you", cpu: false, coins: C.coins, pos: 0, hand: dealHand(list, cards, rand, C) }, ...CPU_NAMES.slice(0, C.players - 1).map((name) => ({ name, cpu: true, coins: C.coins, pos: 0, hand: dealHand(list, [], rand, C) }))];
  return { v: 1, seq: 0, turn: 1, cur: 0, wait: null, sq, players, over: false, bust: -1, rank: null };
}
const hasCard = (p, s) => p.hand.some((h) => h.id === s.id);
/** 買う値段(カードがあれば、値引き) */
export const boardPrice = (st, pi, i, C = BOARD) => { const s = st.sq[i], base = C.price[s.k]; return hasCard(st.players[pi], s) ? Math.round(base * (1 - C.cardOff)) : base; };
/** 増資の値段(1段ぶん) */
export const boardUpCost = (st, i, C = BOARD) => Math.round(C.price[st.sq[i].k] * C.upRate);
/** 通行料(いまの段と、ターンで決まる)。lv を渡すと、その段での額 */
export const boardToll = (st, i, C = BOARD, lv = st.sq[i].lv) => Math.round(C.toll[st.sq[i].k] * C.levelMul[Math.max(1, lv)] * (st.turn > C.turns - C.lastTurns ? C.lastMul : 1));
/** マスの価値(総資産に数える分): 買う値段(値引き前)+ 増資した分 */
export const boardValue = (st, i, C = BOARD) => { const s = st.sq[i]; return s.kind === "stock" && s.owner >= 0 ? C.price[s.k] + boardUpCost(st, i, C) * (s.lv - 1) : 0; };
/** 総資産: コイン + 持っているマスの価値 */
export const boardAssets = (st, pi, C = BOARD) => st.players[pi].coins + st.sq.reduce((a, s, i) => a + (s.kind === "stock" && s.owner === pi ? boardValue(st, i, C) : 0), 0);
/** 自分のマスに止まったときにもらうコイン: そのマスの、いまの通行料の半分 */
export const boardHome = (st, i, C = BOARD) => Math.round(boardToll(st, i, C) * C.homeRate);
/** 順位: 総資産の多い順。同じなら、コインの多い人。それも同じなら、順番の早い人。倒産した人は、いちばん下 */
export function boardRank(st, C = BOARD) {
  const out = (i) => (i === st.bust ? 1 : 0);
  return st.players.map((p, i) => ({ p: i, assets: boardAssets(st, i, C), coins: p.coins })).sort((a, b) => out(a.p) - out(b.p) || b.assets - a.assets || b.coins - a.coins || a.p - b.p).map((x, n) => ({ ...x, rank: n + 1 }));
}
/** ひとりだけ最下位か(サイコロを2つ振れる)。1ターンめは、全員同じなので、だれも当たらない */
const isLast = (st, pi, C) => { const a = st.players.map((_, i) => boardAssets(st, i, C)), min = Math.min(...a); return a[pi] === min && a.filter((x) => x === min).length === 1; };
/** CPU が、2つのサイコロから1つをえらぶ: 買えるマス・増資できる自分のマスを好み、ほかの人のマスを避ける */
function cpuPick(st, pi, dice, C) {
  const p = st.players[pi], score = (d) => { const to = (p.pos + d) % C.squares, s = st.sq[to]; let v = p.pos + d >= C.squares ? 2 : 0; if (s.kind !== "stock") return v + 1; if (s.owner < 0) return v + (p.coins - boardPrice(st, pi, to, C) >= C.cpuKeep ? 3 : 0.5); if (s.owner === pi) return v + (s.lv < C.maxLevel ? 2 : 1) + boardHome(st, to, C) / 30; return v - boardToll(st, to, C) / 30; };
  return score(dice[1]) > score(dice[0]) ? 1 : 0;
}
function finish(st, ev, C) { st.over = true; st.wait = null; st.rank = boardRank(st, C); ev.push({ t: "end", rank: st.rank }); }
/** 番を、つぎの人へ。4人が終わったら、ターンを進める。決まったターン数が終わったら、おしまい */
function next(st, ev, C) {
  st.wait = null; st.cur = (st.cur + 1) % st.players.length;
  if (st.cur === 0) { st.turn++; if (st.turn > C.turns) { st.turn = C.turns; return finish(st, ev, C); } ev.push({ t: "turn", n: st.turn, ...(st.turn === C.turns - C.lastTurns + 1 ? { hot: true } : {}) }); }
}
const buy = (st, pi, i, ev, C) => { const p = st.players[pi], s = st.sq[i], cost = boardPrice(st, pi, i, C); p.coins -= cost; s.owner = pi; s.lv = hasCard(p, s) ? C.cardLevel : 1; ev.push({ t: "buy", p: pi, sq: i, cost, lv: s.lv, coins: p.coins }); };
/** 通行料に足りないとき: 自分のマスを、価値の小さい順に、価値の半分で手放す(足りるまで)。手放したマスは、だれのものでもなくなる */
function sellFor(st, pi, need, ev, C) {
  const p = st.players[pi], mine = st.sq.map((s, i) => ({ s, i, v: boardValue(st, i, C) })).filter((x) => x.s.kind === "stock" && x.s.owner === pi).sort((a, b) => a.v - b.v || a.i - b.i);
  for (const x of mine) { if (p.coins >= need) break; const gain = Math.floor(x.v * C.sellRate); p.coins += gain; x.s.owner = -1; x.s.lv = 0; ev.push({ t: "sell", p: pi, sq: x.i, gain, coins: p.coins }); }
}
const up = (st, pi, i, ev, C) => { const p = st.players[pi], s = st.sq[i], cost = boardUpCost(st, i, C); p.coins -= cost; s.lv++; ev.push({ t: "up", p: pi, sq: i, lv: s.lv, cost, coins: p.coins }); };
/** サイコロの目だけ進んで、止まったマスのことをする。人がえらぶこと(買う・増資)があれば、wait に入れて止まる */
function move(st, pi, d, ev, C) {
  const p = st.players[pi], from = p.pos, lap = from + d >= C.squares; p.pos = (from + d) % C.squares; if (lap) p.coins += C.lap;
  ev.push({ t: "move", p: pi, from, to: p.pos, d, ...(lap ? { lap: C.lap, coins: p.coins } : {}) });
  const i = p.pos, s = st.sq[i];
  if (s.kind !== "stock") { ev.push({ t: "rest", p: pi, sq: i }); return next(st, ev, C); }
  if (s.owner < 0) {
    const cost = boardPrice(st, pi, i, C);
    if (p.coins < cost) { ev.push({ t: "short", p: pi, sq: i }); return next(st, ev, C); }
    if (!p.cpu) { st.wait = { type: "buy", sq: i, cost, off: hasCard(p, s), lv: hasCard(p, s) ? C.cardLevel : 1 }; return; }
    if (p.coins - cost >= C.cpuKeep) buy(st, pi, i, ev, C); else ev.push({ t: "pass", p: pi, sq: i });
    return next(st, ev, C);
  }
  if (s.owner === pi) { // 自分のマス: 通行料の半分をもらう。そのうえで、増資できる
    const gain = boardHome(st, i, C); p.coins += gain; ev.push({ t: "home", p: pi, sq: i, gain, coins: p.coins });
    const cost = boardUpCost(st, i, C), can = s.lv < C.maxLevel && p.coins >= cost;
    if (can && !p.cpu) { st.wait = { type: "up", sq: i, cost, lv: s.lv + 1 }; return; }
    if (can && p.coins - cost >= C.cpuKeep) up(st, pi, i, ev, C);
    return next(st, ev, C);
  }
  const full = boardToll(st, i, C), o = st.players[s.owner]; if (p.coins < full) sellFor(st, pi, full, ev, C); // 足りないときは、自分のマスを手放して払う
  const amt = Math.min(p.coins, full); p.coins -= amt; o.coins += amt; // 手放しても足りないときは、あるだけ払って、倒産(コインは、0 より下にならない)
  ev.push({ t: "toll", p: pi, to: s.owner, sq: i, amt, full, coins: p.coins, toCoins: o.coins });
  if (amt < full) { st.bust = pi; ev.push({ t: "bust", p: pi }); return finish(st, ev, C); }
  return next(st, ev, C);
}
/** サイコロを振る。ひとりだけ最下位のときは2つ振って、えらぶ(CPU は、その場でえらぶ) */
function roll(st, pi, rand, ev, C) {
  const p = st.players[pi], d = 1 + rand(6);
  if (!isLast(st, pi, C)) { ev.push({ t: "roll", p: pi, d }); return move(st, pi, d, ev, C); }
  const dice = [d, 1 + rand(6)];
  if (!p.cpu) { ev.push({ t: "roll2", p: pi, dice }); st.wait = { type: "pick", dice }; return; }
  const k = cpuPick(st, pi, dice, C); ev.push({ t: "roll2", p: pi, dice, pick: k }); return move(st, pi, dice[k], ev, C);
}
/** CPU の番を、人の番が来るまで(か、おしまいまで)進める */
function runCpu(st, rand, ev, C) { let guard = 0; while (!st.over && !st.wait && st.players[st.cur].cpu && guard++ < 200) roll(st, st.cur, rand, ev, C); }
/**
 * できごと(events)の種類: roll・roll2・pick・move・buy・up・pass・keep(増資しない)・home(自分のマス。gain をもらう)・toll・sell(マスを手放す)・bust(倒産)・rest・short・turn・end。
 * 人の操作を1つ進める。action: { a: "roll" | "pick"(i: 0か1) | "buy" | "up" | "pass", seq }。seq は、画面が見ている番号(2度押しや、古い画面からの操作は、何もしないで stale を返す)。
 * 返すのは { events, stale }。state は、その場で書きかえる
 */
export function boardAct(st, action, rand, C = BOARD) {
  const ev = [], a = action && action.a;
  if (st.over || Number(action && action.seq) !== st.seq) return { events: ev, stale: true };
  const pi = st.cur, p = st.players[pi], w = st.wait; if (p.cpu) throw new BoardError("いまは、操作できません。");
  if (!w) { if (a !== "roll") throw new BoardError("サイコロを振ってください。"); roll(st, pi, rand, ev, C); }
  else if (w.type === "pick") { const i = Number(action.i); if (a !== "pick" || (i !== 0 && i !== 1)) throw new BoardError("サイコロを、どちらかえらんでください。"); st.wait = null; ev.push({ t: "pick", p: pi, d: w.dice[i] }); move(st, pi, w.dice[i], ev, C); }
  else if (w.type === "buy") { if (a === "buy") buy(st, pi, w.sq, ev, C); else if (a === "pass") ev.push({ t: "pass", p: pi, sq: w.sq }); else throw new BoardError("買うか、見送るかを、えらんでください。"); next(st, ev, C); }
  else if (w.type === "up") { if (a === "up") up(st, pi, w.sq, ev, C); else if (a === "pass") ev.push({ t: "keep", p: pi, sq: w.sq }); else throw new BoardError("増資するか、しないかを、えらんでください。"); next(st, ev, C); }
  runCpu(st, rand, ev, C); st.seq++;
  return { events: ev, stale: false };
}
/** 画面に渡す形。マスごとに、いまの通行料・買う値段(自分の値引きこみ)・価値。人ごとに、コイン・総資産・順位・持ちこんだカード */
export function boardView(st, C = BOARD) {
  const rank = boardRank(st, C), rk = new Map(rank.map((r) => [r.p, r]));
  return { seq: st.seq, turn: st.turn, turns: C.turns, cur: st.cur, over: st.over, bust: st.bust ?? -1, homeRate: C.homeRate, sellRate: C.sellRate, hot: st.turn > C.turns - C.lastTurns, lastTurns: C.lastTurns, lastMul: C.lastMul, lap: C.lap, cardOff: C.cardOff, cardLevel: C.cardLevel, maxLevel: C.maxLevel,
    wait: st.wait ? { ...st.wait } : null,
    sq: st.sq.map((s, i) => (s.kind !== "stock" ? { kind: s.kind } : { kind: "stock", id: s.id, symbol: s.symbol, name: s.name, k: s.k, img: s.img, owner: s.owner, lv: s.lv, price: boardPrice(st, 0, i, C), card: hasCard(st.players[0], s), toll: boardToll(st, i, C, Math.max(1, s.lv)), tolls: [1, 2, 3].slice(0, C.maxLevel).map((lv) => boardToll(st, i, C, lv)), up: boardUpCost(st, i, C) })),
    players: st.players.map((p, i) => ({ name: p.name, cpu: p.cpu, coins: p.coins, pos: p.pos, assets: rk.get(i).assets, rank: rk.get(i).rank, hand: p.hand.map((h) => ({ ...h })) })),
    rank: st.over ? st.rank : null };
}
