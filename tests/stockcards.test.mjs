// 株カード(お試しページ)のテスト。公開用のリポジトリにも入れる(このファイルは、公開するファイルだけを読む)。
// English: unit tests for the stock-card data rules, the CoinGecko client and the trial page's server actions. Run with: npm test
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as S from "../sdk/stockdata.mjs";
import * as B from "../sdk/boardgame.mjs";
import { cgClient, CgError, stockFetchFull, stockFetchLight, stockPage, nightKeeper, CG_HOSTS } from "../scripts/coingecko.mjs";
import { tryApi, TryError, rateLimiter } from "../scripts/try-core.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8");
const A = (n) => "Stk" + String(n).padStart(2, "0").replace(/\d/g, (d) => "abcdefghij"[d]) + "x".repeat(39); // Solana のアドレスの形をした見本(44文字。0・O・I・l は使えない)
const row = (i, ch24, extra = {}) => ({ id: `s${i}`, symbol: `S${i}x`, name: `Stock ${i}`, type: "stock", address: A(i), price: 100 + i, ch24, ch7: ch24 * 2, liq: 1e6, vol: 1e6, img: null, ok: true, ...extra });

test("色の段: 24時間の値動きの大きさの順(上がった・下がったは区別しない)", () => {
  const rows = [row(1, 0.4), row(2, -6.2), row(3, 2.9), row(4, -4.1), row(5, 0.02), row(6, null), row(7, 1.8), row(8, -1.5), row(9, 1.1), row(10, 0.9), row(11, -0.6), row(12, 0.3)];
  const k = S.moveRanks(rows);
  assert.equal(k.get("s2"), 5, "いちばん動いた銘柄(下がっていても)が、レインボー"); assert.equal(k.get("s4"), 4); assert.deepEqual([k.get("s3"), k.get("s7")], [3, 3]); assert.deepEqual([k.get("s8"), k.get("s9"), k.get("s10")], [2, 2, 2]);
  assert.equal(k.get("s5"), 1, "ほとんど動いていない銘柄は、白"); assert.equal(k.get("s6"), 1, "値動きが分からない銘柄は、白");
  assert.deepEqual(S.rankCounts(k), { 1: 5, 2: 3, 3: 2, 4: 1, 5: 1 });
  assert.equal(S.moveRanks([row(1, 0), row(2, 0.01)]).get("s2"), 1, "どれも動いていなければ、ぜんぶ白");
  assert.deepEqual(S.rankCounts(S.moveRanks(Array.from({ length: 16 }, (_, i) => row(i, i + 1)))), { 1: 7, 2: 4, 3: 3, 4: 1, 5: 1 });
  assert.equal(S.moveRanks([]).size, 0);
  // 同じ大きさのときは、ID の順(だれが見ても、同じ色)
  assert.equal(S.moveRanks([row(2, 3), row(1, -3)]).get("s1"), 5);
});

test("一覧: 動いた順に並ぶ。ロゴを切ると、絵の場所は出ない", () => {
  const rows = [row(1, 0.4, { img: "https://assets.coingecko.com/a.png" }), row(2, -6.2, { img: "https://assets.coingecko.com/b.png" }), row(3, 2.9)];
  const list = S.tryRows(rows);
  assert.deepEqual(list.map((r) => r.id), ["s2", "s3", "s1"]); assert.deepEqual(list.map((r) => r.k), [5, 4, 3]);
  assert.deepEqual(Object.keys(list[0]).sort(), ["ch24", "ch7", "id", "img", "k", "name", "price", "symbol", "type"], "アドレスや取引の数字は、一覧には出さない");
  assert.equal(list[0].img, "https://assets.coingecko.com/b.png"); assert.ok(S.tryRows(rows, false).every((r) => r.img === null));
});

test("1パック: 5枚・同じ銘柄は入らない・どの銘柄も同じ割合", () => {
  const list = S.tryRows(Array.from({ length: 12 }, (_, i) => row(i, (i % 2 ? -1 : 1) * (i + 1))));
  let seed = 7; const rand = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  const count = new Map();
  for (let i = 0; i < 6000; i++) {
    const p = S.tryPack(list, rand);
    assert.equal(p.results.length, 5); assert.equal(new Set(p.results.map((r) => r.id)).size, 5);
    assert.equal(p.best, Math.max(...p.results.map((r) => r.k))); assert.ok(p.results.every((r, j) => j === 0 || p.results[j - 1].k >= r.k), "上の色から並ぶ");
    for (const r of p.results) count.set(r.id, (count.get(r.id) || 0) + 1);
  }
  for (const [id, n] of count) assert.ok(Math.abs(n / 6000 - 5 / 12) < 0.03, `${id}: ${n}`);
  assert.equal(S.tryPack(list.slice(0, 3), rand).results.length, 3, "中身が5より少ないときは、ある分だけ");
  assert.deepEqual(S.tryPack([], rand), { results: [], best: 1 });
  assert.equal(S.tryPack(list, () => 999).results.length, 5, "乱数がおかしくても、落ちない"); assert.equal(S.tryPack(list, () => -3).results.length, 5);
});

test("CoinGecko の答えを、使う形にそろえる(形のおかしいものは、捨てる)", () => {
  const tokens = S.cgIssuerTokens({ tokens: [{ id: "tesla-xstock", symbol: "tslax", name: "Tesla xStock", platforms: { solana: A(1), ethereum: "0xabc" } }, { id: "bad id", symbol: "x", platforms: { solana: A(2) } }, { id: "no-solana", symbol: "n", platforms: { ethereum: "0x1" } }, { id: "tesla-xstock", symbol: "dup", platforms: { solana: A(3) } }] }, "xstocks-ecosystem");
  assert.deepEqual(tokens, [{ id: "tesla-xstock", symbol: "TSLAx", name: "Tesla xStock", address: A(1), issuer: "xstocks-ecosystem" }]);
  const rwa = S.cgRwaIndex([{ id: "tesla", symbol: "TSLA", name: "Tesla", asset_type: "stock" }]);
  const chain = S.cgOnchain({ data: [{ attributes: { address: A(1), price_usd: "412.3", total_reserve_in_usd: "4100000", volume_usd: { h24: "9800000" }, image_url: "https://assets.geckoterminal.com/t.png" } }, { attributes: { address: "nope" } }] });
  const markets = S.cgMarkets([{ id: "tesla-xstock", current_price: 412.5, price_change_percentage_24h_in_currency: 0.76, price_change_percentage_7d_in_currency: 3.8, sparkline_in_7d: { price: [1, 2, 3] }, image: "https://coin-images.coingecko.com/x/missing_large.png" }]);
  const [r] = S.stockRows(tokens, rwa, chain, markets);
  assert.equal(r.name, "Tesla"); assert.equal(r.type, "stock"); assert.equal(r.price, 412.5); assert.equal(r.liq, 4100000); assert.equal(r.ch24, 0.76);
  assert.equal(r.img, "https://assets.geckoterminal.com/t.png", "絵が無い印(missing)は使わず、もう1つのほうを使う");
  for (const bad of ["http://assets.coingecko.com/a.png", "https://evil.example/a.png", "https://coingecko.com.evil.example/a.png", "javascript:alert(1)", "https://assets.coingecko.com/a.png\"onerror=\"x", ""]) assert.equal(S.stockImg(bad), null, bad);
  const sel = S.stockSelect([{ ...r, id: "a", liq: 3e5, vol: 2e5 }, { ...r, id: "b", liq: 1e5 }, { ...r, id: "c", vol: 5e4 }, { ...r, id: "d", type: "commodity" }, { ...r, id: "e", price: null }]);
  assert.deepEqual(sel.lineup, ["a"]); assert.deepEqual(Object.fromEntries(sel.rows.map((x) => [x.id, x.why])), { a: null, b: "liq", c: "vol", d: "type", e: "price" });
});

test("銘柄のページのデータ: 線・売買されている場所・さいきんの売買", () => {
  assert.equal(S.cgChart({ prices: Array.from({ length: 500 }, (_, i) => [1e12 + i * 6e4, 100 + i]) }).length, S.STOCK_VIEW.points);
  assert.deepEqual(S.cgChart({ prices: [[1, 2], ["x", 3], [4, -1], [5, 6]] }), [[1, 2], [5, 6]]);
  const pools = S.cgPools({ data: [{ attributes: { address: A(5), name: "TSLAx / USDC", reserve_in_usd: "100", volume_usd: { h24: "7" } }, relationships: { dex: { data: { id: "raydium-clmm" } } } }, { attributes: { address: A(6), name: "TSLAx / SOL", reserve_in_usd: "900" }, relationships: { dex: { data: { id: "orca" } } } }, { attributes: { address: A(7), reserve_in_usd: "0" } }], included: [{ id: "orca", type: "dex", attributes: { name: "Orca" } }] });
  assert.deepEqual(pools.map((p) => [p.dex, p.liq]), [["Orca", 900], ["Raydium clmm", 100]]);
  const trades = S.cgTrades({ data: [{ attributes: { block_timestamp: "2026-12-01T00:00:10Z", kind: "buy", volume_in_usd: "12.345" } }, { attributes: { block_timestamp: "2026-12-01T00:00:20Z", kind: "sell", volume_in_usd: "5" } }, { attributes: { block_timestamp: "bad", kind: "buy", volume_in_usd: "1" } }, { attributes: { block_timestamp: "2026-12-01T00:00:30Z", kind: "swap", volume_in_usd: "1" } }] });
  assert.deepEqual(trades.map((t) => [t.kind, t.usd]), [["sell", 5], ["buy", 12.35]]);
  assert.equal(S.stockMove(100, 103.14), 3.1); assert.equal(S.stockMove(0, 5), null);
});

// CoinGecko の見本(呼ばれた場所を数える)
function fakeCg({ fail = {} } = {}) {
  const calls = [];
  const fetchFn = async (url, opt) => {
    const u = new URL(url), p = u.pathname.replace("/api/v3", ""); calls.push({ p, key: opt.headers["x-cg-pro-api-key"] || opt.headers["x-cg-demo-api-key"], host: u.host });
    const send = (status, body) => ({ ok: status < 400, status, json: async () => body });
    for (const [k, v] of Object.entries(fail)) if (p.includes(k)) return send(v, { status: { error_code: v } });
    if (p.startsWith("/rwas/issuers/")) return send(200, { tokens: Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, symbol: `s${i}x`, name: `Stock ${i} xStock`, platforms: { solana: A(i) } })) });
    if (p === "/rwas/markets") return send(200, Array.from({ length: 8 }, (_, i) => ({ id: `u${i}`, symbol: `s${i}`, name: `Stock ${i}`, asset_type: i === 7 ? "commodity" : "stock" })));
    if (p.includes("/tokens/multi/")) return send(200, { data: p.split("/multi/")[1].split(",").map((a, i) => ({ attributes: { address: a, price_usd: String(50 + i), total_reserve_in_usd: i === 6 ? "1000" : "900000", volume_usd: { h24: "800000" } } })) });
    if (p === "/coins/markets") return send(200, u.searchParams.get("ids").split(",").map((id, i) => ({ id, current_price: 50 + i, price_change_percentage_24h_in_currency: (i % 2 ? -1 : 1) * (i + 1) * 0.7, price_change_percentage_7d_in_currency: i, sparkline_in_7d: { price: [1, 2, 3] } })));
    if (p.endsWith("/market_chart")) return send(200, { prices: [[1, 10], [2, 11]] });
    if (p.endsWith("/pools")) return send(200, { data: [{ attributes: { address: A(50), name: "P", reserve_in_usd: "5000", volume_usd: { h24: "100" } }, relationships: { dex: { data: { id: "meteora" } } } }] });
    if (p.endsWith("/trades")) return send(200, { data: [{ attributes: { block_timestamp: new Date().toISOString(), kind: "buy", volume_in_usd: "3" } }] });
    return send(404, {});
  };
  return { calls, cg: cgClient({ key: "test-key", fetchFn, gapMs: 0 }) };
}

test("データの取り方: 中身の見直し → 値段の読み直し。鍵は、ヘッダーにだけ付ける", async () => {
  const { cg, calls } = fakeCg(), full = await stockFetchFull(cg);
  assert.equal(full.tokens, 8); assert.equal(full.lineup.length, 6, "厚みが足りない銘柄と、株でも ETF でもない銘柄は、入らない");
  assert.deepEqual(calls.map((c) => c.p.replace(/multi\/.*/, "multi/…")), ["/rwas/issuers/xstocks-ecosystem", "/rwas/markets", "/onchain/networks/solana/tokens/multi/…", "/coins/markets"]);
  assert.ok(calls.every((c) => c.key === "test-key" && c.host === new URL(CG_HOSTS.pro).host));
  const n = calls.length; await stockFetchLight(cg, full.rows); assert.equal(calls.length, n + 2, "値段の読み直しは、2回の呼び出し");
  await assert.rejects(() => stockFetchFull(fakeCg({ fail: { "/rwas/issuers/": 429 } }).cg), (e) => e instanceof CgError && e.retry && !/test-key/.test(e.message));
});

test("お試しページの窓口: 一覧・引く・銘柄のページ。記録は、書かない", async () => {
  const { cg, calls } = fakeCg(), rows = (await stockFetchFull(cg)).rows.filter((r) => r.ok); let at = Date.now(), open = true, seen = 0, logos = true;
  const view = new Map(), src = { cg, lineup: () => rows, asOf: () => at, logos: () => logos, on: () => open, seen: () => { seen++; }, view, rule: () => ({ minLiq: 1, minVol: 2, hour: 9 }), app: "/app" };
  let x = 0; const api = tryApi(src, { rand: (n) => x++ % n });
  const L = api.list();
  assert.equal(L.ready, true); assert.equal(L.lineup.length, 6); assert.equal(L.pack, 5); assert.equal(L.perDay, 3); assert.equal(L.lineup[0].k, 5); assert.equal(Object.values(L.counts).reduce((a, b) => a + b, 0), 6);
  assert.ok(Math.abs(L.lineup[0].ch24) >= Math.abs(L.lineup[1].ch24)); assert.ok(!JSON.stringify(L).includes(A(0).slice(0, 8)), "トークンのアドレスは、一覧に出さない");
  const P = api.pull(); assert.equal(P.results.length, 5); assert.equal(new Set(P.results.map((r) => r.id)).size, 5); assert.equal(P.best, Math.max(...P.results.map((r) => r.k)));
  assert.ok(P.results.every((r) => L.lineup.find((q) => q.id === r.id).k === r.k), "引いたカードの色は、一覧の色と同じ");
  // 銘柄のページ: 中身の銘柄だけ。同じ銘柄を2回開いても、CoinGecko を呼ぶのは1回ずつ
  const n = calls.length, D = await api.detail(rows[0].id, "30"); assert.equal(D.days, 30); assert.equal(D.chart.length, 2); assert.equal(D.pools[0].dex, "Meteora"); assert.equal(D.trades.length, 1); assert.equal(D.mine, null);
  assert.match(D.link, /^https:\/\/www\.geckoterminal\.com\/solana\/pools\//); assert.ok(!/jup\.ag|raydium\.io|swap/i.test(JSON.stringify(D)), "買う画面へのリンクは、作らない");
  await api.detail(rows[0].id, 30); assert.equal(calls.length, n + 3, "2回めは、覚えているものを返す");
  assert.equal((await api.detail(rows[0].id, "999")).days, 7, "日数は、1・7・30 だけ");
  await assert.rejects(() => api.detail("s7", 7), (e) => e instanceof TryError && e.status === 404, "中身に無い銘柄は、見られない");
  await assert.rejects(() => api.detail("../../etc", 7), TryError);
  // 取れなかった部分は、空で返す(ほかの部分は出す)
  const bad = fakeCg({ fail: { "/pools": 500 } }), api2 = tryApi({ ...src, cg: bad.cg, view: new Map() }), D2 = await api2.detail(rows[1].id, 1);
  assert.deepEqual(D2.miss, ["pools"]); assert.equal(D2.chart.length, 2); assert.deepEqual(D2.pools, []); assert.equal(D2.link, null);
  // ロゴを切る・データが古い・閉じている
  logos = false; assert.ok(api.list().lineup.every((r) => r.img === null)); logos = true;
  at = Date.now() - S.STOCK_DATA.staleMs - 1; assert.equal(api.list().ready, false); assert.throws(() => api.pull(), (e) => e instanceof TryError && e.status === 503); at = Date.now();
  open = false; assert.deepEqual(api.list(), { off: true }); assert.throws(() => api.pull(), (e) => e.status === 404); await assert.rejects(() => api.detail(rows[0].id, 7), (e) => e.status === 404);
  assert.ok(seen > 0);
});

test("週のリーグ: 週は月曜 0:00(日本時間)から。スコアは、出た時の値段からの値動き(%)の合計(上がればプラス、下がればマイナス)", () => {
  const w = S.leagueWeek(Date.parse("2026-12-03T11:00:00Z")); assert.equal(w.id, "2026-11-30"); assert.equal(new Date(w.start).toISOString(), "2026-11-29T15:00:00.000Z"); assert.equal(w.end - w.start, 7 * 86400e3);
  assert.equal(S.leagueWeek(Date.parse("2026-12-06T14:59:59Z")).id, "2026-11-30", "日曜の 23:59(日本時間)は、まだ同じ週"); assert.equal(S.leagueWeek(Date.parse("2026-12-06T15:00:00Z")).id, "2026-12-07", "月曜の 0:00(日本時間)から、つぎの週");
  const price = { a: 110, b: 90, c: 100, d: 103, e: 0 }, of = (id) => price[id], cards = ["a", "b", "c", "d", "e"].map((id) => ({ id, symbol: id.toUpperCase(), k: 1, p0: 100 }));
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≒ ${b}`); near(S.leagueMove(100, 110), 10); near(S.leagueMove(100, 90), -10); assert.equal(S.leagueMove(0, 5), 0); assert.equal(S.leagueMove(100, 0), 0, "値段が分からないときは、0");
  assert.equal(S.leagueScore(cards, of), 3); assert.equal(S.leagueScore([], of), 0); assert.equal(S.leagueScore([{ id: "b", p0: 100 }], of), -10);
  const board = S.leagueBoard({ late: { name: "L", t: 5, cards }, early: { name: "E", t: 2, cards }, down: { name: "D", t: 1, cards: [{ id: "b", symbol: "B", k: 2, p0: 100 }] } }, of);
  assert.deepEqual(board.map((e) => [e.rank, e.who, e.score]), [[1, "early", 3], [2, "late", 3], [3, "down", -10]], "同じスコアなら、先に出た人が上。マイナスは下");
  assert.deepEqual(board[0].cards[0], { id: "a", symbol: "A", k: 1, move: 10 }); assert.deepEqual(S.leagueBoard({}, of), []);
  assert.deepEqual(S.LEAGUE, { size: 5, maxEntries: 2000, top: 50, medals: 3, receiptDays: 60, keepWeeks: 4, perMin: 10, tzHours: 9 });
});

test("週のリーグの窓口: 引いたカードの印・出る(1人1回)・ランキング・週のしめ", async () => {
  const { cg } = fakeCg(), rows = (await stockFetchFull(cg)).rows.filter((r) => r.ok); let clock = Date.parse("2026-12-03T03:00:00Z"), open = true, lgOpen = true, saved = 0, at = () => clock;
  const state = { weeks: {} }, by = new Map(rows.map((r) => [r.id, r])), price = { get: (id) => by.get(id).price, set: (id, v) => { by.get(id).price = v; } }; // 値段は、中身の行そのものを動かす(本体のサーバーと同じ)
  const src = { cg, lineup: () => rows, asOf: at, logos: () => true, on: () => open, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", price: (id) => (by.get(id) ? by.get(id).price : 0), league: { on: () => lgOpen, state, save: () => { saved++; }, secret: "test-secret-1" } };
  let x = 0; const api = tryApi(src, { rand: (n) => x++ % n, now: () => clock }), me = { id: "WalletAAAA1111", name: "Wall…1111" }, you = { id: "WalletBBBB2222", name: "Wall…2222" };
  // 引いたカードに、印が付く。印は、銘柄と時刻ごとにちがう。鍵がちがえば、合わない
  const P = api.pull(); assert.ok(P.results.every((r) => /^[0-9a-f]{32}$/.test(r.r) && r.rt === clock)); assert.equal(new Set(P.results.map((r) => r.r)).size, 5);
  assert.equal(api.league.sign("s1", 5), api.league.sign("s1", 5)); assert.notEqual(api.league.sign("s1", 5), api.league.sign("s1", 6)); assert.notEqual(api.league.sign("s1", 5), tryApi({ ...src, league: { ...src.league, secret: "other" } }).league.sign("s1", 5));
  const pick = P.results.map((r) => ({ id: r.id, rt: r.rt, r: r.r }));
  // 見る: ログインしていない人にも、ランキングは見える
  const V0 = api.league.view(null); assert.equal(V0.week.id, "2026-11-30"); assert.equal(V0.n, 0); assert.equal(V0.login, false); assert.equal(V0.me, null); assert.equal(V0.last, null);
  // 出る: ログインが要る。5枚・同じ銘柄なし・印が合う・いまの中身にある
  const bad = (who, cards, status) => assert.throws(() => api.league.enter(who, cards), (e) => e instanceof TryError && e.status === status, JSON.stringify(cards).slice(0, 60));
  bad(null, pick, 401); bad(me, pick.slice(0, 4), 400); bad(me, [...pick.slice(0, 4), pick[0]], 400); bad(me, "nope", 400); bad(me, null, 400);
  bad(me, [{ ...pick[0], r: "0".repeat(32) }, ...pick.slice(1)], 400); bad(me, [{ ...pick[0], rt: pick[0].rt + 1 }, ...pick.slice(1)], 400); bad(me, [{ ...pick[0], id: "s7" }, ...pick.slice(1)], 400); bad(me, pick.map((c) => ({ ...c, r: undefined })), 400);
  bad(me, pick.map((c) => ({ id: c.id, rt: clock + 3600e3, r: api.league.sign(c.id, clock + 3600e3) })), 400); // 先の時刻の印
  const oldT = clock - 61 * 86400e3; bad(me, pick.map((c) => ({ id: c.id, rt: oldT, r: api.league.sign(c.id, oldT) })), 400); // 古すぎる印(60日まで)
  assert.equal(api.league.view(me).n, 0, "断られたら、出ていないまま"); assert.equal(saved, 0);
  assert.deepEqual(api.league.enter(me, pick), { ok: true }); assert.equal(saved, 1);
  assert.deepEqual(api.league.enter(me, [...pick].reverse()), { ok: true, again: true }, "もう出ている人は、そのまま(デッキは変わらない)"); assert.equal(saved, 1);
  const V1 = api.league.view(me); assert.equal(V1.n, 1); assert.equal(V1.me.rank, 1); assert.equal(V1.me.score, 0); assert.deepEqual(V1.me.cards.map((c) => c.id), pick.map((c) => c.id)); assert.equal(V1.top[0].me, true); assert.equal(V1.name, "Wall…1111");
  assert.deepEqual(Object.keys(V1.top[0]).sort(), ["cards", "me", "name", "rank", "score"]); assert.ok(!JSON.stringify(V1).includes("WalletAAAA1111"), "ウォレットのアドレスそのものは、出さない");
  assert.ok(!("me" in api.league.view(you).top[0]) && !("me" in api.league.view(null).top[0]));
  // 値段が動くと、スコアが動く。あとから出た人は、その時の値段から
  for (const c of pick) price.set(c.id, price.get(c.id) * 1.1); clock += 3600e3;
  assert.equal(api.league.view(me).me.score, 50); assert.deepEqual(api.league.enter(you, pick), { ok: true });
  for (const c of pick) price.set(c.id, price.get(c.id) * 0.9); clock += 3600e3;
  const V2 = api.league.view(you); assert.equal(V2.me.score, -50); assert.equal(V2.me.rank, 2); assert.equal(V2.top[0].score, -5); assert.equal(V2.top[0].name, "Wall…1111");
  // 閉じている・データが古い・満員
  lgOpen = false; assert.deepEqual(api.league.view(me), { off: true }); bad(you, pick, 404); lgOpen = true; open = false; assert.deepEqual(api.league.view(me), { off: true }); open = true;
  const tiny = tryApi({ ...src, league: { ...src.league, state: { weeks: {} } } }, { now: () => clock, L: { ...S.LEAGUE, maxEntries: 1 } }), sign = (c) => ({ id: c.id, rt: clock, r: tiny.league.sign(c.id, clock) });
  tiny.league.enter(me, pick.map(sign)); assert.throws(() => tiny.league.enter(you, pick.map(sign)), (e) => e.status === 409); assert.equal(tiny.league.view(you).full, true);
  const stale = tryApi({ ...src, asOf: () => clock - S.STOCK_DATA.staleMs - 1, league: { ...src.league, state: { weeks: {} } } }, { now: () => clock }); assert.throws(() => stale.league.enter(me, pick), (e) => e.status === 503);
  // 週が変わる: 終わった週をしめる(その時の値段で、順位を残す。デッキの中身は消す)。新しい週は、0人から
  clock = Date.parse("2026-12-07T00:00:00Z"); const V3 = api.league.view(me);
  assert.equal(V3.week.id, "2026-12-07"); assert.equal(V3.n, 0); assert.equal(V3.me, null); assert.equal(V3.last.id, "2026-11-30"); assert.equal(V3.last.n, 2); assert.deepEqual(V3.last.top.map((e) => [e.rank, e.name, e.score]), [[1, "Wall…1111", -5], [2, "Wall…2222", -50]]); assert.deepEqual(V3.last.me, { rank: 1, score: -5 });
  assert.deepEqual(state.weeks["2026-11-30"].entries, {}); assert.equal(state.weeks["2026-11-30"].final.ranks.WalletBBBB2222[0], 2); assert.equal(api.league.view(null).last.me, null); assert.ok(saved >= 3);
  assert.equal(api.league.roll(), false, "しめるのは、1回だけ"); assert.deepEqual(api.league.enter(me, pick), { ok: true }, "新しい週にも、前に引いたカード(印つき)で出られる");
  // 古い週は、決めた数(4週)だけ残す
  for (let i = 1; i <= 6; i++) { clock += 7 * 86400e3; api.league.view(null); }
  assert.equal(Object.keys(state.weeks).filter((id) => state.weeks[id].final).length, S.LEAGUE.keepWeeks);
  // リーグを付けない(league なし)ときは、印も付かない
  const plain = tryApi({ ...src, league: undefined }); assert.equal(plain.league, null); assert.ok(plain.pull().results.every((r) => !("r" in r)));
});

// ---- 夜の値動き(screen121): 米国の株式市場が閉まっている間の値動き
const T = (iso) => Date.parse(iso);
test("夜の値動き: 市場の時間(ニューヨークの 9:30〜16:00。夏時間・週末・祝日・早じまい)", () => {
  // 冬: 9:30 = 14:30 UTC、16:00 = 21:00 UTC
  let m = S.marketNow(T("2026-12-03T12:03:00Z")); assert.deepEqual([m.open, m.since, m.until, m.ny], [false, T("2026-12-02T21:00:00Z"), T("2026-12-03T14:30:00Z"), -300]);
  m = S.marketNow(T("2026-12-03T14:30:00Z")); assert.deepEqual([m.open, m.since, m.until], [true, T("2026-12-03T14:30:00Z"), T("2026-12-03T21:00:00Z")], "開く時刻ちょうどは、開いている");
  m = S.marketNow(T("2026-12-03T21:00:00Z")); assert.deepEqual([m.open, m.since], [false, T("2026-12-03T21:00:00Z")], "閉まる時刻ちょうどは、閉まっている");
  // 週末: 金曜の終わりから、月曜の始まりまで
  m = S.marketNow(T("2026-12-05T03:00:00Z")); assert.deepEqual([m.open, m.since, m.until], [false, T("2026-12-04T21:00:00Z"), T("2026-12-07T14:30:00Z")]);
  // 祝日(感謝祭)と、次の日の早じまい(13:00 まで)
  m = S.marketNow(T("2026-11-26T18:00:00Z")); assert.deepEqual([m.open, m.since, m.until], [false, T("2026-11-25T21:00:00Z"), T("2026-11-27T14:30:00Z")]);
  m = S.marketNow(T("2026-11-27T17:30:00Z")); assert.deepEqual([m.open, m.until], [true, T("2026-11-27T18:00:00Z")]);
  // 夏時間: 9:30 = 13:30 UTC。夏時間に変わる週末(2027-03-14)をまたいでも、ずれない
  m = S.marketNow(T("2026-07-01T14:00:00Z")); assert.deepEqual([m.open, m.since, m.until, m.ny], [true, T("2026-07-01T13:30:00Z"), T("2026-07-01T20:00:00Z"), -240]);
  assert.equal(S.nyToUtc(2027, 3, 12, 570), T("2027-03-12T14:30:00Z")); assert.equal(S.nyToUtc(2027, 3, 15, 570), T("2027-03-15T13:30:00Z"));
  assert.equal(S.marketDay(2026, 12, 25), null); assert.equal(S.marketDay(2026, 12, 26), null, "土曜"); assert.deepEqual(S.marketDay(2026, 12, 24), [T("2026-12-24T14:30:00Z"), T("2026-12-24T18:00:00Z")]);
  // 線に重なる取引時間(祝日は入らない。早じまいの日は短い)
  const ses = S.marketSessions(T("2026-11-26T12:00:00Z"), T("2026-12-03T12:00:00Z")); assert.equal(ses.length, 4); assert.deepEqual(ses[0], [T("2026-11-27T14:30:00Z"), T("2026-11-27T18:00:00Z")]);
  assert.deepEqual(S.marketSessions(5, 1), []); assert.deepEqual(S.marketSessions(NaN, 1), []);
  // 休みの表: 日付の形・平日・重なりなし
  for (const d of [...S.US_MARKET.holidays, ...S.US_MARKET.halfDays]) { assert.match(d, /^20\d\d-\d\d-\d\d$/); const wd = new Date(`${d}T12:00:00Z`).getUTCDay(); assert.ok(wd >= 1 && wd <= 5, d); }
  assert.equal(new Set([...S.US_MARKET.holidays, ...S.US_MARKET.halfDays]).size, S.US_MARKET.holidays.length + S.US_MARKET.halfDays.length);
  assert.ok(S.US_MARKET.holidays.some((d) => d.startsWith(String(S.US_MARKET.lastYear))));
  assert.ok(new Date().getUTCFullYear() <= S.US_MARKET.lastYear, "休みの表(sdk/stockdata.mjs の US_MARKET)に、新しい年を足してください");
  // ふつうの1週間で開いているのは 32.5時間(約19%)。画面の説明の数字
  const wk = S.marketSessions(T("2026-12-07T05:00:00Z"), T("2026-12-14T05:00:00Z")); assert.equal(wk.reduce((a, x) => a + (x[1] - x[0]), 0) / 3600e3, 32.5); assert.equal(Math.round((32.5 / 168) * 100), 19);
});

test("夜の値動き: 起点は、閉まった時刻にいちばん近い点。月の印は、動きの大きい上から3つ", () => {
  const close = 1_800_000_000_000;
  assert.deepEqual(S.nightBase([[close - 600e3, 10], [close - 60e3, 11], [close + 240e3, 12]], close, 20 * 60e3), { p: 11, t: close - 60e3 });
  assert.equal(S.nightBase([[close - 3600e3, 10]], close, 20 * 60e3), null, "遠すぎる点は、使わない"); assert.equal(S.nightBase([], close, 1e9), null); assert.equal(S.nightBase([[close, 0], "x"], close, 1e9), null);
  const rows = [row(0, 0, { price: 101 }), row(1, 0, { price: 97 }), row(2, 0, { price: 100.04 }), row(3, 0, { price: 100.6 }), row(4, 0, { price: 102 }), row(5, 0, { price: 0 }), row(6, 0, { price: 50 })];
  const base = Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => [`s${i}`, { p: 100 }])), m = S.nightMoves(rows, base);
  assert.deepEqual([...m].map(([id, v]) => [id, v.move, v.moon]), [["s0", 1, true], ["s1", -3, true], ["s2", 0, false], ["s3", 0.6, false], ["s4", 2, true]], "値段や起点の無い銘柄は、出さない。下がった銘柄も、動きの大きさで数える");
  assert.equal(S.nightMoves(rows, null).size, 0); assert.equal(S.US_MARKET.top, 3);
});

test("夜の値動きの取り方と窓口: 閉まっている間だけ・1銘柄に1回・値段は、閉まったあとに読んだもの", async () => {
  const close = T("2026-12-02T21:00:00Z"), calls = [], saved = []; let t = T("2026-12-03T12:00:00Z"), fail = 0;
  const cg = { get: async (p, q) => { calls.push([p, q.days]); if (fail) throw new CgError("x", { status: fail }); const i = Number(/\/s(\d)\//.exec(p)[1]); return { prices: [[close - 300e3, 99], [close, 100], [close + 300e3, 100.5], [t, 100 + i]] }; } };
  const rows = [0, 1, 2, 3, 4].map((i) => row(i, i, { price: 100 + i })), K = nightKeeper(cg, { now: () => t, save: () => saved.push(1) }); // 閉まった時は 100。いまは 100〜104
  assert.equal(K.view(rows, t).moves.size, 0, "起点を取るまでは、出さない");
  assert.equal(await K.ensure(rows), true); assert.equal(calls.length, 5); assert.ok(calls.every(([p, d]) => /^\/coins\/s\d\/market_chart$/.test(p) && d === 1), "閉まって1日までは、5分ごとの線");
  assert.equal(await K.ensure(rows), false); assert.equal(calls.length, 5, "同じ夜に、同じ銘柄を2度は取らない"); assert.ok(saved.length >= 1);
  let v = K.view(rows, t); assert.deepEqual([v.market.open, v.market.since, v.market.now], [false, close, t]);
  assert.deepEqual([...v.moves].map(([id, x]) => [id, x.move, x.moon]), [["s0", 0, false], ["s1", 1, false], ["s2", 2, true], ["s3", 3, true], ["s4", 4, true]]);
  assert.equal(K.view(rows, close - 1).moves.size, 0, "閉まる前に読んだ値段では、出さない");
  // 窓口: 一覧・引く・銘柄のページ。止めると、何も足さない
  let on = true, x = 0; const api = tryApi({ cg: fakeCg().cg, lineup: () => rows, asOf: () => t, logos: () => true, on: () => true, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", night: K, nightOn: () => on }, { rand: (n) => x++ % n, now: () => t });
  const L = api.list(); assert.equal(L.market.open, false); assert.deepEqual(L.lineup.filter((r) => r.moon).map((r) => r.id).sort(), ["s2", "s3", "s4"]); assert.equal(L.lineup.find((r) => r.id === "s1").night, 1);
  assert.deepEqual(api.pull().results.filter((r) => r.moon).map((r) => r.id).sort(), ["s2", "s3", "s4"], "月の印の銘柄を引くと、カードにも印が付く");
  const D = await api.detail("s4", 7); assert.deepEqual(D.night, { p: 100, t: close, move: 4, moon: true }); assert.equal(D.market.since, close); assert.ok(Array.isArray(D.sessions));
  on = false; assert.equal(api.list().market, null); assert.ok(api.list().lineup.every((r) => r.night === undefined && !r.moon)); assert.ok(api.pull().results.every((r) => !r.moon)); assert.equal((await api.detail("s4", 7)).night, undefined);
  // 開いている間: 出さない。取りにも行かない
  t = T("2026-12-03T15:00:00Z"); v = K.view(rows, t); assert.equal(v.market.open, true); assert.equal(v.moves.size, 0); assert.equal(await K.ensure(rows), false); assert.equal(calls.length, 5);
  // 次に閉まったら、起点を取り直す。閉まってすぐは、線に数字が入るのを待つ
  t = T("2026-12-03T21:01:00Z"); assert.equal(await K.ensure(rows), false); assert.equal(K.state.close, T("2026-12-03T21:00:00Z")); assert.deepEqual(K.state.base, {}); assert.equal(calls.length, 5);
  t = T("2026-12-03T21:10:00Z"); assert.equal(await K.ensure(rows), true); assert.equal(calls.length, 10); assert.equal(K.state.base.s3.p, 103);
  // 週末(閉まって1日より後)は、1時間ごとの線。その時刻の点が無ければ、起点にしない。少し待ってから、やり直す
  t = T("2026-12-06T12:00:00Z"); assert.equal(await K.ensure(rows), false); assert.equal(calls.length, 15); assert.ok(calls.slice(10).every(([, d]) => d === 7)); assert.equal(K.view(rows, t).moves.size, 0);
  assert.equal(await K.ensure(rows), false); assert.equal(calls.length, 15, "取れなかった銘柄は、すぐには取り直さない");
  t += S.US_MARKET.retryMs; fail = 429; assert.equal(await K.ensure(rows), false); assert.equal(calls.length, 16, "呼び出しが多すぎると言われたら、そこでやめる");
});

// ---- 株カード ボード(screen122): 盤のゲームの決まり
const brows = (n = 11) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, symbol: `S${i}x`, name: `Stock ${i}`, k: [5, 4, 3, 3, 2, 2, 2, 1, 1, 1, 1][i] || 1, img: null }));
const fixed = (v) => () => v; // いつも同じ数を返す(サイコロは v + 1)
/** 自分(0番)を、目あてのマスの d マス手前に置く。ほかの人は、じゃまにならないよう、角に置く */
const place = (st, sq, d) => { st.players[0].pos = (sq - d + 20) % 20; return st; };
const stockAt = (st, pred) => st.sq.findIndex((x) => x.kind === "stock" && pred(x));
test("ボード: 盤は20マス(角4 + 株16)。持ちこみは5枚まで、足りない分は貸しカード。全員、同じコインから", () => {
  const st = B.boardNew(brows(), ["s3", "s0", "zzz", "s3", "s1"], fixed(0));
  assert.equal(st.sq.length, 20); assert.deepEqual([0, 5, 10, 15].map((i) => st.sq[i].kind), ["start", "rest", "rest", "rest"]); assert.equal(st.sq.filter((x) => x.kind === "stock").length, 16);
  assert.ok(st.sq.filter((x) => x.kind === "stock").every((x) => x.owner === -1 && x.lv === 0 && x.k >= 1 && x.k <= 5)); assert.equal(new Set(st.sq.filter((x) => x.kind === "stock").map((x) => x.id)).size, 11, "中身が16より少ないときは、同じ銘柄のマスが2つできる");
  assert.equal(st.players.length, 4); assert.ok(st.players.every((p) => p.coins === B.BOARD.coins && p.pos === 0 && p.hand.length === 5)); assert.deepEqual(st.players.map((p) => p.cpu), [false, true, true, true]);
  assert.deepEqual(st.players[0].hand.slice(0, 3).map((h) => [h.id, !!h.loan]), [["s3", false], ["s0", false], ["s1", false]], "知らない銘柄と、同じ銘柄の2枚めは、入らない"); assert.ok(st.players[0].hand.slice(3).every((h) => h.loan));
  assert.equal(B.boardNew(brows(3), [], fixed(0)).players[0].hand.length, 3, "中身が5より少ないときは、その数まで"); assert.throws(() => B.boardNew([], [], fixed(0)), (e) => e instanceof B.BoardError && e.status === 503);
  assert.deepEqual([B.BOARD.squares, B.BOARD.players, B.BOARD.turns, B.BOARD.hand, B.BOARD.lap, B.BOARD.cardOff, B.BOARD.cardLevel, B.BOARD.maxLevel, B.BOARD.lastTurns, B.BOARD.lastMul], [20, 4, 10, 5, 200, 0.2, 2, 3, 3, 2], "画面の説明の数字と、同じ");
});

test("ボード: 買う(カードがあれば2割引き・はじめから2段)・見送る・通行料・増資・1周", () => {
  const C = B.BOARD, mk = () => B.boardNew(brows(), ["s0"], fixed(1)); // サイコロは、いつも 2
  // カードがある銘柄を買う
  let st = mk(), i = stockAt(st, (x) => x.id === "s0"), k = st.sq[i].k; place(st, i, 2);
  let r = B.boardAct(st, { a: "roll", seq: 0 }, fixed(1)); assert.deepEqual(st.wait, { type: "buy", sq: i, cost: Math.round(C.price[k] * 0.8), off: true, lv: 2 }); assert.deepEqual(r.events.map((e) => e.t), ["roll", "move"]);
  const c0 = st.players[0].coins; r = B.boardAct(st, { a: "buy", seq: st.seq }, fixed(1)); assert.equal(st.sq[i].owner, 0); assert.equal(st.sq[i].lv, 2); assert.equal(r.events[0].t, "buy"); assert.equal(r.events[0].cost, Math.round(C.price[k] * 0.8)); assert.equal(r.events[0].coins, c0 - Math.round(C.price[k] * 0.8));
  assert.equal(st.seq, 2); assert.equal(st.cur, 0, "CPU 3人が動いて、また自分の番"); assert.equal(st.turn, 2); assert.ok(r.events.filter((e) => e.t === "roll" || e.t === "roll2").length === 3);
  assert.equal(B.boardValue(st, i), C.price[k] + Math.round(C.price[k] * C.upRate), "マスの価値は、値引き前の値段 + 増資の分");
  // カードが無い銘柄: 値引きなし・1段。見送ると、何も変わらない
  st = mk(); i = stockAt(st, (x) => !st.players[0].hand.some((h) => h.id === x.id)); place(st, i, 2); B.boardAct(st, { a: "roll", seq: 0 }, fixed(1)); assert.deepEqual([st.wait.cost, st.wait.off, st.wait.lv], [C.price[st.sq[i].k], false, 1]);
  r = B.boardAct(st, { a: "pass", seq: st.seq }, fixed(1)); assert.equal(st.sq[i].owner, -1); assert.equal(r.events[0].t, "pass"); assert.equal(st.players[0].coins, C.coins);
  assert.throws(() => B.boardAct(st, { a: "buy", seq: st.seq }, fixed(1)), B.BoardError, "サイコロを振る前に、買うことはできない");
  // 通行料: 段で上がる。さいごの3ターンは2倍
  st = mk(); i = stockAt(st, (x) => x.k === 3); st.sq[i].owner = 2; st.sq[i].lv = 2; place(st, i, 2); r = B.boardAct(st, { a: "roll", seq: 0 }, fixed(1));
  let toll = r.events.find((e) => e.t === "toll" && e.p === 0); assert.equal(toll.amt, C.toll[3] * 2); assert.equal(toll.to, 2); assert.equal(toll.coins, C.coins - C.toll[3] * 2);
  st = mk(); i = stockAt(st, (x) => x.k === 3); st.sq[i].owner = 2; st.sq[i].lv = 3; st.turn = 8; place(st, i, 2); st.players[0].coins = 100; st.players[1].coins = 50; r = B.boardAct(st, { a: "roll", seq: 0 }, fixed(1)); // ひとりだけ最下位ではない(1番が、もっと少ない)
  toll = r.events.find((e) => e.t === "toll" && e.p === 0); assert.equal(toll.full, Math.round(C.toll[3] * 3.5 * 2)); assert.equal(toll.amt, 100); assert.equal(toll.coins, 0); assert.equal(st.bust, 0, "手放すマスも無くて、払いきれないと、倒産(下のテストで、くわしく見る)");
  // 増資: 自分のマスに止まると、1段ずつ(3段まで)。カードは、要らない
  st = mk(); i = stockAt(st, (x) => !st.players[0].hand.some((h) => h.id === x.id)); st.sq[i].owner = 0; st.sq[i].lv = 1; place(st, i, 2); B.boardAct(st, { a: "roll", seq: 0 }, fixed(1));
  assert.deepEqual(st.wait, { type: "up", sq: i, cost: Math.round(C.price[st.sq[i].k] * C.upRate), lv: 2 }); r = B.boardAct(st, { a: "up", seq: st.seq }, fixed(1)); assert.equal(st.sq[i].lv, 2); assert.equal(r.events[0].t, "up");
  st = mk(); i = stockAt(st, () => true); st.sq[i].owner = 0; st.sq[i].lv = 3; place(st, i, 2); r = B.boardAct(st, { a: "roll", seq: 0 }, fixed(1)); assert.equal(r.events.find((e) => e.p === 0 && e.t === "home").sq, i); assert.equal(st.wait, null, "3段のマスは、もう増資できない(コインは、もらえる)");
  // 1周: スタートを通ると +200
  st = mk(); st.players[0].pos = 19; st.sq[1].owner = 0; st.sq[1].lv = 3; r = B.boardAct(st, { a: "roll", seq: 0 }, fixed(1)); const mv = r.events.find((e) => e.t === "move" && e.p === 0); assert.deepEqual([mv.from, mv.to, mv.lap, mv.coins], [19, 1, 200, C.coins + 200]);
  // 角に止まると、何も起きない
  st = mk(); place(st, 5, 2); r = B.boardAct(st, { a: "roll", seq: 0 }, fixed(1)); assert.equal(r.events.find((e) => e.p === 0 && e.t === "rest").sq, 5);
});

test("ボード: 逆転のしかけ(ひとりだけ最下位は、サイコロ2つ)・2度押しは1回・10ターンでおしまい", () => {
  const C = B.BOARD; let st = B.boardNew(brows(), [], fixed(0)); st.turn = 2; st.players[0].coins = 300; place(st, 5, 3); // 角(5番)の3つ手前
  let q = [2, 4]; const rnd = (n) => (q.length ? q.shift() : 0) % n; // サイコロは 3 と 5。あとは、いつも 1
  let r = B.boardAct(st, { a: "roll", seq: 0 }, rnd); assert.deepEqual(r.events.map((e) => e.t), ["roll2"]); assert.deepEqual(st.wait, { type: "pick", dice: [3, 5] }); assert.equal(st.seq, 1);
  assert.throws(() => B.boardAct(st, { a: "roll", seq: 1 }, rnd), B.BoardError); assert.throws(() => B.boardAct(st, { a: "pick", i: 2, seq: 1 }, rnd), B.BoardError);
  const dup = B.boardAct(st, { a: "pick", i: 0, seq: 0 }, rnd); assert.deepEqual(dup, { events: [], stale: true }, "古い番号の操作は、何もしない"); assert.equal(st.wait.type, "pick");
  r = B.boardAct(st, { a: "pick", i: 0, seq: 1 }, rnd); assert.deepEqual(r.events.slice(0, 3).map((e) => e.t), ["pick", "move", "rest"]); assert.equal(r.events[1].to, 5); assert.equal(st.seq, 2);
  assert.deepEqual(B.boardAct(st, { a: "pick", i: 0, seq: 1 }, rnd), { events: [], stale: true }, "同じ操作が2度来ても、進むのは1回");
  // さいごまで遊ぶ: 10ターンで終わり、総資産の多い順。終わったあとは、何も進まない。だれかが倒産したゲームは、その場で終わる(たねを変えて、両方を見る)
  const full = (seed0) => { let seed = seed0; const rr = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; }; const g = B.boardNew(brows(), ["s0", "s1"], rr); let guard = 0, hot = 0; const types = new Set();
    while (!g.over && guard++ < 200) { const w = g.wait, a = !w ? { a: "roll" } : w.type === "pick" ? { a: "pick", i: 0 } : { a: w.type }; const out = B.boardAct(g, { ...a, seq: g.seq }, rr); hot += out.events.filter((e) => e.t === "turn" && e.hot).length; for (const e of out.events) types.add(e.t); assert.ok(g.players.every((p) => p.coins >= 0), "コインは、0 より下にならない"); }
    return { g, hot, types, rr }; };
  let calm = null, bust = null, busts = 0; for (let sd = 1; sd <= 300; sd++) { const x = full(sd); if (x.g.bust < 0) calm ||= x; else { bust ||= x; busts++; } }
  assert.ok(calm && bust, "10ターンで終わるゲームも、倒産で終わるゲームも、ある"); assert.ok(busts >= 15 && busts <= 150, `倒産で終わるのは、ときどき(300ゲーム中 ${busts})`);
  st = calm.g; assert.equal(st.over, true); assert.equal(st.turn, C.turns); assert.equal(calm.hot, 1, "さいごの3ターンに入る知らせは、1回"); assert.deepEqual(st.rank.map((x) => x.rank), [1, 2, 3, 4]); assert.ok(!calm.types.has("bust"));
  assert.ok(st.rank.every((x, n) => n === 0 || st.rank[n - 1].assets >= x.assets)); assert.deepEqual(st.rank.map((x) => x.assets), st.rank.map((x) => B.boardAssets(st, x.p)));
  assert.deepEqual(B.boardAct(st, { a: "roll", seq: st.seq }, calm.rr), { events: [], stale: true });
  const bg = bust.g; assert.equal(bg.over, true); assert.ok(bust.types.has("bust")); assert.equal(bg.rank[3].p, bg.bust, "倒産した人が、最下位"); assert.equal(bg.players[bg.bust].coins, 0); assert.ok(!bg.sq.some((x) => x.owner === bg.bust), "倒産した人のマスは、残らない");
  assert.ok(bg.rank.slice(0, 3).every((x, n) => n === 0 || bg.rank[n - 1].assets >= x.assets)); assert.deepEqual(B.boardAct(bg, { a: "roll", seq: bg.seq }, bust.rr), { events: [], stale: true });
  const v = B.boardView(st); assert.equal(v.over, true); assert.equal(v.sq.length, 20); assert.equal(v.players[0].name, "you"); assert.ok(v.sq.filter((x) => x.kind === "stock").every((x) => x.tolls.length === 3 && x.tolls[0] < x.tolls[1] && x.tolls[1] < x.tolls[2]));
});

test("ボード: 自分のマスでは、通行料の半分をもらう。払えないときは、マスを半額で手放す。それでも足りないと倒産で、その場でおしまい", () => {
  const C = B.BOARD, mk = () => B.boardNew(brows(), [], fixed(1)), own = (st, i, who, lv) => { st.sq[i].owner = who; st.sq[i].lv = lv; return i; }; // サイコロは、いつも 2
  assert.deepEqual([C.homeRate, C.sellRate, C.coins], [0.5, 0.5, 1000]);
  // 自分のマス: いまの通行料(段と、さいごの3ターンの2倍こみ)の半分をもらう。そのあとで、増資をえらべる
  let st = mk(), i = own(st, stockAt(st, (x) => x.k === 3), 0, 2); place(st, i, 2); let r = B.boardAct(st, { a: "roll", seq: 0 }, fixed(1)); let h = r.events.find((e) => e.t === "home");
  assert.deepEqual([h.p, h.sq, h.gain, h.coins], [0, i, Math.round(C.toll[3] * 2 * 0.5), C.coins + C.toll[3]]); assert.equal(st.wait.type, "up"); assert.equal(B.boardHome(st, i), C.toll[3]);
  r = B.boardAct(st, { a: "pass", seq: st.seq }, fixed(1)); assert.equal(r.events[0].t, "keep"); assert.equal(st.sq[i].lv, 2, "増資しない、もえらべる");
  st = mk(); i = own(st, stockAt(st, (x) => x.k === 3), 0, 1); st.turn = 9; place(st, i, 2); r = B.boardAct(st, { a: "roll", seq: 0 }, fixed(1)); assert.equal(r.events.find((e) => e.t === "home").gain, C.toll[3], "さいごの3ターンは、もらう分も2倍");
  // 払えないとき: 自分のマスを、価値の小さい順に、価値の半分で手放す(足りるまで)。足りれば、ゲームは続く
  st = mk(); const big = st.sq.findIndex((x, n) => x.kind === "stock" && x.k === 5 && n >= 6), a1 = stockAt(st, (x) => x.k === 1), a2 = stockAt(st, (x) => x.k === 4), a3 = st.sq.findIndex((x, n) => x.kind === "stock" && x.k === 3 && n !== big);
  own(st, big, 2, 3); own(st, a1, 0, 1); own(st, a2, 0, 1); own(st, a3, 0, 2); st.players[0].coins = 600; place(st, big, 2); assert.ok(big >= 6 && ![a1, a2, a3].includes(big)); // 通行料は 200 × 3.5 = 700。スタートは、通らない
  const v1 = B.boardValue(st, a1), v3 = B.boardValue(st, a3); assert.deepEqual([v1, B.boardValue(st, a2), v3], [C.price[1], C.price[4], C.price[3] + Math.round(C.price[3] * C.upRate)]);
  r = B.boardAct(st, { a: "roll", seq: 0 }, fixed(1)); const sells = r.events.filter((e) => e.t === "sell" && e.p === 0), toll = r.events.find((e) => e.t === "toll" && e.p === 0);
  assert.deepEqual(sells.map((e) => [e.sq, e.gain]), [[a1, 50], [a2, 90]], "安いマスから。700 に届いたら、そこでやめる"); assert.deepEqual([st.sq[a1].owner, st.sq[a1].lv, st.sq[a2].owner, st.sq[a3].owner], [-1, 0, -1, 0]);
  assert.deepEqual([toll.full, toll.amt, toll.coins], [700, 700, 40]); assert.equal(st.bust, -1); assert.ok(!r.events.some((e) => e.t === "bust")); assert.equal(st.over, false);
  // 手放しても足りない: あるだけ払って、倒産。その場で、おしまい(倒産した人が最下位。のこりは、総資産の順)
  st = mk(); own(st, big, 2, 3); own(st, a1, 0, 1); st.players[0].coins = 100; st.players[1].coins = 50; place(st, big, 2); const o0 = st.players[2].coins;
  r = B.boardAct(st, { a: "roll", seq: 0 }, fixed(1)); assert.deepEqual(r.events.map((e) => e.t), ["roll", "move", "sell", "toll", "bust", "end"]); const tl = r.events[3];
  assert.deepEqual([tl.full, tl.amt, tl.coins, tl.toCoins], [700, 150, 0, o0 + 150]); assert.equal(st.over, true); assert.equal(st.bust, 0); assert.equal(st.turn, 1, "ターンの途中でも、そこで終わる"); assert.equal(st.cur, 0, "CPU は、もう動かない");
  assert.deepEqual(st.rank.map((x) => x.p), [2, 3, 1, 0], "倒産した人が最下位。のこりは、総資産の順"); assert.deepEqual(r.events[5].rank, st.rank); const v = B.boardView(st); assert.deepEqual([v.over, v.bust, v.players[0].rank, v.players[0].assets], [true, 0, 4, 0]);
  assert.deepEqual(B.boardAct(st, { a: "roll", seq: st.seq }, fixed(1)), { events: [], stale: true }); assert.equal(B.boardView(mk()).bust, -1);
  // CPU が倒産しても、その場でおしまい(人の番は、もう来ない)
  st = mk(); const mine = own(st, big, 0, 3); st.players[1].pos = (mine - 2 + 20) % 20; st.players[1].coins = 30; place(st, 5, 2); r = B.boardAct(st, { a: "roll", seq: 0 }, fixed(1));
  assert.deepEqual(r.events.slice(-3).map((e) => [e.t, e.p]), [["toll", 1], ["bust", 1], ["end", undefined]]); assert.equal(st.bust, 1); assert.equal(st.over, true); assert.equal(st.players[0].coins, C.coins + 30); assert.equal(st.rank[3].p, 1);
});

test("ボードの窓口: 始める・見る・進める。遊びかけは、動いている間だけ覚える。記録は、書かない", async () => {
  const { cg } = fakeCg(), rows = (await stockFetchFull(cg)).rows.filter((r) => r.ok); let t = Date.now(), open = true, on = true, at = () => t;
  const api = tryApi({ cg, lineup: () => rows, asOf: at, logos: () => true, on: () => open, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", board: { on: () => on } }, { rand: fixed(1), now: () => t });
  assert.equal(api.list().board, true);
  const g = api.board.start([rows[0].id, "nope", ...Array(40).fill(rows[1].id)]); assert.match(g.id, /^[\w-]{16}$/); assert.equal(g.sq.length, 20); assert.equal(g.seq, 0); assert.deepEqual(g.events, []); assert.equal(g.players[0].hand.length, 5); assert.equal(api.board.count(), 1);
  assert.ok(g.sq.filter((x) => x.kind === "stock").every((x) => rows.some((r) => r.id === x.id)), "マスは、いまの中身の銘柄"); assert.ok(!JSON.stringify(g).includes(A(0).slice(0, 8)), "トークンのアドレスは、出さない");
  const a1 = api.board.act(g.id, { a: "roll", seq: 0 }); assert.ok(a1.events.length >= 2); assert.equal(a1.id, g.id);
  const same = api.board.view(g.id); assert.equal(same.seq, a1.seq); assert.deepEqual(same.events, []);
  const stale = api.board.act(g.id, { a: "roll", seq: 99 }); assert.equal(stale.stale, true); assert.deepEqual(stale.events, []);
  assert.throws(() => api.board.act("nope", { a: "roll", seq: 0 }), (e) => e instanceof TryError && e.status === 404); assert.throws(() => api.board.view(""), (e) => e.status === 404);
  assert.throws(() => api.board.act(g.id, { a: "dance", seq: a1.seq }), (e) => e.explained && e.status === 400, "決まりに無い操作は、断る");
  // 古いゲームは、消す。データが古いとき・閉じているときは、始められない
  t += B.BOARD.ttlMs + 1; const g2 = api.board.start([]); assert.equal(api.board.count(), 1); assert.throws(() => api.board.view(g.id), (e) => e.status === 404); assert.equal(api.board.view(g2.id).seq, 0);
  const old = t; t += S.STOCK_DATA.staleMs + 1; const stale2 = tryApi({ cg, lineup: () => rows, asOf: () => old, logos: () => true, on: () => true, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", board: { on: () => true } }, { now: () => t });
  assert.throws(() => stale2.board.start([]), (e) => e.status === 503);
  on = false; assert.equal(api.list().board, false); assert.throws(() => api.board.start([]), (e) => e.status === 404); assert.throws(() => api.board.act(g2.id, { a: "roll", seq: 0 }), (e) => e.status === 404); on = true;
  open = false; assert.throws(() => api.board.start([]), (e) => e.status === 404); open = true;
  assert.equal(tryApi({ cg, lineup: () => rows, asOf: at, logos: () => true, on: () => true, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app" }).list().board, false, "ボードの設定が無ければ、出さない");
});

test("回数の数え方: 1分に max 回まで", () => {
  const tooMany = rateLimiter(60e3); for (let i = 0; i < 3; i++) assert.equal(tooMany("a", 3), false);
  assert.equal(tooMany("a", 3), true); assert.equal(tooMany("b", 3), false);
});

test("ページ: データの出どころを書く。鍵は、どこにも書かない", () => {
  const page = read("web", "try.html"), all = page + read("scripts", "try-server.mjs") + read("scripts", "try-core.mjs") + read("scripts", "coingecko.mjs") + read("sdk", "stockdata.mjs");
  assert.match(page, /Data by <b>CoinGecko API<\/b>/); assert.ok(!/CG-[A-Za-z0-9]{20,}/.test(all) && !/COINGECKO_API_KEY=[A-Za-z0-9]/.test(all));
  assert.ok(!/x-cg-(pro|demo)-api-key/.test(page) && !/pro-api\.coingecko\.com|api\.coingecko\.com/.test(page), "画面は、CoinGecko を直接は呼ばない(サーバーだけが呼ぶ)");
  assert.match(page, /fetch\(path, post \? \{ method: "POST"/); assert.equal((page.match(/\/api\/try/g) || []).length >= 3, true);
  assert.deepEqual([...new Set([...page.matchAll(/localStorage\.setItem\(([^,]+),/g)].map((m) => m[1]))].sort(), ["\"cardlend_sfx\"", "BD_KEY", "BD_PAWN", "TY_KEY"], "ブラウザに残すのは、音の入・切と、引いたカードと、遊びかけのボードの番号と、えらんだコマの番号だけ");
  assert.match(page, /お試しです。ごほうびは、つきません。/); assert.ok(!/稼げる|必ずもらえる|利回り|配当|値上がり/.test(page), "もうけを約束することばは、書かない");
});
