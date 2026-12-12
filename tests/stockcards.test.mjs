// 株カード(お試しページ)のテスト。公開用のリポジトリにも入れる(このファイルは、公開するファイルだけを読む)。
// English: unit tests for the stock-card data rules, the CoinGecko client and the trial page's server actions. Run with: npm test
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as S from "../sdk/stockdata.mjs";
import * as BG from "../sdk/boardgame.mjs";
const B = BG.boardWith(BG.BOARD_CLASSIC); // 前からある確かめは、小さい盤(20マス・取引所なし)で動かす。8の字の盤と取引所は tests/screen126.test.mjs
import { cgClient, CgError, stockFetchFull, stockFetchLight, stockPage, nightKeeper, histKeeper, CG_HOSTS } from "../scripts/coingecko.mjs";
import { tryApi as tryApiNow, TryError, rateLimiter } from "../scripts/try-core.mjs";
const tryApi = (src, opt = {}) => tryApiNow(src, { K: BG.BOARD_CLASSIC, ...opt }); // 前からある確かめは、小さい盤で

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
function fakeCg({ fail = {}, noInterval = false } = {}) {
  const calls = [];
  const fetchFn = async (url, opt) => {
    const u = new URL(url), p = u.pathname.replace("/api/v3", ""); calls.push({ p, key: opt.headers["x-cg-pro-api-key"] || opt.headers["x-cg-demo-api-key"], host: u.host, q: u.search });
    const send = (status, body) => ({ ok: status < 400, status, json: async () => body });
    for (const [k, v] of Object.entries(fail)) if (p.includes(k)) return send(v, { status: { error_code: v } });
    if (p.startsWith("/rwas/issuers/")) return send(200, { tokens: Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, symbol: `s${i}x`, name: `Stock ${i} xStock`, platforms: { solana: A(i) } })) });
    if (p === "/rwas/markets") return send(200, Array.from({ length: 8 }, (_, i) => ({ id: `u${i}`, symbol: `s${i}`, name: `Stock ${i}`, asset_type: i === 7 ? "commodity" : "stock" })));
    if (p.includes("/tokens/multi/")) return send(200, { data: p.split("/multi/")[1].split(",").map((a, i) => ({ attributes: { address: a, price_usd: String(50 + i), total_reserve_in_usd: i === 6 ? "1000" : "900000", volume_usd: { h24: "800000" } } })) });
    if (p === "/coins/markets") return send(200, u.searchParams.get("ids").split(",").map((id, i) => ({ id, current_price: 50 + i, price_change_percentage_24h_in_currency: (i % 2 ? -1 : 1) * (i + 1) * 0.7, price_change_percentage_7d_in_currency: i, sparkline_in_7d: { price: [1, 2, 3] } })));
    if (p.endsWith("/market_chart") && Number(u.searchParams.get("days")) > 90) { // 日ごとの値段(値動きの早送り用): 0時(UTC)の点を 80日ぶん + いまの点。値動きは、銘柄と日で決まる
      if (u.searchParams.get("interval") === "daily" && noInterval) return send(400, { error: "interval not allowed" });
      const i = Number(/s(\d+)/.exec(p)?.[1] || 0), px = (d) => 100 + ((d * (i + 3)) % 17) - 8;
      return send(200, { prices: [...Array.from({ length: 80 }, (_, k) => [(20000 + k) * 86400e3, px(20000 + k)]), [20079 * 86400e3 + 7 * 3600e3, 555]] });
    }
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
const brows = (n = 11) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, symbol: `S${i}x`, name: `Stock ${i}`, k: [5, 4, 3, 3, 2, 2, 2, 1, 1, 1, 1][i] || 1, ch24: [6, -5, 4, -3.5, 2, 1.5, -1.2, 0.8, 0.5, -0.3, 0.1][i] ?? 0.1, img: null }));
const fixed = (v) => () => v; // いつも同じ数を返す(サイコロは v + 1)
const queue = (...q) => { const a = [...q]; return (n) => (a.length ? a.shift() : 1) % n; }; // 決めた順に返す。尽きたら、いつも 1(サイコロは 2。カードは「もう1回」)
const place = (st, sq, d) => { st.players[0].pos = (sq - d + 20) % 20; return st; };
const stockAt = (st, pred) => st.sq.findIndex((x, n) => x.kind === "stock" && n >= 3 && pred(x, n)); // スタートを通らずに止まれるマス(3番より先)から、さがす
const own = (st, i, who, lv) => { st.sq[i].owner = who; st.sq[i].lv = lv; return i; };
/** 自分の番を1回: サイコロを振って、i 番めのサイコロで進む。できごとを、まとめて返す */
const turn = (st, rnd, i = 0) => { const r1 = B.boardAct(st, { a: "roll", seq: st.seq }, rnd); if (!st.wait || st.wait.type !== "pick") return r1; const r2 = B.boardAct(st, { a: "pick", i, seq: st.seq }, rnd); return { events: [...r1.events, ...r2.events] }; };
const mine = (r, t) => r.events.find((e) => e.t === t && e.p === 0);

test("ボード: 地図は20マス(角4 + 株16)。4辺が、4つのエリア。持ちこみは5枚まで、足りない分は貸しカード。全員、同じコインから", () => {
  const st = B.boardNew(brows(), ["s3", "s0", "zzz", "s3", "s1"], fixed(0));
  assert.equal(st.v, 4); assert.equal(st.mk, null); assert.equal(st.day, 0); assert.deepEqual(st.intro, [], "期間を渡さなければ、値動きなし(これまでどおり)"); assert.ok(st.sq.filter((x) => x.kind === "stock").every((x) => x.px === 100 && x.ch === x.c24)); assert.equal(st.sq.length, 20); assert.deepEqual([0, 5, 10, 15].map((i) => st.sq[i].kind), ["start", "event", "event", "event"]); assert.equal(st.sq.filter((x) => x.kind === "stock").length, 16);
  assert.ok(st.sq.filter((x) => x.kind === "stock").every((x) => x.owner === -1 && x.lv === 0 && x.k >= 1 && x.k <= 5 && Number.isFinite(x.ch))); assert.equal(new Set(st.sq.filter((x) => x.kind === "stock").map((x) => x.id)).size, 11, "中身が16より少ないときは、同じ銘柄のマスが2つできる");
  assert.deepEqual(st.sq.map((x, i) => (x.kind === "stock" ? x.area : -1)), [-1, 0, 0, 0, 0, -1, 1, 1, 1, 1, -1, 2, 2, 2, 2, -1, 3, 3, 3, 3], "1辺の株のマス4つが、1つのエリア"); assert.deepEqual([1, 6, 11, 16, 0].map((i) => B.boardArea(i)), [0, 1, 2, 3, -1]);
  assert.equal(st.players.length, 4); assert.ok(st.players.every((p) => p.coins === B.BOARD.coins && p.pos === 0 && p.lv === 1 && p.hand.length === 5 && !p.nap && !p.sale)); assert.deepEqual(st.players.map((p) => p.cpu), [false, true, true, true]);
  assert.deepEqual(st.players[0].hand.slice(0, 3).map((h) => [h.id, !!h.loan]), [["s3", false], ["s0", false], ["s1", false]], "知らない銘柄と、同じ銘柄の2枚めは、入らない"); assert.ok(st.players[0].hand.slice(3).every((h) => h.loan));
  assert.equal(B.boardNew(brows(3), [], fixed(0)).players[0].hand.length, 3, "中身が5より少ないときは、その数まで"); assert.throws(() => B.boardNew([], [], fixed(0)), (e) => e instanceof B.BoardError && e.status === 503);
  const C = B.BOARD; assert.deepEqual([C.squares, C.players, C.turns, C.hand, C.coins, C.goal, C.cardOff, C.cardLevel, C.maxLevel, C.areaMul, C.takeMul, C.dice, C.lastDice, C.homeRate, C.sellRate, C.starMul, C.areaBonus], [20, 4, 30, 5, 1000, 6000, 0.2, 2, 3, [1, 1, 1, 2, 3], 2.5, 2, 3, 0.5, 0.5, 2, 500], "画面の説明の数字と、同じ(screen125: 30ターン・目標 6,000・エリアは3つでパワーアップ、4つで制覇)");
  assert.deepEqual([C.price, C.toll, C.levelMul, C.pay], [{ 1: 100, 2: 120, 3: 150, 4: 180, 5: 220 }, { 1: 70, 2: 95, 3: 130, 4: 175, 5: 230 }, [0, 1, 2, 3.5], { base: 200, perLevel: 100, valueRate: 0.1 }]);
});

test("ボード: 毎ターン、サイコロを2つ振って、えらぶ(ひとりだけ最下位は3つ)。2度押しは1回", () => {
  let st = B.boardNew(brows(), [], fixed(0)); place(st, 5, 3); // 角(5番)の3つ手前
  let r = B.boardAct(st, { a: "roll", seq: 0 }, queue(2, 4)); assert.deepEqual(r.events, [{ t: "roll", p: 0, dice: [3, 5] }]); assert.deepEqual(st.wait, { type: "pick", dice: [3, 5] }); assert.equal(st.seq, 1);
  assert.throws(() => B.boardAct(st, { a: "roll", seq: 1 }, fixed(1)), B.BoardError); assert.throws(() => B.boardAct(st, { a: "pick", i: 2, seq: 1 }, fixed(1)), B.BoardError, "無いサイコロは、えらべない"); assert.throws(() => B.boardAct(st, { a: "pick", seq: 1 }, fixed(1)), B.BoardError);
  const dup = B.boardAct(st, { a: "pick", i: 0, seq: 0 }, fixed(1)); assert.deepEqual(dup, { events: [], stale: true }, "古い番号の操作は、何もしない"); assert.equal(st.wait.type, "pick");
  r = B.boardAct(st, { a: "pick", i: 1, seq: 1 }, fixed(1)); assert.deepEqual(r.events.slice(0, 2), [{ t: "pick", p: 0, d: 5, i: 1 }, { t: "move", p: 0, from: 2, to: 7, d: 5 }], "えらんだサイコロの目だけ、進む"); assert.equal(st.players[0].pos, 7);
  assert.deepEqual(B.boardAct(st, { a: "pick", i: 1, seq: 1 }, fixed(1)), { events: [], stale: true }, "同じ操作が2度来ても、進むのは1回");
  // ひとりだけ最下位の人は、3つ。CPU は、その場でえらんで進む(roll に pick が付く)
  st = B.boardNew(brows(), [], fixed(0)); st.turn = 2; st.players[0].coins = 300; r = B.boardAct(st, { a: "roll", seq: 0 }, queue(0, 1, 2)); assert.deepEqual(st.wait, { type: "pick", dice: [1, 2, 3] }); assert.throws(() => B.boardAct(st, { a: "pick", i: 3, seq: st.seq }, fixed(1)), B.BoardError);
  r = B.boardAct(st, { a: "pick", i: 2, seq: st.seq }, fixed(1)); assert.equal(st.wait.type, "buy"); r = B.boardAct(st, { a: "pass", seq: st.seq }, fixed(1)); const cpu = r.events.filter((e) => e.t === "roll"); assert.equal(cpu.length, 3); assert.ok(cpu.every((e) => e.p > 0 && e.dice.length === 2 && (e.pick === 0 || e.pick === 1)));
  assert.equal(st.cur, 0, "CPU 3人が動いて、また自分の番"); assert.equal(st.turn, 3);
});

test("ボード: 買う(カードがあれば2割引き・はじめから2段)・見送る・通行料(段・エリア・主役)・自分のマス・増資", () => {
  const C = B.BOARD, probe = B.boardNew(brows(), [], fixed(1)), cardSq = stockAt(probe, (x) => x.k >= 3), mk = () => B.boardNew(brows(), [probe.sq[cardSq].id], fixed(1)); // サイコロは、いつも 2
  // カードがある銘柄を買う
  let st = mk(), i = cardSq, k = st.sq[i].k; place(st, i, 2);
  let r = turn(st, fixed(1)); assert.deepEqual(st.wait, { type: "buy", sq: i, cost: Math.round(C.price[k] * 0.8), off: true, sale: false, lv: 2 }); assert.deepEqual(r.events.map((e) => e.t), ["roll", "pick", "move"]);
  const c0 = st.players[0].coins; r = B.boardAct(st, { a: "buy", seq: st.seq }, fixed(1)); assert.equal(st.sq[i].owner, 0); assert.equal(st.sq[i].lv, 2); const bought = r.events[0];
  assert.deepEqual([bought.t, bought.cost, bought.lv, bought.n, bought.coins], ["buy", Math.round(C.price[k] * 0.8), 2, 1, c0 - Math.round(C.price[k] * 0.8)]); assert.deepEqual(bought.at, [[i, C.toll[k] * 2]], "買ったあとの通行料が、できごとに付く");
  assert.equal(B.boardValue(st, i), C.price[k] + Math.round(C.price[k] * C.upRate), "マスの価値は、値引き前の値段 + 増資の分"); assert.equal(st.cur, 0); assert.equal(st.turn, 2);
  // カードが無い銘柄: 値引きなし・1段。見送ると、何も変わらない
  st = mk(); i = stockAt(st, (x) => !st.players[0].hand.some((h) => h.id === x.id)); place(st, i, 2); turn(st, fixed(1)); assert.deepEqual([st.wait.cost, st.wait.off, st.wait.lv], [C.price[st.sq[i].k], false, 1]);
  r = B.boardAct(st, { a: "pass", seq: st.seq }, fixed(1)); assert.equal(st.sq[i].owner, -1); assert.equal(r.events[0].t, "pass"); assert.equal(st.players[0].coins, C.coins);
  assert.throws(() => B.boardAct(st, { a: "buy", seq: st.seq }, fixed(1)), B.BoardError, "サイコロを振る前に、買うことはできない");
  // 通行料: 段で上がる(1・2・3.5倍)。同じエリアに 3つ持つとパワーアップで2倍、4つ全部で制覇の3倍。2つでは、上がらない(screen125)
  st = mk(); i = stockAt(st, (x, n) => x.k === 3 && n > 6); own(st, i, 2, 2); place(st, i, 2); st.players[0].coins = 9000; r = turn(st, fixed(1));
  let toll = mine(r, "toll"); assert.deepEqual([toll.amt, toll.full, toll.to, toll.area, toll.star, toll.coins], [C.toll[3] * 2, 260, 2, 1, false, 9000 - 260]);
  for (const [n, mul] of [[2, 1], [3, 2], [4, 3]]) { st = mk(); i = 12; const kk = st.sq[i].k; for (const j of [11, 12, 13, 14].slice(0, n)) own(st, j, 2, 1); if (n < 2) own(st, i, 2, 1); own(st, i, 2, 3); place(st, i, 2); st.players[0].coins = 9000;
    assert.equal(B.boardAreaCount(st, i), n); assert.equal(B.boardToll(st, i), Math.round(C.toll[kk] * 3.5 * mul)); toll = mine(turn(st, fixed(1)), "toll"); assert.deepEqual([toll.amt, toll.area], [Math.round(C.toll[kk] * 3.5 * mul), n]); }
  // 「きょうの主役」の銘柄は、決めたターンまで2倍
  st = mk(); i = stockAt(st, (x, n) => x.k === 3 && n > 6); own(st, i, 2, 1); st.star = { id: st.sq[i].id, until: 1 }; assert.equal(B.boardToll(st, i), C.toll[3] * 2); st.turn = 2; assert.equal(B.boardToll(st, i), C.toll[3]);
  // 自分のマス: 段で決まる通行料の半分をもらう(エリアの倍率は、掛けない)。そのあとで、増資をえらべる(1段ずつ、3段まで)
  st = mk(); i = 12; k = st.sq[i].k; own(st, 11, 0, 1); own(st, i, 0, 2); place(st, i, 2); r = turn(st, fixed(1)); let h = mine(r, "home");
  assert.deepEqual([h.sq, h.gain, h.coins], [i, Math.round(C.toll[k] * 2 * 0.5), C.coins + C.toll[k]]); assert.equal(B.boardHome(st, i), C.toll[k]); assert.deepEqual(st.wait, { type: "up", sq: i, cost: Math.round(C.price[k] * C.upRate), lv: 3 });
  r = B.boardAct(st, { a: "up", seq: st.seq }, fixed(1)); assert.equal(st.sq[i].lv, 3); assert.deepEqual([r.events[0].t, r.events[0].lv, r.events[0].cost], ["up", 3, Math.round(C.price[k] * C.upRate)]); assert.deepEqual(r.events[0].at.find((x) => x[0] === i), [i, Math.round(C.toll[k] * 3.5)], "エリアに2つでは、倍にならない");
  st = mk(); i = 12; own(st, i, 0, 3); place(st, i, 2); r = turn(st, fixed(1)); assert.equal(mine(r, "home").sq, i); assert.ok(!r.events.some((e) => e.t === "up")); assert.equal(st.cur, 0, "3段のマスは、もう増資できない(コインは、もらえる)");
  st = mk(); i = 12; own(st, i, 0, 1); place(st, i, 2); turn(st, fixed(1)); r = B.boardAct(st, { a: "pass", seq: st.seq }, fixed(1)); assert.equal(r.events[0].t, "keep"); assert.equal(st.sq[i].lv, 1, "増資しない、もえらべる");
});

test("ボード: 買い取り(価値の2.5倍)・エリアの独占・払えないときは、マスを半額で手放す・それでも足りないと倒産", () => {
  const C = B.BOARD, mk = () => B.boardNew(brows(), [], fixed(1));
  // ほかの人のマスで、通行料を払ったあと: 割高な値段で、買い取れる(段は、そのまま。お金は、もとの持ち主へ)
  let st = mk(), i = 12, k = st.sq[i].k; own(st, i, 2, 2); place(st, i, 2); st.players[0].coins = 5000; let r = turn(st, fixed(1)); const value = C.price[k] + Math.round(C.price[k] * C.upRate), cost = Math.round(value * 2.5);
  assert.equal(B.boardTake(st, i), cost); assert.deepEqual(st.wait, { type: "take", sq: i, cost, from: 2 }); const c0 = st.players[0].coins, o0 = st.players[2].coins;
  assert.throws(() => B.boardAct(st, { a: "buy", seq: st.seq }, fixed(1)), B.BoardError); r = B.boardAct(st, { a: "take", seq: st.seq }, fixed(1)); const tk = r.events[0];
  assert.deepEqual([tk.t, tk.p, tk.from, tk.sq, tk.cost, tk.coins, tk.toCoins, tk.n], ["take", 0, 2, i, cost, c0 - cost, o0 + cost, 1]); assert.deepEqual([st.sq[i].owner, st.sq[i].lv], [0, 2]);
  st = mk(); own(st, i, 2, 1); place(st, i, 2); st.players[0].coins = 5000; turn(st, fixed(1)); r = B.boardAct(st, { a: "pass", seq: st.seq }, fixed(1)); assert.equal(r.events[0].t, "keep"); assert.equal(st.sq[i].owner, 2, "買い取らない、もえらべる");
  st = mk(); own(st, i, 2, 1); place(st, i, 2); st.players[0].coins = C.toll[k] + 10; turn(st, fixed(1)); assert.equal(st.wait?.type === "take", false, "コインが足りなければ、買い取りは出ない");
  // エリアの4つめを手に入れると、独占(知らせが出る)。買っても、買い取っても
  st = mk(); for (const j of [11, 13, 14]) own(st, j, 0, 1); own(st, 12, 2, 1); place(st, 12, 2); st.players[0].coins = 5000; turn(st, fixed(1)); r = B.boardAct(st, { a: "take", seq: st.seq }, fixed(1));
  assert.deepEqual(r.events.slice(0, 2).map((e) => [e.t, e.p]), [["take", 0], ["mono", 0]]); assert.equal(r.events[1].area, 2); assert.equal(r.events[0].n, 4); assert.equal(B.boardToll(st, 12), C.toll[st.sq[12].k] * 3, "制覇すると、通行料 3倍(screen125。前は5倍)");
  st = mk(); for (const j of [11, 13, 14]) own(st, j, 0, 1); place(st, 12, 2); turn(st, fixed(1)); r = B.boardAct(st, { a: "buy", seq: st.seq }, fixed(1)); assert.deepEqual(r.events.slice(0, 2).map((e) => e.t), ["buy", "mono"]); assert.equal(r.events[0].at.length, 4);
  // 払えないとき: 自分のマスを、価値の小さい順に、価値の半分で手放す(足りるまで)。足りれば、ゲームは続く
  st = mk(); const big = st.sq.findIndex((x, n) => x.kind === "stock" && x.k === 5 && n >= 6), rest = st.sq.map((x, n) => n).filter((n) => st.sq[n].kind === "stock" && n !== big && st.sq[n].area !== st.sq[big].area), a1 = rest.find((n) => st.sq[n].k === 1), a2 = rest.find((n) => st.sq[n].k === 2), a3 = rest.find((n) => st.sq[n].k === 3 && st.sq[n].area !== st.sq[a2].area);
  assert.ok(big >= 6 && a1 >= 0 && a2 >= 0 && a3 >= 0); own(st, big, 2, 3); own(st, a1, 0, 1); own(st, a2, 0, 1); own(st, a3, 0, 2); st.players[0].coins = 700; place(st, big, 2); // 通行料は 230 × 3.5 = 805。スタートは、通らない
  r = turn(st, fixed(1)); const sells = r.events.filter((e) => e.t === "sell" && e.p === 0), toll = mine(r, "toll");
  assert.deepEqual(sells.map((e) => [e.sq, e.gain]), [[a1, 50], [a2, 60]], "安いマスから。805 に届いたら、そこでやめる"); assert.deepEqual([st.sq[a1].owner, st.sq[a1].lv, st.sq[a2].owner, st.sq[a3].owner], [-1, 0, -1, 0]);
  assert.deepEqual([toll.full, toll.amt, toll.coins], [805, 805, 5]); assert.equal(st.bust, -1); assert.ok(!r.events.some((e) => e.t === "bust")); assert.equal(st.over, false);
  // 手放しても足りない: あるだけ払って、倒産。その場で、おしまい(倒産した人が最下位。のこりは、総資産の順)
  st = mk(); own(st, big, 2, 3); own(st, a1, 0, 1); st.players[0].coins = 100; st.players[1].coins = 50; place(st, big, 2); const o1 = st.players[2].coins;
  r = turn(st, queue(1, 1)); assert.deepEqual(r.events.map((e) => e.t), ["roll", "pick", "move", "sell", "toll", "bust", "end"]); const tl = r.events[4];
  assert.deepEqual([tl.full, tl.amt, tl.coins, tl.toCoins], [805, 150, 0, o1 + 150]); assert.equal(st.over, true); assert.equal(st.bust, 0); assert.equal(st.turn, 1, "ターンの途中でも、そこで終わる"); assert.equal(st.cur, 0, "CPU は、もう動かない");
  assert.deepEqual(st.rank.map((x) => x.p), [2, 3, 1, 0], "倒産した人が最下位。のこりは、総資産の順"); assert.deepEqual([r.events[6].rank, r.events[6].bust, r.events[6].win], [st.rank, 0, -1]); const v = B.boardView(st); assert.deepEqual([v.over, v.bust, v.win, v.players[0].rank, v.players[0].assets], [true, 0, -1, 4, 0]);
  assert.deepEqual(B.boardAct(st, { a: "roll", seq: st.seq }, fixed(1)), { events: [], stale: true }); assert.equal(B.boardView(mk()).bust, -1);
  // CPU が倒産しても、その場でおしまい(人の番は、もう来ない)
  st = mk(); const m5 = own(st, big, 0, 3); st.players[1].pos = (m5 - 2 + 20) % 20; st.players[1].coins = 30; place(st, 10, 2); r = turn(st, queue(1, 1, 3)); // 自分は、角(10番)で「おこづかい」
  assert.deepEqual(r.events.slice(-3).map((e) => [e.t, e.p]), [["toll", 1], ["bust", 1], ["end", undefined]]); assert.equal(st.bust, 1); assert.equal(st.over, true); assert.equal(st.rank[3].p, 1);
});

/** サイコロのえらび方(テスト用): 通行料の安い方 */
const cheap = (g, w, C = B.BOARD) => { let best = 0, bs = Infinity; w.dice.forEach((d, n) => { const to = (g.players[0].pos + d) % C.squares, q = g.sq[to], t = q.kind === "stock" && q.owner > 0 ? B.boardToll(g, to, C) : 0; if (t < bs) { bs = t; best = n; } }); return best; };

test("ボード: スタートを通るたびに、レベルが上がって給料。総資産が目標に届いてスタートに戻ると、その場で勝ち。届かなければ30ターンで終わり", () => {
  const C = B.BOARD, mk = () => B.boardNew(brows(), [], fixed(1));
  // 給料 = 200 + 100 × レベル + 持っているマスの価値の1割
  let st = mk(); st.players[0].pos = 19; own(st, 12, 0, 2); const val = B.boardValue(st, 12); let r = turn(st, fixed(1)); const lap = mine(r, "lap");
  assert.deepEqual([lap.pay, lap.lv, lap.coins], [200 + 100 * 1 + Math.round(val * 0.1), 2, C.coins + 300 + Math.round(val * 0.1)]); assert.equal(st.players[0].lv, 2); assert.equal(B.boardPay(st, 0), 200 + 100 * 2 + Math.round(val * 0.1), "つぎは、レベルの分だけ増える");
  // 目標に届いている人が、スタートを通ると、その場で勝ち(ほかの人のほうが総資産が多くても、1位)
  st = mk(); st.players[0].pos = 19; st.players[0].coins = C.goal - 250; st.players[2].coins = 9000; r = turn(st, fixed(1));
  assert.deepEqual(r.events.map((e) => e.t), ["roll", "pick", "move", "lap", "goal", "end"]); assert.equal(st.win, 0); assert.equal(st.over, true); assert.deepEqual(st.rank.map((x) => x.p), [0, 2, 1, 3]); assert.equal(B.boardView(st).win, 0); assert.equal(st.cur, 0);
  st = mk(); st.players[0].pos = 19; st.players[0].coins = C.goal - 400; r = turn(st, fixed(1)); assert.equal(st.win, -1, "給料をもらっても届かなければ、つづく"); assert.ok(!r.events.some((e) => e.t === "goal"));
  // 総資産が、はじめて目標に届いたときに、知らせを1回(スタートに戻るまでは、まだ勝ちではない)
  st = mk(); place(st, 10, 2); st.players[0].coins = C.goal - 50; r = turn(st, queue(1, 1, 2)); assert.deepEqual(r.events.filter((e) => e.t === "reach").map((e) => e.p), [0]); assert.equal(st.over, false); assert.equal(st.players[0].reached, true);
  r = turn(st, fixed(1)); assert.ok(!r.events.some((e) => e.t === "reach" && e.p === 0), "知らせは、1回だけ");
  // さいごまで遊ぶ(たねを変えて、何百ゲームか): 目標で終わる・上限のターンで終わる・倒産で終わる。コインは、0 より下にならない
  // 遊び方: サイコロは、通行料の安い方をえらぶ(cheap。画面に通行料が出ているので、人はふつうそうする)。買える・増資できるものは、全部
  const full = (seed0, smart) => { let seed = seed0; const rr = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; }; const g = B.boardNew(brows(), ["s0", "s1"], rr); let guard = 0; const types = new Set();
    while (!g.over && guard++ < 400) { const w = g.wait, a = !w ? { a: "roll" } : w.type === "pick" ? { a: "pick", i: cheap(g, w) } : { a: smart && w.type === "take" ? "pass" : w.type }; const out = B.boardAct(g, { ...a, seq: g.seq }, rr); for (const e of out.events) types.add(e.t); assert.ok(g.players.every((p) => p.coins >= 0), "コインは、0 より下にならない"); }
    return { g, types, rr }; };
  const ends = { goal: [], cap: [], bust: [] }, seen = new Set(); for (let sd = 1; sd <= 300; sd++) { const x = full(sd, sd % 2 === 0); for (const t of x.types) seen.add(t); ends[x.g.win >= 0 ? "goal" : x.g.bust >= 0 ? "bust" : "cap"].push(x); assert.equal(x.g.over, true); }
  assert.ok(ends.goal.length >= 200, `たいていは、だれかが目標に届いて終わる(300ゲーム中 ${ends.goal.length})`); assert.ok(ends.bust.length >= 3 && ends.bust.length <= 60, `倒産で終わるのは、ときどき(${ends.bust.length})`); assert.ok(ends.cap.length >= 1, "上限のターンで終わることも、ある");
  const lens = [...ends.goal, ...ends.cap, ...ends.bust].map((y) => y.g.turn).sort((a, b) => a - b); assert.ok(lens[150] >= 20 && lens[150] <= 30 && lens[30] >= 15, `30ターンの長さを、ほぼ使う(まん中 ${lens[150]}ターン・早い1割 ${lens[30]}ターン)`);
  const monos = [...ends.goal, ...ends.cap, ...ends.bust].filter((y) => y.types.has("mono")).length; assert.ok(monos >= 30 && monos <= 200, `エリアの制覇は、ときどき起きる(300ゲーム中 ${monos})`);
  for (const t of ["roll", "pick", "move", "lap", "goal", "reach", "buy", "up", "take", "pass", "home", "toll", "card", "turn", "end"]) assert.ok(seen.has(t), `できごと ${t} が出る`);
  let x = ends.goal[0].g; assert.equal(x.rank[0].p, x.win); assert.ok(B.boardAssets(x, x.win) >= C.goal); assert.ok(x.turn <= C.turns); assert.deepEqual(x.rank.map((y) => y.rank), [1, 2, 3, 4]); assert.ok(x.rank.slice(1).every((y, n) => n === 0 || x.rank[n].assets >= y.assets));
  x = ends.cap[0].g; assert.equal(x.turn, C.turns); assert.deepEqual([x.win, x.bust], [-1, -1]); assert.ok(x.rank.every((y, n) => n === 0 || x.rank[n - 1].assets >= y.assets)); assert.deepEqual(x.rank.map((y) => y.assets), x.rank.map((y) => B.boardAssets(x, y.p)));
  x = ends.bust[0].g; assert.equal(x.rank[3].p, x.bust); assert.equal(x.players[x.bust].coins, 0); assert.ok(!x.sq.some((y) => y.owner === x.bust), "倒産した人のマスは、残らない"); assert.deepEqual(B.boardAct(x, { a: "roll", seq: x.seq }, ends.bust[0].rr), { events: [], stale: true });
  const v = B.boardView(ends.cap[0].g); assert.equal(v.over, true); assert.equal(v.goal, C.goal); assert.ok(v.sq.filter((y) => y.kind === "stock").every((y) => y.tolls.length === 3 && y.tolls[0] < y.tolls[1] && y.tolls[1] < y.tolls[2] && y.t1 === C.toll[y.k] && y.take === Math.round(B.boardValue(ends.cap[0].g, v.sq.indexOf(y)) * 2.5)));
  assert.deepEqual([v.areaMul, v.levelMul, v.takeMul, v.starMul], [C.areaMul, C.levelMul, C.takeMul, C.starMul]); assert.ok(v.players.every((p) => p.lv >= 1 && p.pay >= 300));
});

test("ボード: できごとカード(角の3マス)。8種類。「きょうの主役」「追い風」は、その日の値動きで決まる", () => {
  const C = B.BOARD, mk = () => B.boardNew(brows(), [], fixed(1)), draw = (st, v, more = []) => turn(place(st, 10, 2), queue(1, 1, v, ...more)); // 角(10番)に止まって、カードの番号 v を引く
  assert.deepEqual(C.cards, [["again", 2], ["gift", 2], ["collect", 2], ["star", 3], ["tide", 2], ["sale", 1], ["fee", 1], ["nap", 1]]); assert.deepEqual([C.gift, C.collect, C.tide, C.feeRate], [100, 60, 40, 0.1]);
  // もう1回: つづけて、サイコロを振る(えらぶのを待つ)
  let st = mk(), r = draw(st, 0); let c = mine(r, "card"); assert.deepEqual([c.card, c.sq, c.coins], ["again", 10, C.coins]); assert.equal(r.events.filter((e) => e.t === "roll" && e.p === 0).length, 2); assert.equal(st.wait.type, "pick"); assert.equal(st.cur, 0);
  // おこづかい: 100 × レベル
  st = mk(); st.players[0].lv = 3; c = mine(draw(st, 2), "card"); assert.deepEqual([c.card, c.gain, c.coins], ["gift", 300, C.coins + 300]);
  // あつまれ: みんなから 60 ずつ(持っている分まで)
  st = mk(); st.players[3].coins = 20; st.players[3].pos = 6; c = mine(draw(st, 4), "card"); assert.deepEqual([c.card, c.gain, c.coins], ["collect", 140, C.coins + 140]); assert.deepEqual(c.from, [{ p: 1, amt: 60, coins: C.coins - 60 }, { p: 2, amt: 60, coins: C.coins - 60 }, { p: 3, amt: 20, coins: 0 }]); assert.equal(st.bust, -1, "カードでは、倒産しない");
  // きょうの主役: きょうの色がいちばん強い(同じなら、値動きの大きい)銘柄のマスは、つぎのターンまで、通行料が2倍
  st = mk(); st.turn = 4; c = mine(draw(st, 6), "card"); const top = st.sq.filter((x) => x.kind === "stock").sort((a, b) => b.k - a.k || Math.abs(b.ch) - Math.abs(a.ch))[0];
  assert.deepEqual([c.card, c.id, c.symbol, c.ch, c.mul, c.until], ["star", top.id, top.symbol, top.ch, 2, 5]); assert.equal(top.id, "s0"); assert.deepEqual(st.star, { id: "s0", until: 5 }); const si = st.sq.findIndex((x) => x.id === "s0"); own(st, si, 2, 1);
  st.turn = 5; assert.equal(B.boardToll(st, si), C.toll[5] * 2); assert.equal(B.boardView(st).sq[si].star, true); assert.deepEqual(B.boardView(st).star, { id: "s0", until: 5 }); st.turn = 6; assert.equal(B.boardToll(st, si), C.toll[5]); assert.equal(B.boardView(st).star, null);
  // 追い風: きょう プラスの銘柄のマスを持っている数 × 40(1つも無くても、40)
  st = mk(); const ups = st.sq.map((x, n) => n).filter((n) => st.sq[n].kind === "stock" && st.sq[n].ch > 0).slice(0, 3), down = st.sq.findIndex((x) => x.kind === "stock" && x.ch < 0); for (const n of ups) own(st, n, 0, 1); own(st, down, 0, 1);
  c = mine(draw(st, 9), "card"); assert.deepEqual([c.card, c.n, c.gain], ["tide", 3, 120]); st = mk(); c = mine(draw(st, 10), "card"); assert.deepEqual([c.n, c.gain], [0, 40]);
  // 半額券: つぎに買うマスが、半額(買ったら、なくなる)
  st = mk(); c = mine(draw(st, 11), "card"); assert.equal(c.card, "sale"); assert.equal(st.players[0].sale, true); assert.equal(B.boardView(st).players[0].sale, true); const bi = stockAt(st, (x, n) => n > 11 && x.owner < 0 && !st.players[0].hand.some((h) => h.id === x.id)); assert.equal(B.boardPrice(st, 0, bi), Math.round(C.price[st.sq[bi].k] * 0.5));
  st.players[0].pos = bi - 2; r = turn(st, fixed(1)); assert.deepEqual([st.wait.type, st.wait.sale, st.wait.cost], ["buy", true, Math.round(C.price[st.sq[bi].k] * 0.5)]); B.boardAct(st, { a: "buy", seq: st.seq }, fixed(1)); assert.equal(st.players[0].sale, false);
  // 手数料: 手もとのコインの1割
  st = mk(); st.players[0].coins = 1234; c = mine(draw(st, 12), "card"); assert.deepEqual([c.card, c.amt, c.coins], ["fee", 123, 1111]);
  // おやすみ: つぎの自分の番まで、自分のマスでは、だれも払わなくてよい
  st = mk(); const ni = own(st, 2, 0, 3); r = draw(st, 13); c = mine(r, "card"); assert.equal(c.card, "nap"); assert.equal(st.players[0].nap, true); assert.equal(B.boardToll(st, ni), 0); assert.equal(B.boardView(st).players[0].nap, true);
  assert.ok(r.events.filter((e) => e.t === "free" && e.to === 0 && e.sq === ni).length >= 1, "CPU は、2番のマスに止まっても、払わない"); assert.ok(!r.events.some((e) => e.t === "toll" && e.to === 0)); B.boardAct(st, { a: "roll", seq: st.seq }, fixed(1)); assert.equal(st.players[0].nap, false, "つぎの自分の番で、もとにもどる");
});

test("ボードの窓口: 始める・見る・進める。遊びかけは、動いている間だけ覚える。記録は、書かない", async () => {
  const { cg } = fakeCg(), rows = (await stockFetchFull(cg)).rows.filter((r) => r.ok); let t = Date.now(), open = true, on = true, at = () => t;
  const api = tryApi({ cg, lineup: () => rows, asOf: at, logos: () => true, on: () => open, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", board: { on: () => on } }, { rand: fixed(1), now: () => t });
  assert.equal(api.list().board, true);
  const g = await api.board.start([rows[0].id, "nope", ...Array(40).fill(rows[1].id)]); assert.equal(g.day, 0); assert.equal(g.mkt, null, "日ごとの値段の覚え書き(hist)を渡さなければ、値動きなし"); assert.match(g.id, /^[\w-]{16}$/); assert.equal(g.sq.length, 20); assert.equal(g.seq, 0); assert.deepEqual(g.events, []); assert.equal(g.players[0].hand.length, 5); assert.equal(api.board.count(), 1);
  assert.ok(g.sq.filter((x) => x.kind === "stock").every((x) => rows.some((r) => r.id === x.id)), "マスは、いまの中身の銘柄"); assert.ok(!JSON.stringify(g).includes(A(0).slice(0, 8)), "トークンのアドレスは、出さない");
  const a1 = api.board.act(g.id, { a: "roll", seq: 0 }); assert.deepEqual(a1.events.map((e) => e.t), ["roll"]); assert.equal(a1.wait.type, "pick"); assert.equal(a1.id, g.id); assert.equal(a1.goal, B.BOARD.goal);
  const same = api.board.view(g.id); assert.equal(same.seq, a1.seq); assert.deepEqual(same.events, []);
  const stale = api.board.act(g.id, { a: "roll", seq: 99 }); assert.equal(stale.stale, true); assert.deepEqual(stale.events, []);
  assert.throws(() => api.board.act("nope", { a: "roll", seq: 0 }), (e) => e instanceof TryError && e.status === 404); assert.throws(() => api.board.view(""), (e) => e.status === 404);
  assert.throws(() => api.board.act(g.id, { a: "dance", seq: a1.seq }), (e) => e.explained && e.status === 400, "決まりに無い操作は、断る");
  // 古いゲームは、消す。データが古いとき・閉じているときは、始められない
  t += B.BOARD.ttlMs + 1; const g2 = await api.board.start([]); assert.equal(api.board.count(), 1); assert.throws(() => api.board.view(g.id), (e) => e.status === 404); assert.equal(api.board.view(g2.id).seq, 0);
  const old = t; t += S.STOCK_DATA.staleMs + 1; const stale2 = tryApi({ cg, lineup: () => rows, asOf: () => old, logos: () => true, on: () => true, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", board: { on: () => true } }, { now: () => t });
  await assert.rejects(() => stale2.board.start([]), (e) => e.status === 503);
  on = false; assert.equal(api.list().board, false); await assert.rejects(() => api.board.start([]), (e) => e.status === 404); assert.throws(() => api.board.act(g2.id, { a: "roll", seq: 0 }), (e) => e.status === 404); on = true;
  open = false; await assert.rejects(() => api.board.start([]), (e) => e.status === 404); open = true;
  assert.equal(tryApi({ cg, lineup: () => rows, asOf: at, logos: () => true, on: () => true, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app" }).list().board, false, "ボードの設定が無ければ、出さない");
});

// ---- エリアのパワーアップと制覇・30ターン(screen125)
test("ボード × エリア: 同じ人が3つ持つとパワーアップ(3マスとも通行料2倍)。2つに減ると、元にもどる。4つ全部で制覇(3倍 + 持っている間、総資産に 500)。くずされると、ボーナスも消える", () => {
  const C = B.BOARD, mk = () => B.boardNew(brows(), [], fixed(1)), T = (st, i) => C.toll[st.sq[i].k] * C.levelMul[st.sq[i].lv];
  assert.deepEqual([C.areaMul, C.areaBonus, C.turns, C.goal], [[1, 1, 1, 2, 3], 500, 30, 6000]);
  // 2つ持っている: 通行料は、そのまま。3つめを買うと、パワーアップ(できごとの n が 3。at に、3マスの新しい通行料 = 2倍)
  let st = mk(); own(st, 11, 0, 1); own(st, 13, 0, 2); assert.deepEqual([11, 13].map((i) => B.boardToll(st, i)), [T(st, 11), T(st, 13)], "2つでは、上がらない"); assert.deepEqual(B.boardAreas(st, 0), []); assert.equal(B.boardBonus(st, 0), 0);
  place(st, 12, 2); st.players[0].coins = 5000; turn(st, fixed(1)); let r = B.boardAct(st, { a: "buy", seq: st.seq }, fixed(1)); const buy = r.events[0];
  assert.deepEqual([buy.t, buy.sq, buy.n], ["buy", 12, 3]); assert.deepEqual(buy.at, [11, 12, 13].map((i) => [i, Math.round(T(st, i) * 2)]), "3マスとも、2倍"); assert.ok(!r.events.some((e) => e.t === "mono"));
  let v = B.boardView(st); assert.deepEqual([11, 12, 13].map((i) => v.sq[i].toll), [11, 12, 13].map((i) => Math.round(T(st, i) * 2))); assert.deepEqual([v.areaMul, v.areaBonus, v.players[0].bonus, v.players[0].areas], [[1, 1, 1, 2, 3], 500, 0, []]);
  // 自分のマスに止まってもらうコインには、エリアの倍率を掛けない(前と同じ)
  assert.equal(B.boardHome(st, 13), Math.round(T(st, 13) * 0.5));
  // 4つめを買うと、制覇(できごと mono)。4マスとも3倍。持っている間、総資産に +500
  st.players[0].pos = 12; st.cur = 0; st.wait = null; r = turn(st, fixed(1)); r = B.boardAct(st, { a: "buy", seq: st.seq }, fixed(1));
  assert.deepEqual(r.events.slice(0, 2).map((e) => [e.t, e.p]), [["buy", 0], ["mono", 0]]); assert.deepEqual([r.events[0].n, r.events[1].area], [4, 2]); assert.deepEqual(r.events[0].at, [11, 12, 13, 14].map((i) => [i, Math.round(T(st, i) * 3)]));
  assert.deepEqual(B.boardAreas(st, 0), [2]); assert.equal(B.boardBonus(st, 0), 500); const own4 = [11, 12, 13, 14].reduce((n, i) => n + B.boardValue(st, i), 0); assert.equal(B.boardAssets(st, 0), st.players[0].coins + own4 + 500, "総資産 = コイン + マスの価値 + 制覇のボーナス");
  v = B.boardView(st); assert.deepEqual([v.players[0].bonus, v.players[0].areas, v.players[0].assets], [500, [2], st.players[0].coins + own4 + 500]); assert.ok(v.players.slice(1).every((p) => p.bonus === 0 && p.areas.length === 0));
  // ほかの人に1つ買い取られると、その場で、ボーナスが消えて、のこりの3マスは2倍にもどる
  own(st, 12, 2, st.sq[12].lv); assert.equal(B.boardBonus(st, 0), 0); assert.deepEqual(B.boardAreas(st, 0), []); assert.deepEqual([11, 13, 14].map((i) => B.boardToll(st, i)), [11, 13, 14].map((i) => Math.round(T(st, i) * 2))); assert.equal(B.boardToll(st, 12), T(st, 12), "買い取った人は、1つだけ");
  assert.equal(B.boardAssets(st, 0), st.players[0].coins + [11, 13, 14].reduce((n, i) => n + B.boardValue(st, i), 0));
  // 買い取り: できごとに、前の持ち主がエリアに持っていた数(was)。3つ → 2つ に減ると、前の持ち主のマスは、元の通行料にもどる(パワーダウン)
  st = mk(); for (const j of [11, 12, 13]) own(st, j, 2, 1); place(st, 12, 2); st.players[0].coins = 9000; r = turn(st, fixed(1)); let toll = mine(r, "toll"); assert.deepEqual([toll.amt, toll.area], [Math.round(T(st, 12) * 2), 3], "パワーアップ中のマスは、2倍を払う");
  r = B.boardAct(st, { a: "take", seq: st.seq }, fixed(1)); const tk = r.events[0]; assert.deepEqual([tk.t, tk.p, tk.from, tk.n, tk.was], ["take", 0, 2, 1, 3]); assert.deepEqual(tk.at, [11, 12, 13].map((i) => [i, T(st, i)]), "3マスとも、ふつうの通行料にもどる"); assert.equal(B.boardAreaCount(st, 11), 2);
  // 買い取って3つめ・4つめになれば、買い取った人が、パワーアップ・制覇
  st = mk(); for (const j of [11, 13]) own(st, j, 0, 1); own(st, 12, 2, 1); place(st, 12, 2); st.players[0].coins = 9000; turn(st, fixed(1)); r = B.boardAct(st, { a: "take", seq: st.seq }, fixed(1)); assert.deepEqual([r.events[0].n, r.events[0].was], [3, 1]); assert.deepEqual(r.events[0].at, [11, 12, 13].map((i) => [i, T(st, i) * 2]));
  // 売る(自分の番のはじめ): できごとに was。3つ → 2つ で、のこりは元にもどる。4つ → 3つ で、ボーナスが消える
  st = mk(); for (const j of [11, 12, 13, 14]) own(st, j, 0, 1); assert.equal(B.boardBonus(st, 0), 500); r = B.boardAct(st, { a: "sell", sq: 14, seq: st.seq }, fixed(1)); assert.deepEqual([r.events[0].t, r.events[0].was], ["sold", 4]); assert.equal(B.boardBonus(st, 0), 0); assert.deepEqual(r.events[0].at, [11, 12, 13].map((i) => [i, T(st, i) * 2]));
  r = B.boardAct(st, { a: "sell", sq: 13, seq: st.seq }, fixed(1)); assert.equal(r.events[0].was, 3); assert.deepEqual(r.events[0].at, [11, 12].map((i) => [i, T(st, i)]));
  // 払えなくて手放すとき(sell)にも、was が付く
  st = mk(); const big = st.sq.findIndex((x, n) => x.kind === "stock" && x.k === 5 && n >= 6), ar = st.sq[big].area === 2 ? 3 : 2, mineSq = st.sq.map((x, n) => n).filter((n) => st.sq[n].kind === "stock" && st.sq[n].area === ar).slice(0, 3); own(st, big, 2, 3); for (const j of mineSq) own(st, j, 0, 1); st.players[0].coins = 300; place(st, big, 2);
  r = turn(st, fixed(1)); const sells = r.events.filter((e) => e.t === "sell" && e.p === 0); assert.ok(sells.length >= 1); assert.equal(sells[0].was, 3, "手放す前は、3つ(パワーアップ中)"); assert.ok(sells.every((e) => Number.isInteger(e.was)));
  // 目標: 制覇のボーナスも、総資産に数える。ボーナスを入れて目標に届いていれば、スタートに戻ったときに勝ち。ボーナスが無ければ、届かない
  const lapPay = (g) => B.boardPay(g, 0);
  st = mk(); for (const j of [11, 12, 13, 14]) own(st, j, 0, 1); st.players[0].pos = 19; st.players[0].coins = 0; st.players[0].coins = C.goal - [11, 12, 13, 14].reduce((n, i) => n + B.boardValue(st, i), 0) - 500 - lapPay(st) + 5; r = turn(st, fixed(1));
  assert.deepEqual(r.events.filter((e) => ["lap", "goal", "end"].includes(e.t)).map((e) => e.t), ["lap", "goal", "end"]); assert.equal(st.win, 0); assert.ok(B.boardAssets(st, 0) >= C.goal && B.boardAssets(st, 0) - 500 < C.goal, "ボーナスの分で、届いた");
  st = mk(); for (const j of [11, 12, 13]) own(st, j, 0, 1); own(st, 14, 2, 1); st.players[0].pos = 19; st.players[0].coins = C.goal - [11, 12, 13].reduce((n, i) => n + B.boardValue(st, i), 0) - 500 - lapPay(st) + 5; r = turn(st, fixed(1)); assert.equal(st.win, -1, "3つ(パワーアップ)では、ボーナスは付かない"); assert.ok(!r.events.some((e) => e.t === "goal"));
  // さいごの順位も、ボーナスこみの総資産で
  st = mk(); for (const j of [11, 12, 13, 14]) own(st, j, 3, 1); st.players[3].coins = 800; st.players[1].coins = 1200; const rk = B.boardView(st).players.map((p) => [p.assets, p.rank]); assert.equal(rk[3][0], 800 + [11, 12, 13, 14].reduce((n, i) => n + B.boardValue(st, i), 0) + 500); assert.equal(rk[3][1], 1, "ボーナスで、1位");
});

// ---- 値動きの早送り(screen124)
test("値動きの早送り: 日ごとの値段(cgDaily)は、取引日(月〜金)の終わりの値段だけ。期間(marketWindow)は、つづいた取引日から、動きの大きい方をえらぶ", () => {
  const D = 86400e3, base = Date.UTC(2026, 5, 1) / D; assert.equal(new Date(base * D).getUTCDay(), 1, "2026年6月1日は、月曜");
  // 0時(UTC)の点は、前の日の終わりの値段。土・日の分は、入れない。きょうの途中の点・読めない点も、入れない
  const days = S.cgDaily({ prices: [...Array.from({ length: 15 }, (_, k) => [(base + k) * D, 100 + k]), [(base + 14) * D + 5 * 3600e3, 999], ["x", 1], [(base + 3) * D, -5], null] });
  assert.deepEqual(days.map((x) => x[0] - base), [0, 1, 2, 3, 4, 7, 8, 9, 10, 11]); assert.deepEqual(days.map((x) => x[1]), [101, 102, 103, 104, 105, 108, 109, 110, 111, 112]);
  // 1時間ごとの線でも、0時にいちばん近い点を取る(前後90分まで)
  assert.deepEqual(S.cgDaily({ prices: [[(base + 1) * D - 30 * 60e3, 7], [(base + 1) * D + 10 * 60e3, 8], [(base + 1) * D + 3 * 3600e3, 9]] }), [[base, 8]]); assert.deepEqual(S.cgDaily({}), []); assert.deepEqual(S.cgDaily(null), []);
  // 期間: n + 1 日ぶんの値段から、n 日ぶんの値動き(%)。となりの取引日が、あきすぎている所は、使わない
  const wk = (n) => Array.from({ length: n }, (_, k) => base + Math.floor(k / 5) * 7 + (k % 5)), flatp = (ds) => ds.map((d, k) => [d, 100 + k * 0.01]), wild = (ds) => ds.map((d, k) => [d, k < 20 ? 100 + k * 0.01 : 100 * (1 + (k % 2 ? 0.1 : -0.1))]);
  const ds = wk(40), hist = new Map([["a", wild(ds)], ["b", flatp(ds)], ["gap", [...flatp(ds.slice(0, 10)), ...flatp(ds.slice(30)).map(([d, v]) => [d + 70, v])]]]);
  const w = S.marketWindow(hist, ["a", "b", "zzz"], 12, fixed(0)); assert.ok(w); assert.equal(w.days.length, 12); assert.deepEqual([w.from, w.to], [w.days[0], w.days[11]]); assert.ok(w.days.every((d, j) => j === 0 || (d - w.days[j - 1] >= 1 && d - w.days[j - 1] <= S.HISTORY.maxGap)));
  assert.equal(w.ch.a.length, 12); assert.deepEqual(w.ch.zzz, Array(12).fill(0)); assert.deepEqual(w.flat, ["zzz"], "値段が無い銘柄は、動かさない");
  assert.ok(w.from >= ds[20], "よく動いた期間から、えらぶ"); assert.ok(w.ch.a.every((x) => Math.abs(x) > 15), JSON.stringify(w.ch.a)); assert.ok(w.ch.b.every((x) => Math.abs(x) < 0.1));
  const A = new Map(hist.get("a")), i0 = ds.indexOf(w.days[0]); assert.equal(w.ch.a[0], Math.round((A.get(ds[i0]) / A.get(ds[i0 - 1]) - 1) * 10000) / 100, "値動きは、前の取引日の終わりから");
  const picks = new Set(Array.from({ length: 30 }, (_, k) => S.marketWindow(hist, ["a", "b"], 12, (n) => k % n).from)); assert.ok(picks.size >= 5, "期間は、でたらめにえらぶ");
  assert.equal(S.marketWindow(hist, ["a", "b"], 12, fixed(0), { ...S.HISTORY, lively: 0.0001 }).from, S.marketWindow(hist, ["a", "b"], 12, (n) => 3 % n, { ...S.HISTORY, lively: 0.0001 }).from, "候補を1つにしぼれば、いつも同じ");
  assert.equal(S.marketWindow(new Map([["a", flatp(wk(12))]]), ["a"], 12, fixed(0)), null, "日数が足りなければ、使わない(13日ぶん要る)"); assert.ok(S.marketWindow(new Map([["a", flatp(wk(13))]]), ["a"], 12, fixed(0)));
  assert.equal(S.marketWindow(hist, ["x1", "x2", "a"], 12, fixed(0)), null, "値段のそろった銘柄が少なすぎれば、使わない(6割より少ない)"); assert.equal(S.marketWindow(new Map(), ["a"], 12, fixed(0)), null);
  const g = S.marketWindow(new Map([["gap", hist.get("gap")]]), ["gap"], 8, fixed(0)); assert.ok(g && g.days.every((d, j) => j === 0 || d - g.days[j - 1] <= S.HISTORY.maxGap), "あいた所を、またがない");
});

const winN = (n, over = {}) => ({ from: 20001, to: 20000 + n, days: Array.from({ length: n }, (_, d) => 20001 + d), ch: Object.fromEntries(brows().map((r, i) => [r.id, over[r.id] || Array.from({ length: n }, (_, d) => ((d + i) % 5) - 2)])) });
const win12 = (over = {}) => winN(12, over);
/** 1ターンぶん進める(人は、いつも見送る)。できごとを返す */
const adv = (st, rnd, C = B.BOARD) => { const t = st.turn, evs = []; let g = 0; while (!st.over && st.turn === t && g++ < 40) { const w = st.wait, a = !w ? { a: "roll" } : w.type === "pick" ? { a: "pick", i: 0 } : { a: "pass" }; evs.push(...B.boardAct(st, { ...a, seq: st.seq }, rnd, C).events); } return evs; };
/** 値動きの仕組みを見るための決まり(MK4): 12ターン・盤の上では4倍(数字を追いやすい)。いまの数字(30ターン・3倍)は、テストの中で、別に見る */
const MK4 = { ...B.BOARD, turns: 12, mkt: { ...B.BOARD.mkt, amp: 4 } };
/** さいごのターンまで遊ぶテスト用の決まり(だれも目標に届かない・倒産しない)。値段の決まりは、MK4 */
const LONG = { ...MK4, goal: 1e9, coins: 50000 };

test("ボード × 値動き: 1ターンが1日。株のマスの値段が、その日の値動き(盤の上では何倍か。1日の幅と、上下の限りつき)で動いて、買う値段・通行料・価値・買い取りの値段が上下する。先の日は、画面に渡さない", () => {
  const C = LONG, M = C.mkt; assert.deepEqual(M, { amp: 4, dayMax: 35, floor: 40, cap: 250, bet: 25, betMax: 200, cpuCall: 0.6 }); assert.deepEqual(B.BOARD.mkt, { ...M, amp: 3 }, "いまの数字: 盤の上では3倍(screen125。30ターンに合わせて、4倍から下げた)"); assert.equal(B.BOARD.turns, 30);
  // いまの数字でも、同じ仕組み: +5% の日は、盤では +15%(100 → 115)。−10% の日は −30%。30日ぶんを、そのまま使う
  { const L = B.boardNew(brows(), [], fixed(1), B.BOARD, winN(30, { s0: [5, -10, ...Array(28).fill(0)] })), q = L.sq.find((x) => x.id === "s0"); assert.deepEqual([q.px, q.line], [115, [100, 115]]); assert.equal(L.mk.days.length, 30); adv(L, fixed(1)); assert.equal(q.px, 80.5); assert.deepEqual(B.boardView(L).mkt, { amp: 3, bet: 25, betMax: 200 }); }
  const w = win12({ s0: [5, -10, 20, -20, 13.37, 0, 0, 0, 0, 0, 0, 0], s1: Array(12).fill(-20), s2: Array(12).fill(20), s3: Array(12).fill(0) }), st = B.boardNew(brows(), [], fixed(1), C, w);
  assert.equal(st.v, 4); assert.equal(st.day, 1); assert.equal(st.turn, 1); const at = (id) => st.sq.findIndex((x) => x.id === id), i0 = at("s0"), s0 = st.sq[i0], card = st.players[0].hand.some((h) => h.id === "s0") ? 0.8 : 1;
  // 1日め: +5% → 盤では +20% → 値段 120。はじめの日のできごとは、intro に入る(始めた答えに付ける)
  assert.deepEqual([s0.ch, s0.px, s0.line, s0.c24], [5, 120, [100, 120], 6]); assert.equal(st.intro.length, 1); assert.deepEqual([st.intro[0].t, st.intro[0].n, st.intro[0].moves.length], ["day", 1, 16]);
  assert.deepEqual(st.intro[0].moves.find((m) => m[0] === i0), [i0, 5, 120, Math.round(220 * 1.2 * card)], "できごとには、マスの番号・その日の値動き・盤の値段・買う値段(持ち主がいれば通行料)");
  assert.equal(B.boardPrice(st, 0, i0), Math.round(220 * 1.2 * card)); assert.equal(B.boardUpCost(st, i0), Math.round(220 * 0.6 * 1.2)); assert.equal(B.boardValue(st, i0), 0, "持ち主がいないマスの価値は 0");
  own(st, i0, 2, 2); assert.equal(B.boardToll(st, i0), Math.round(230 * 1.2 * 2)); assert.equal(B.boardValue(st, i0), Math.round(220 * 1.6 * 1.2)); assert.equal(B.boardTake(st, i0), Math.round(Math.round(220 * 1.6 * 1.2) * 2.5)); assert.equal(B.boardHome(st, i0), Math.round(230 * 1.2 * 2 * 0.5));
  assert.equal(B.boardAssets(st, 2), C.coins + Math.round(220 * 1.6 * 1.2), "総資産も、いまの値段で数える");
  // 画面に渡す形: きょうまでの分だけ。期間(from・to)も、先の日の値動きも、入らない
  let v = B.boardView(st, C), js = JSON.stringify(v); assert.equal(v.day, 1); assert.deepEqual(v.mkt, { amp: 4, bet: 25, betMax: 200 }); assert.deepEqual([v.sq[i0].px, v.sq[i0].ch, v.sq[i0].line, v.sq[i0].c24, v.sq[i0].value], [120, 5, [100, 120], 6, Math.round(220 * 1.6 * 1.2)]);
  assert.ok(!("mk" in v) && !("intro" in v) && !js.includes("13.37") && !js.includes("20001") && !js.includes("20012"), "先の日の値動きと、期間は、出さない"); assert.equal(v.sq[i0].t1, 276); assert.equal(v.sq[i0].toll, 552);
  // 2日め: −10% → 盤では −40% のはずが、1日の幅は 35% まで → 120 × 0.65 = 78。ターンが進むと、日も進む(できごと turn → day)
  let ev = adv(st, fixed(1), C); assert.equal(st.turn, 2); assert.equal(st.day, 2); const ti = ev.findIndex((e) => e.t === "turn"); assert.deepEqual([ev[ti].n, ev[ti + 1].t, ev[ti + 1].n], [2, "day", 2]);
  assert.deepEqual([s0.ch, s0.px, s0.line], [-10, 78, [100, 120, 78]]); assert.equal(ev[ti + 1].moves.find((m) => m[0] === i0)[3], B.boardToll(st, i0), "持ち主がいるマスは、通行料が付く");
  ev = adv(st, fixed(1), C); assert.equal(s0.px, 105.3, "3日め: +20% → +35% まで"); ev = adv(st, fixed(1), C); assert.equal(s0.px, 68.4, "4日め: −20% → −35% まで(小数1けた)");
  // 下げつづけても、40 より下にはならない。上げつづけても、250 より上にはならない。動かない銘柄は、100 のまま。同じ銘柄のマスは、同じ値段
  for (let k = 0; k < 4; k++) adv(st, fixed(1), C); assert.equal(st.day, 8); assert.equal(st.sq[at("s1")].px, 40); assert.equal(st.sq[at("s2")].px, 250); assert.equal(st.sq[at("s3")].px, 100);
  for (const id of new Set(st.sq.filter((x) => x.kind === "stock").map((x) => x.id))) { const same = st.sq.filter((x) => x.id === id); assert.ok(same.every((x) => x.px === same[0].px && x.ch === same[0].ch)); }
  assert.equal(B.boardPrice(st, 0, at("s2")) > B.boardPrice({ ...st, sq: st.sq.map((x) => ({ ...x, px: 100 })) }, 0, at("s2")), true);
  // 種明かし: おしまいのできごとと、おしまいのあとの様子にだけ、使った期間(遊んだ日まで)が入る
  let g = 0; const all = []; while (!st.over && g++ < 60) all.push(...adv(st, fixed(1), C)); const end = all[all.length - 1]; assert.equal(end.t, "end"); assert.equal(st.day, 12, "12ターンで、12日"); assert.deepEqual(end.mkt, { from: 20001, to: 20012, days: 12 }); assert.ok(st.sq.filter((x) => x.kind === "stock").every((x) => x.line.length === 13));
  v = B.boardView(st, C); assert.deepEqual(v.mkt, { amp: 4, bet: 25, betMax: 200, from: 20001, to: 20012, days: 12 }); assert.ok(!JSON.stringify(v).includes('"mk"'));
  // 早く終わったとき(ふつうの決まりで、3日めに倒産)は、遊んだ日までだけを明かす
  const early = B.boardNew(brows(), [], fixed(1), B.BOARD, w), evs = []; g = 0; while (!early.over && g++ < 60) evs.push(...adv(early, fixed(1))); assert.ok(early.day < 12, `day ${early.day}`); assert.deepEqual(evs[evs.length - 1].mkt, { from: 20001, to: 20001 + early.day - 1, days: early.day }); assert.ok(!JSON.stringify(B.boardView(early)).includes(String(20001 + early.day)), "遊ばなかった日は、出さない");
  // 「きょうの主役」「追い風」は、盤の「きょう」の値動きで決まる(値動きなしのときは、24時間の値動き)
  const s2 = B.boardNew(brows(), [], fixed(1), C, win12({ s5: [9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], s0: Array(12).fill(1) })); place(s2, 10, 2); const c = turn(s2, queue(1, 1, 6)).events.find((e) => e.t === "card"); assert.deepEqual([c.card, c.id, c.ch], ["star", "s5", 9], "いちばん動いたのは s5(色がいちばん強いのは s0)");
  // 12日より長い期間を渡しても、使うのは12日ぶん。数字でないものは 0
  const s3 = B.boardNew(brows(), [], fixed(1), C, { ...w, days: [...w.days, 20013, 20014], ch: { ...w.ch, s4: [1, "x", null, NaN, ...Array(20).fill(2)] } }); assert.equal(s3.mk.days.length, 12); assert.deepEqual(s3.mk.ch.s4.slice(0, 5), [1, 0, 0, 0, 2]); assert.equal(s3.mk.ch.s4.length, 12);
});

test("ボード × 値動き: 自分の番のはじめに、マスを「いまの価値」で売れる。「予想」を1つ置ける(当たれば、動いた分 × 25 コイン。外れれば、同じだけ払う。1日 200 まで。手もとのコインより多くは、払わない)", () => {
  const C = MK4, w = win12({ s0: [5, -10, 20, -20, 13.37, 0, 0, 0, 0, 0, 0, 0], s3: Array(12).fill(0) }), mk = () => B.boardNew(brows(), [], fixed(1), C, w), at = (st, id) => st.sq.findIndex((x) => x.id === id);
  // 売る: いまの価値が、そのままコインになる。マスは、だれのものでもなくなる。2度押しても、1回
  let st = mk(), i0 = at(st, "s0"); own(st, i0, 0, 2); const val = B.boardValue(st, i0), a0 = B.boardAssets(st, 0); assert.equal(val, Math.round(220 * 1.6 * 1.2));
  let r = B.boardAct(st, { a: "sell", sq: i0, seq: 0 }, fixed(1)); assert.deepEqual(r.events.map((e) => e.t), ["sold"]); assert.deepEqual([r.events[0].p, r.events[0].sq, r.events[0].gain, r.events[0].coins, r.events[0].price], [0, i0, val, 1000 + val, B.boardPrice(st, 0, i0)]);
  assert.deepEqual([st.sq[i0].owner, st.sq[i0].lv, st.players[0].coins, st.seq, st.cur, st.wait], [-1, 0, 1000 + val, 1, 0, null]); assert.equal(B.boardAssets(st, 0), a0, "売っても、総資産は変わらない(これから下がる分を、避けられる)");
  assert.deepEqual(B.boardAct(st, { a: "sell", sq: i0, seq: 0 }, fixed(1)), { events: [], stale: true }); assert.throws(() => B.boardAct(st, { a: "sell", sq: i0, seq: 1 }, fixed(1)), B.BoardError, "もう自分のマスではない");
  own(st, i0, 2, 1); assert.throws(() => B.boardAct(st, { a: "sell", sq: i0, seq: 1 }, fixed(1)), B.BoardError, "人のマスは、売れない"); for (const bad of [0, 5, -1, 99, "x", 1.5, undefined]) assert.throws(() => B.boardAct(st, { a: "sell", sq: bad, seq: 1 }, fixed(1)), B.BoardError);
  B.boardAct(st, { a: "roll", seq: 1 }, fixed(1)); own(st, 12, 0, 1); assert.throws(() => B.boardAct(st, { a: "sell", sq: 12, seq: st.seq }, fixed(1)), B.BoardError, "サイコロを振ったあとは、売れない"); assert.throws(() => B.boardAct(st, { a: "bet", sq: 12, dir: 1, seq: st.seq }, fixed(1)), B.BoardError);
  // 予想を置く・置きかえる・はずす(どのマスでもよい。持ち主は、関係ない)
  st = mk(); i0 = at(st, "s0"); r = B.boardAct(st, { a: "bet", sq: i0, dir: 1, seq: 0 }, fixed(1)); assert.deepEqual(r.events, [{ t: "call", p: 0, sq: i0, dir: 1 }]); assert.deepEqual(st.players[0].bet, { sq: i0, dir: 1 }); assert.deepEqual(B.boardView(st).players[0].bet, { sq: i0, dir: 1 }); assert.equal(st.seq, 1);
  r = B.boardAct(st, { a: "bet", sq: 3, dir: -1, seq: 1 }, fixed(1)); assert.deepEqual(st.players[0].bet, { sq: 3, dir: -1 }, "置けるのは、1つだけ(置きかわる)"); r = B.boardAct(st, { a: "bet", dir: 0, seq: 2 }, fixed(1)); assert.equal(st.players[0].bet, null); assert.deepEqual(r.events, [{ t: "call", p: 0, sq: -1, dir: 0 }]);
  for (const bad of [{ sq: 0, dir: 1 }, { sq: 5, dir: 1 }, { sq: i0, dir: 2 }, { sq: i0, dir: "up" }, { sq: 99, dir: 1 }, { dir: 1 }, { sq: i0 }]) assert.throws(() => B.boardAct(st, { a: "bet", ...bad, seq: st.seq }, fixed(1)), B.BoardError);
  const flat = B.boardNew(brows(), [], fixed(1)); assert.throws(() => B.boardAct(flat, { a: "bet", sq: 2, dir: 1, seq: 0 }, fixed(1)), (e) => e instanceof B.BoardError && /値動きのデータが無い/.test(e.message)); own(flat, 12, 0, 1); assert.equal(B.boardAct(flat, { a: "sell", sq: 12, seq: 0 }, fixed(1)).events[0].gain, 100 + 0 * 60 + (flat.sq[12].k === 1 ? 0 : B.BOARD.price[flat.sq[12].k] - 100), "値動きなしでも、売ることはできる");
  // 精算: 日が進むたびに。▲ を置いた銘柄が −10% → 25 × 10 = 250 のはずが、1日 200 まで
  st = B.boardNew(brows(), [], fixed(1), LONG, w); i0 = at(st, "s0"); B.boardAct(st, { a: "bet", sq: i0, dir: 1, seq: st.seq }, fixed(1), LONG); let ev = adv(st, fixed(1), LONG), b = ev.find((e) => e.t === "bet" && e.p === 0); assert.deepEqual([b.sq, b.dir, b.ch, b.gain], [i0, 1, -10, -200]); assert.ok(ev.findIndex((e) => e.t === "day") < ev.indexOf(b), "値動きのあとに、精算");
  // ▼ に置きかえると、+20% の日は、外れ。手もとのコインより多くは、払わない(コインは、0 より下にならない。予想では、倒産しない)
  B.boardAct(st, { a: "bet", sq: i0, dir: -1, seq: st.seq }, fixed(1), LONG); const me = st.players[0], rnd150 = (n) => { if (st.cur === 3) me.coins = Math.min(me.coins, 150); return 1 % n; };
  ev = adv(st, rnd150, LONG); b = ev.find((e) => e.t === "bet" && e.p === 0); assert.equal(b.ch, 20); assert.ok(b.gain < 0 && b.gain >= -150 && b.coins === 0, JSON.stringify(b)); assert.equal(me.coins, 0, "手もとのコインより多くは、払わない(0 より下にならない)"); assert.equal(st.bust, -1); assert.equal(st.over, false); me.coins = 5000;
  // ▼ のまま、−20% の日は、当たり(+200 まで)。+4% の日は、▲ なら +100
  ev = adv(st, fixed(1), LONG); b = ev.find((e) => e.t === "bet" && e.p === 0); assert.deepEqual([b.ch, b.gain, b.coins], [-20, 200, 5200]); B.boardAct(st, { a: "bet", sq: i0, dir: 1, seq: st.seq }, fixed(1), LONG); ev = adv(st, fixed(1), LONG); b = ev.find((e) => e.t === "bet" && e.p === 0); assert.deepEqual([b.ch, b.gain], [13.37, 200]);
  B.boardAct(st, { a: "bet", sq: at(st, "s3"), dir: 1, seq: st.seq }, fixed(1), LONG); ev = adv(st, fixed(1), LONG); b = ev.find((e) => e.t === "bet" && e.p === 0); assert.equal(b.gain, 0, "動かなかった日は、0");
  const s4 = B.boardNew(brows(), [], fixed(1), LONG, win12({ s0: [1, 4, -2.5, 0.3, 0, 0, 0, 0, 0, 0, 0, 0] })), j0 = at(s4, "s0"); B.boardAct(s4, { a: "bet", sq: j0, dir: 1, seq: 0 }, fixed(1), LONG); const gains = []; for (let k = 0; k < 3; k++) gains.push(adv(s4, fixed(1), LONG).find((e) => e.t === "bet" && e.p === 0).gain); assert.deepEqual(gains, [100, -62, 8], "動いた分 × 25 コイン(四捨五入)");
  // CPU も、予想を置く(きょう大きく動いた銘柄から)。あお は流れに乗り、みどり は逆を行く
  st = B.boardNew(brows(), [], fixed(1), LONG, w); const calls = []; for (let k = 0; k < 8 && !st.over; k++) { const d = st.day; let seed = 7 + k; const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; }; for (const e of adv(st, rnd, LONG)) if (e.t === "call" && e.p > 0) calls.push({ ...e, ch: w.ch[st.sq[e.sq].id][d - 1] }); }
  assert.ok(calls.length >= 4, `CPU の予想 ${calls.length}`); for (const e of calls) { if (e.p === 1) assert.equal(e.dir, e.ch >= 0 ? 1 : -1); if (e.p === 2) assert.equal(e.dir, e.ch >= 0 ? -1 : 1); assert.ok(e.dir === 1 || e.dir === -1); }
  // 値動きを入れても、何百ゲームか回して、決まりはこわれない(コインは 0 より下にならない。終わる。値段は 40〜250)
  let goal = 0; for (let sd = 1; sd <= 200; sd++) { let seed = sd; const rr = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; }, ww = winN(30, Object.fromEntries(brows().map((r2, i) => [r2.id, Array.from({ length: 30 }, () => (rr(1201) - 600) / 100)]))), g = B.boardNew(brows(), ["s0"], rr, B.BOARD, ww); let n = 0; // ここは、いまの数字(30ターン・3倍)で
    while (!g.over && n++ < 600) { const wt = g.wait, a = !wt ? (n % 7 === 0 && g.players[0].bet === null ? { a: "bet", sq: 1 + rr(4), dir: rr(2) ? 1 : -1 } : { a: "roll" }) : wt.type === "pick" ? { a: "pick", i: cheap(g, wt) } : { a: wt.type }; B.boardAct(g, { ...a, seq: g.seq }, rr); assert.ok(g.players.every((p) => p.coins >= 0)); }
    assert.equal(g.over, true); assert.ok(g.sq.every((x) => x.kind !== "stock" || (x.px >= 40 && x.px <= 250 && x.line.length === g.day + 1))); if (g.win >= 0) goal++; }
  assert.ok(goal >= 100, `目標で終わるゲーム ${goal} / 200`);
});

test("窓口 × 値動き: 日ごとの値段は、CoinGecko から銘柄ごとに1回だけ取る。始めるときに、期間をえらぶ。先の日は、答えに入れない。取れないときは、値動きなしで始まる", async () => {
  const { cg, calls } = fakeCg(), rows = (await stockFetchFull(cg)).rows.filter((r) => r.ok); let t = Date.now(); const daily = () => calls.filter((c) => c.p.endsWith("/market_chart") && /days=365/.test(c.q));
  const hist = histKeeper(cg, { now: () => t }), src = (extra) => ({ cg, lineup: () => rows, asOf: () => t, logos: () => true, on: () => true, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", board: { on: () => true }, ...extra });
  const api = tryApi(src({ hist }), { rand: fixed(1), now: () => t });
  assert.equal(api.list().replay, undefined, "まだ持っていない(一覧を見られたら、取りはじめる)"); assert.equal(api.board.replay(), false); await hist.ensure(rows); assert.equal(hist.have(rows), rows.length); assert.equal(api.list().replay, true);
  assert.equal(daily().length, rows.length); assert.ok(daily().every((c) => /interval=daily/.test(c.q) && /vs_currency=usd/.test(c.q) && c.key === "test-key")); await hist.ensure(rows); api.list(); await hist.ensure(rows); assert.equal(daily().length, rows.length, "半日のあいだは、取り直さない");
  const [j1, j2] = [hist.ensure([{ id: "s0" }]), hist.ensure([{ id: "s0" }])]; assert.equal(await j1, false); assert.equal(await j2, false);
  // 始める: はじめの日の値動きが、できごとに入る。様子には、きょうまでの分だけ
  const g = await api.board.start([]); assert.deepEqual(g.events.map((e) => e.t), ["day"]); assert.equal(g.day, 1); assert.deepEqual(g.mkt, { amp: 3, bet: 25, betMax: 200 }); assert.equal(g.turns, 30); assert.ok(g.sq.filter((x) => x.kind === "stock").every((x) => x.line.length === 2 && Number.isFinite(x.px) && Number.isFinite(x.ch)));
  assert.ok(g.sq.some((x) => x.kind === "stock" && x.px !== 100), "値段が動いている"); assert.ok(!/"from"|"mk"|"intro"|"days":/.test(JSON.stringify(g)), "期間は、まだ出さない"); assert.deepEqual(api.board.view(g.id).events, [], "はじめの日のできごとは、1度だけ");
  // 売る・予想も、窓口から。さいごまで進めると、種明かし(期間)が出る
  const b1 = api.board.act(g.id, { a: "bet", sq: 1, dir: -1, seq: 0 }); assert.deepEqual(b1.events, [{ t: "call", p: 0, sq: 1, dir: -1 }]); assert.deepEqual(b1.players[0].bet, { sq: 1, dir: -1 });
  let v = b1, n = 0; while (!v.over && n++ < 400) { const w = v.wait; v = api.board.act(g.id, { ...(!w ? { a: "roll" } : w.type === "pick" ? { a: "pick", i: 0 } : { a: w.type }), seq: v.seq }); }
  assert.equal(v.over, true); assert.ok(Number.isInteger(v.mkt.from) && v.mkt.to >= v.mkt.from && v.mkt.days === v.day && v.day >= 1 && v.day <= 30); const end = v.events[v.events.length - 1]; assert.deepEqual(end.mkt, { from: v.mkt.from, to: v.mkt.to, days: v.day });
  assert.ok(v.mkt.from >= 20000 && v.mkt.to <= 20079 && [1, 2, 3, 4, 5].includes(new Date(v.mkt.from * 86400e3).getUTCDay()), "期間は、取った値段の中の、取引日");
  // 半日たつと、取り直す
  t += S.HISTORY.ttlMs + 1; await hist.ensure(rows); assert.equal(daily().length, rows.length * 2);
  // 日ごとの指定を断られたら、指定なしで取り直す(90日より長い線は、もともと日ごと)
  const f2 = fakeCg({ noInterval: true }), h2 = histKeeper(f2.cg); await h2.ensure(rows.slice(0, 2)); assert.equal(h2.have(rows), 2); assert.deepEqual(f2.calls.filter((c) => c.p.endsWith("/market_chart")).map((c) => /interval=daily/.test(c.q)), [true, false, true, false]);
  // 取れないとき: 待たずに、値動きなしで始まる(これまでどおり遊べる)。少しして、もう一度取りに行く
  const f3 = fakeCg({ fail: { market_chart: 500 } }), h3 = histKeeper(f3.cg, { now: () => t }), api3 = tryApi(src({ cg: f3.cg, hist: h3 }), { rand: fixed(1), now: () => t });
  const g3 = await api3.board.start([]); assert.deepEqual(g3.events, []); assert.equal(g3.mkt, null); assert.equal(g3.day, 0); assert.ok(g3.sq.filter((x) => x.kind === "stock").every((x) => x.px === 100)); assert.equal(api3.list().replay, undefined);
  const n3 = f3.calls.length; await h3.ensure(rows); assert.equal(f3.calls.length, n3, "失敗したあと、すぐには取り直さない"); t += S.HISTORY.retryMs + 1; await h3.ensure(rows); assert.ok(f3.calls.length > n3);
  const f4 = fakeCg({ fail: { market_chart: 429 } }), h4 = histKeeper(f4.cg); await h4.ensure(rows); assert.equal(f4.calls.filter((c) => c.p.endsWith("/market_chart")).length, 1, "呼び出しが多すぎると言われたら、そこでやめる");
  // 止める設定(histOn が false): 持っていても、使わない
  const api5 = tryApi(src({ hist, histOn: () => false }), { rand: fixed(1), now: () => t }), g5 = await api5.board.start([]); assert.equal(g5.mkt, null); assert.deepEqual(g5.events, []); assert.equal(api5.list().replay, undefined);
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
  assert.deepEqual([...new Set([...page.matchAll(/localStorage\.setItem\(([^,]+),/g)].map((m) => m[1]))].sort(), ["\"cardlend_sfx\"", "BD_KEY", "BD_LEN", "BD_PAWN", "RM_KEY", "TY_KEY"], "ブラウザに残すのは、音の入・切と、引いたカードと、遊びかけのボードの番号と、えらんだコマの番号と、えらんだ長さと、通信対戦の部屋の番号だけ");
  assert.match(page, /お試しです。ごほうびは、つきません。/); assert.ok(!/稼げる|必ずもらえる|利回り|配当|値上がり/.test(page), "もうけを約束することばは、書かない");
});

// ---- 8の字の盤・取引所と株・長さ(screen126)・1社の町(screen127)。ここから下は、いまの盤(BG.BOARD)で確かめる
const NB = BG.BOARD, SOLO = { ...NB, players: 1 }, DUO = { ...NB, players: 2 }; // SOLO: 自分だけ。DUO: 自分と CPU 1人(できごとを、追いやすくする)
const rows24 = Array.from({ length: 24 }, (_, i) => ({ id: "c" + String(i).padStart(2, "0"), symbol: "C" + i, name: "Co " + i, k: 1 + (i % 5), ch24: (i % 2 ? 1 : -1) * (1 + i / 10) }));
const seqRand = (list, rest = 0) => { const q = [...list]; return (n) => (q.length ? q.shift() : rest) % n; }; // 決めた順に返す。尽きたら rest
const nbNew = (C = SOLO, mode = null, win = null, rows = rows24, cards = []) => BG.boardNew(rows, cards, () => 0, C, win, mode);
/** 自分のコマを from に置いて、d だけ進める(サイコロは、決めた目)。after: 止まったあとに使う乱数。返すのは、進めたときのできごと */
const nbGo = (st, from, d, C, after = []) => { st.players[0].pos = from; st.wait = null; st.cur = 0; const n = BG.boardAct(st, { a: "roll", seq: st.seq }, seqRand(Array(3).fill(d - 1)), C); assert.equal(st.wait.type, "pick"); assert.ok(n.events.length === 1); return BG.boardAct(st, { a: "pick", i: 0, seq: st.seq }, seqRand(after), C).events.slice(1); }; // はじめの「pick」は、はぶく
const nbFlat = (n, moves = {}) => ({ from: 20000, to: 20000 + n - 1, days: Array.from({ length: n }, (_, d) => 20000 + d), ch: Object.fromEntries(rows24.map((r) => [r.id, Array.from({ length: n }, (_, d) => (moves[r.id] || [])[d] || 0)])) });
const CO = (st) => [...new Set(st.sq.filter((s) => s.kind === "stock").map((s) => s.id))];
/** 通しで回すときの、ミニゲームの手: 自分が止まったら、カードを引く。CPU が止まったら、遊ぶ(売らずに、はじけるまで待つ)。時計(K.now)は、1手ごとに 20秒進める */
const nbMini = (w, K) => { K.now += 20000; return { a: "mini", m: w.phase === "entry" ? (w.card ? "card" : "play") : w.phase === "pick" ? "auto" : "tick" }; };

test("8の字の盤: 44マス(取引所4・できごと4・株36)。町は6つ(道なりの6マス)。まん中のマスは、1周に2度通って、どちらも「スタートを通った」", () => {
  assert.deepEqual([NB.squares, NB.players, NB.coins, NB.turns, NB.goal, NB.maxLevel], [44, 4, 1600, 30, 7000, 3]); const kinds = Array.from({ length: 44 }, (_, i) => NB.corners[i] || "stock");
  assert.deepEqual(kinds.map((k, i) => (k === "stock" ? "" : `${i}:${k}`)).filter(Boolean), ["0:start", "6:event", "11:exchange", "16:event", "22:start", "28:event", "33:exchange", "38:event"]); assert.deepEqual(NB.laps, [0, 22]);
  assert.equal(NB.areas.length, 6); assert.ok(NB.areas.every((a) => a.length === 6 && a.every((i) => kinds[i] === "stock"))); assert.deepEqual([...NB.areas.flat()].sort((a, b) => a - b), kinds.map((k, i) => (k === "stock" ? i : -1)).filter((i) => i >= 0), "株のマスは、どれも、どこか1つの町");
  assert.ok(NB.areas.every((a) => a[5] - a[0] <= 6), "町は、道なりのひとつづき(間に、できごと・取引所を1つはさむことがある)"); assert.deepEqual([BG.boardArea(0), BG.boardArea(1), BG.boardArea(7), BG.boardArea(8), BG.boardArea(43), BG.boardArea(11)], [-1, 0, 0, 1, 5, -1]);
  const st = BG.boardNew(rows24, [], () => 0); assert.deepEqual([st.v, st.sq.length, st.players.length, st.turns, st.goal, st.amp, st.mode], [4, 44, 4, 30, 7000, 3, null]); assert.ok(st.players.every((p) => p.coins === 1600 && p.pos === 0 && Object.keys(p.sh).length === 0));
  const v = BG.boardView(st); assert.deepEqual([v.turns, v.goal, v.mode, v.laps, v.town, v.co.length, v.stock.max, v.sq[22].kind, v.sq[11].kind], [30, 7000, null, [0, 22], true, 6, NB.stock.max, "start", "exchange"]); assert.ok(v.players.every((p) => p.shares === 0 && Object.keys(p.sh).length === 0));
  // まん中(22番)を通る: 給料とレベル。止まれば、取引所
  const s2 = nbNew(), pay = BG.boardPay(s2, 0, SOLO), ev = nbGo(s2, 20, 3, SOLO); assert.deepEqual(ev.map((e) => e.t).slice(0, 2), ["move", "lap"]); assert.equal(ev[1].pay, pay); assert.equal(s2.players[0].lv, 2); assert.equal(s2.players[0].pos, 23);
  const s3 = nbNew(), e3 = nbGo(s3, 19, 3, SOLO, [7]); assert.deepEqual(e3.map((e) => e.t), ["move", "lap", "news"]); assert.equal(s3.wait.type, "trade"); assert.equal(s3.wait.sq, 22, "まん中に止まると、取引所");
  const s4 = nbNew(); nbGo(s4, 42, 2, SOLO, [7]); assert.equal(s4.players[0].pos, 0); assert.equal(s4.players[0].lv, 2); assert.equal(s4.wait.type, "trade", "0番(スタート)も、取引所");
  const s5 = nbNew(); s5.players[0].coins = 99999; const e5 = nbGo(s5, 21, 4, SOLO); assert.deepEqual(e5.map((e) => e.t), ["move", "lap", "goal", "end"]); assert.equal(s5.win, 0, "目標に届いていれば、まん中を通ったところで勝ち(22番でも)");
  // 給料に効くレベルは、頭打ち(長いゲームで、コインだけがふくらまないように)
  const s6 = nbNew(); s6.players[0].lv = 30; assert.equal(BG.boardPay(s6, 0, SOLO), NB.pay.base + NB.pay.perLevel * NB.pay.maxLevel); assert.equal(NB.pay.maxLevel, 8);
  // 前の盤(20マス)は、そのまま: 取引所なし・町なし・スタートに止まると、ひと休み
  const old = BG.boardNew(rows24, [], () => 0, BG.BOARD_CLASSIC); assert.deepEqual([old.sq.length, old.turns, old.goal, old.players[0].coins], [20, 30, 6000, 1000]); assert.equal(BG.boardView(old, BG.BOARD_CLASSIC).co, null); assert.equal(BG.BOARD_CLASSIC.stock, null); assert.equal(BG.boardView(old, BG.BOARD_CLASSIC).town, false);
  assert.equal(new Set(old.sq.filter((s) => s.kind === "stock").map((s) => s.id)).size, 16, "前の盤は、1マス1銘柄のまま");
});

test("1社の町(screen127): 1つの町の6マスは、ぜんぶ同じ会社。町は、持ちこんだカードの会社から先にえらぶ。町の中は、おくほど高い", () => {
  assert.equal(NB.town, true); assert.deepEqual(NB.slot, [0.8, 0.9, 1, 1, 1.1, 1.2]); assert.equal(NB.slot.length, NB.areas[0].length);
  const st = nbNew(); assert.equal(CO(st).length, 6, "盤に出る会社は6社");
  NB.areas.forEach((cells, a) => { const ids = [...new Set(cells.map((i) => st.sq[i].id))]; assert.equal(ids.length, 1, `町 ${a} は1社`); assert.deepEqual(cells.map((i) => st.sq[i].m), NB.slot, `町 ${a} の大きさ`); assert.ok(cells.every((i) => st.sq[i].area === a)); });
  assert.equal(new Set(NB.areas.map((cells) => st.sq[cells[0]].id)).size, 6, "6つの町は、ぜんぶちがう会社");
  // 値段・通行料・価値・増資・買い取りに、町の中の大きさが効く(おくほど高い)
  const C = SOLO, first = NB.areas[0][0], last = NB.areas[0][5], k = st.sq[first].k; assert.equal(st.sq[first].k, st.sq[last].k, "同じ会社なので、色の段も同じ");
  assert.equal(BG.boardPrice(st, 0, first, C), Math.round(C.price[k] * 0.8)); assert.equal(BG.boardPrice(st, 0, last, C), Math.round(C.price[k] * 1.2));
  assert.equal(BG.boardToll(st, first, C), Math.round(C.toll[k] * 0.8)); assert.equal(BG.boardToll(st, last, C), Math.round(C.toll[k] * 1.2));
  assert.equal(BG.boardUpCost(st, first, C), Math.round(C.price[k] * 0.8 * C.upRate)); st.sq[last].owner = 0; st.sq[last].lv = 1;
  assert.equal(BG.boardValue(st, last, C), Math.round(C.price[k] * 1.2)); assert.equal(BG.boardTake(st, last, C), Math.round(BG.boardValue(st, last, C) * C.takeMul)); assert.equal(BG.boardHome(st, last, C), Math.round(C.toll[k] * 1.2 * C.levelMul[1] * C.homeRate));
  assert.ok(BG.boardShare(st, st.sq[first].id, C) === BG.boardShare(st, st.sq[last].id, C), "株価は、町ぜんたいで1つ(マスの大きさでは変わらない)");
  // 持ちこんだカードの会社が、先に町になる
  const want = ["c05", "c11", "c17"], s2 = nbNew(SOLO, null, null, rows24, want); assert.deepEqual(NB.areas.slice(0, 3).map((cells) => s2.sq[cells[0]].id), want, "持ちこんだ順に、町1・2・3");
  assert.deepEqual(s2.players[0].hand.slice(0, 3).map((h) => h.id), want); assert.ok(s2.players[0].hand.every((h) => CO(s2).includes(h.id)), "貸しカードも、盤に出ている会社から");
  for (const bad of [["nope"], [], null, ["c05", "c05"], [{ a: 1 }]]) { const s = nbNew(SOLO, null, null, rows24, bad); assert.equal(CO(s).length, 6); assert.ok(NB.areas.every((cells) => new Set(cells.map((i) => s.sq[i].id)).size === 1)); }
  // 会社が6社より少ないときは、同じ会社の町が2つできる(マスは、ぜんぶうまる)
  const few = nbNew(SOLO, null, null, rows24.slice(0, 4)); assert.equal(few.sq.filter((s) => s.kind === "stock").length, 36); assert.ok(NB.areas.every((cells) => new Set(cells.map((i) => few.sq[i].id)).size === 1)); assert.equal(CO(few).length, 4);
  assert.equal(BG.boardView(few, SOLO).co.length, 4); assert.deepEqual(BG.boardView(few, SOLO).co.map((c) => c.sq.length).sort((a, b) => a - b), [6, 6, 12, 12], "4社しか無いときは、2社が町を2つ持つ(順ぐりに)");
});

test("町のパワーアップと制覇(screen127): 3マスで1.5倍・4マスと5マスで2倍・6マス全部で3倍とボーナス。手放すと、もどる", () => {
  assert.deepEqual(NB.areaMul, [1, 1, 1, 1.5, 2, 2, 3]); assert.equal(NB.areaBonus, 600); assert.equal(NB.areaMul.length, NB.areas[0].length + 1);
  const st = nbNew(), cells = NB.areas[1], C = SOLO, base = cells.map((i) => Math.round(C.toll[st.sq[i].k] * st.sq[i].m));
  for (const [n, mul] of [[1, 1], [2, 1], [3, 1.5], [4, 2], [5, 2], [6, 3]]) {
    cells.forEach((i, j) => { st.sq[i].owner = j < n ? 0 : -1; st.sq[i].lv = j < n ? 1 : 0; });
    assert.equal(BG.boardAreaCount(st, cells[0], 0), n); assert.equal(BG.boardToll(st, cells[0], C), Math.round(base[0] * mul), `${n}マス`);
    assert.deepEqual(BG.boardAreas(st, 0), n === 6 ? [1] : []); assert.equal(BG.boardBonus(st, 0, C), n === 6 ? 600 : 0);
  }
  assert.equal(BG.boardAssets(st, 0, C), st.players[0].coins + cells.reduce((a, i) => a + BG.boardValue(st, i, C), 0) + 600, "制覇ボーナスは、持っている間だけ、総資産に入る");
  st.sq[cells[5]].owner = -1; st.sq[cells[5]].lv = 0; assert.deepEqual(BG.boardAreas(st, 0), []); assert.equal(BG.boardToll(st, cells[0], C), Math.round(base[0] * 2), "1マス手放すと、2倍にもどる");
  // 2人で分けると、どちらもパワーアップしない
  cells.forEach((i, j) => { st.sq[i].owner = j < 2 ? 0 : j < 4 ? 1 : -1; st.sq[i].lv = j < 4 ? 1 : 0; }); assert.equal(BG.boardToll(st, cells[0], C), base[0], "2マスずつ分け合うと、どちらもパワーアップしない"); assert.equal(BG.boardBonus(st, 0, C), 0); assert.equal(BG.boardBonus(st, 1, C), 0);
});

test("長さをえらぶ: 30(半年)・60(1年)・120(2年)・180(3年)。長さごとに、目標と、値動きの効かせ方がちがう。決まったターンで終わる", () => {
  assert.deepEqual(NB.lengths, { 30: { goal: 7000, amp: 3 }, 60: { goal: 19000, amp: 2.5 }, 120: { goal: 48000, amp: 2 }, 180: { goal: 80000, amp: 1.5 } });
  for (const [n, L] of Object.entries(NB.lengths)) { const st = nbNew(SOLO, Number(n), nbFlat(Number(n))); assert.deepEqual([st.turns, st.goal, st.amp, st.mode, st.mk.days.length], [Number(n), L.goal, L.amp, Number(n), Number(n)]); assert.equal(BG.boardView(st, SOLO).mkt.amp, L.amp); }
  for (const bad of [null, undefined, 45, "x", 0, -30, "__proto__", "constructor"]) { const st = nbNew(SOLO, bad); assert.deepEqual([st.turns, st.goal, st.amp, st.mode], [30, 7000, 3, null], `決まりに無い長さ(${bad})は、ふつうの長さ`); }
  assert.equal(nbNew(SOLO, "60").turns, 60, "文字で来ても、同じ");
  // 値動きは、その長さの倍率で効く(1日の幅の限りつき)
  const a = nbNew(SOLO, 30, nbFlat(30, { c00: [2] })), b = nbNew(SOLO, 180, nbFlat(180, { c00: [2] })), idOf = (st) => st.sq[NB.areas[0][0]].id;
  assert.equal(a.sq[NB.areas[0][0]].px, a.sq[NB.areas[0][5]].px, "同じ町のマスは、同じように動く");
  assert.ok(a.sq.find((s) => s.id === "c00") ? a.sq.find((s) => s.id === "c00").px === 106 && b.sq.find((s) => s.id === "c00").px === 103 : true);
  assert.ok([idOf(a), idOf(b)].every((x) => typeof x === "string"));
  // だれも目標に届かなければ、決まったターンで終わる(60 のとき)
  const K = { now: 1e9 }, st = nbNew(SOLO, 60); let guard = 0; while (!st.over && guard++ < 2000) { const w = st.wait; BG.boardAct(st, { ...(!w ? { a: "roll" } : w.type === "pick" ? { a: "pick", i: 0 } : w.type === "mini" ? nbMini(w, K) : { a: "pass" }), seq: st.seq }, () => 0, SOLO, K.now); st.players[0].coins = Math.min(st.players[0].coins, 500); }
  assert.equal(st.over, true); assert.equal(st.turn, 60); assert.equal(st.win, -1);
  // 期間がゲームより短いとき: 同じ期間を、くり返して使う(種明かしに、その印)。前の盤は、くり返さない
  const lp = nbNew(SOLO, 60, nbFlat(5, { c00: [1, 1, 1, 1, 1] })); assert.equal(lp.mk.loop, true); assert.equal(lp.mk.days.length, 5); guard = 0; while (!lp.over && guard++ < 2000) { const w = lp.wait; BG.boardAct(lp, { ...(!w ? { a: "roll" } : w.type === "pick" ? { a: "pick", i: 0 } : w.type === "mini" ? nbMini(w, K) : { a: "pass" }), seq: lp.seq }, () => 0, SOLO, K.now); lp.players[0].coins = Math.min(lp.players[0].coins, 500); }
  assert.equal(lp.day, 60); assert.deepEqual(BG.boardView(lp, SOLO).mkt.loop, 5); assert.equal(BG.boardView(lp, SOLO).mkt.to, 20004);
  const cl = BG.boardNew(rows24, [], () => 0, BG.BOARD_CLASSIC, nbFlat(5)); assert.equal(cl.mk.loop, undefined);
});

test("取引所: 止まると、ニュースが1つ出て、そのあと、会社の株を売り買いできる。決めるまで、進まない。おかしい注文は、何も変えないで断る", () => {
  const st = nbNew(), ev = nbGo(st, 8, 3, SOLO, [7]); assert.deepEqual(ev.map((e) => e.t), ["move", "news"]); assert.equal(ev[1].kind, "bonus"); assert.equal(ev[1].gain, NB.stock.bonus); assert.equal(st.players[0].coins, 1600 + NB.stock.bonus); assert.deepEqual(st.wait, { type: "trade", sq: 11 });
  const id = st.sq[1].id, id2 = st.sq[8].id, px = BG.boardShare(st, id, SOLO), px2 = BG.boardShare(st, id2, SOLO), coins = st.players[0].coins, seq = st.seq; assert.equal(px, Math.round(NB.price[st.sq[1].k] * NB.stock.rate));
  const bad = (orders, re) => { assert.throws(() => BG.boardAct(st, { a: "trade", orders, seq: st.seq }, () => 0, SOLO), (e) => e instanceof BG.BoardError && re.test(e.message)); assert.deepEqual([st.seq, st.players[0].coins, st.players[0].sh, st.wait.type], [seq, coins, {}, "trade"], "断ったときは、何も変わらない"); };
  bad("x", /読めません/); bad([[id, 1.5]], /読めません/); bad([[id, 0]], /読めません/); bad([["nope", 1]], /読めません/); bad([[id, 1], [id, 2]], /読めません/); bad([id, 1], /読めません/); bad(Array.from({ length: 25 }, () => [id, 1]), /読めません/); bad([[id, "1; drop"]], /読めません/);
  bad([[id, -1]], /持っている数より多く/); bad([[id, 1000]], /持てる株の数/); bad([[id, Math.floor(coins / px) + 1]], /コインが足りません/); assert.throws(() => BG.boardAct(st, { a: "roll", seq: st.seq }, () => 0, SOLO), /売り買いを決めるか/);
  // 買う(2社)。値段は、いまの株価。2度押しても、進むのは1回
  const r = BG.boardAct(st, { a: "trade", orders: [[id, 10], [id2, 3]], seq }, () => 0, SOLO); assert.deepEqual(r.events[0], { t: "trade", p: 0, sq: 11, list: [[id, 10, px], [id2, 3, px2]], net: -(10 * px + 3 * px2), coins: coins - 10 * px - 3 * px2 }); assert.deepEqual(st.players[0].sh, { [id]: 10, [id2]: 3 }); assert.equal(st.seq, seq + 1); assert.equal(st.wait, null);
  assert.deepEqual(BG.boardAct(st, { a: "trade", orders: [[id, 10]], seq }, () => 0, SOLO), { events: [], stale: true }); assert.equal(BG.boardShares(st, 0, SOLO), 10 * px + 3 * px2); assert.equal(BG.boardAssets(st, 0, SOLO), coins, "株は、総資産に数える(買っただけでは、変わらない)");
  const v = BG.boardView(st, SOLO); assert.equal(v.players[0].shares, 10 * px + 3 * px2); assert.deepEqual(v.players[0].sh, { [id]: 10, [id2]: 3 }); assert.deepEqual(v.co.find((c) => c.id === id).held, [10]); assert.equal(v.co.find((c) => c.id === id).sp, px); assert.equal(v.co.find((c) => c.id === id).sq.length, 6, "1社の町は、6マス");
  // つぎの取引所で: 売る + 買う を、いっしょに。売った分のコインで、買える。やめる(pass)も、できる
  nbGo(st, 31, 2, SOLO, [7]); const c2 = st.players[0].coins, n = Math.floor((c2 + 10 * px) / px2); const r2 = BG.boardAct(st, { a: "trade", orders: [[id, -10], [id2, n]], seq: st.seq }, () => 0, SOLO); assert.equal(r2.events[0].net, 10 * px - n * px2); assert.deepEqual(st.players[0].sh, { [id2]: 3 + n }); assert.ok(st.players[0].coins >= 0 && st.players[0].coins < px2);
  nbGo(st, 8, 3, SOLO, [7]); const r3 = BG.boardAct(st, { a: "pass", seq: st.seq }, () => 0, SOLO); assert.deepEqual(r3.events[0], { t: "trade", p: 0, sq: 11, list: [], net: 0, coins: st.players[0].coins });
});

test("株価: 町のマスに持ち主がつく・増資されると上がり、手放されると下がる。値動き(盤の値段)とニュースでも変わる。できごとに、いまの株価が付く", () => {
  const st = nbNew(), cells = NB.areas[0], s = st.sq[cells[2]], id = s.id, base = NB.price[s.k] * NB.stock.rate, sp = () => BG.boardShare(st, id, SOLO), want = (m) => Math.max(1, Math.round(base * m)); assert.deepEqual(NB.stock.lvUp, [0, 0.05, 0.12, 0.25]); assert.equal(sp(), want(1));
  st.players[0].hand = []; nbGo(st, cells[2] - 1, 1, SOLO); assert.equal(st.wait.type, "buy"); const b = BG.boardAct(st, { a: "buy", seq: st.seq }, () => 0, SOLO).events[0]; assert.equal(b.t, "buy"); assert.equal(sp(), want(1.05)); assert.equal(b.sp, sp(), "買ったできごとに、株価");
  nbGo(st, cells[2] - 1, 1, SOLO); assert.equal(st.wait.type, "up"); const u = BG.boardAct(st, { a: "up", seq: st.seq }, () => 0, SOLO).events.find((e) => e.t === "up"); assert.equal(sp(), want(1.12)); assert.equal(u.sp, sp()); nbGo(st, cells[2] - 1, 1, SOLO); BG.boardAct(st, { a: "up", seq: st.seq }, () => 0, SOLO); assert.equal(sp(), want(1.25), "1マスを3段にすると、+25%");
  for (const i of cells) { st.sq[i].owner = 0; st.sq[i].lv = 3; } assert.deepEqual(NB.stock.areaUp, [0, 0, 0.04, 0.08, 0.15, 0.22, 0.4]); assert.equal(sp(), want(1 + 6 * 0.25 + 0.4), "町の6マスぜんぶを、1人が3段にすると、+150% と、そろえた分の +40%");
  cells.slice(3).forEach((i) => { st.sq[i].owner = 1; }); assert.equal(sp(), want(1 + 6 * 0.25 + 0.08), "3つずつに分かれると、そろえた分は +8%(いちばん多く持つ人の数で決まる)");
  for (const i of cells) { st.sq[i].owner = -1; st.sq[i].lv = 0; } st.sq[cells[2]].owner = 0; st.sq[cells[2]].lv = 3;
  for (const i of cells) st.sq[i].px = 150; assert.equal(sp(), want(1.25 * 1.5), "盤の値段(本物の値動き)に、合わせて動く"); for (const i of cells) st.sq[i].px = 100;
  st.nf[id] = 1.15; assert.equal(sp(), want(1.25 * 1.15)); st.nf = {};
  st.wait = null; st.cur = 0; const sold = BG.boardAct(st, { a: "sell", sq: cells[2], seq: st.seq }, () => 0, SOLO).events[0]; assert.equal(sold.t, "sold"); assert.equal(sp(), want(1), "手放されると、元にもどる"); assert.equal(sold.sp, sp());
  // ニュース: 話題(×1.15)・逆風(×0.9)。上と下に、限りがある。早送りのときは、きょういちばん上がった(下がった)会社
  const n1 = nbNew(), ids = CO(n1), i8 = ids[5 % ids.length], h = nbGo(n1, 8, 3, SOLO, [0, 5])[1]; assert.equal(h.kind, "hot"); assert.equal(n1.nf[h.id], 1.15); assert.equal(h.sp, BG.boardShare(n1, h.id, SOLO)); assert.ok(h.sp > h.was); assert.ok(ids.includes(h.id)); assert.ok(i8);
  for (let k = 0; k < 6; k++) { BG.boardAct(n1, { a: "pass", seq: n1.seq }, () => 0, SOLO); nbGo(n1, 8, 3, SOLO, [0, 5]); } assert.equal(n1.nf[h.id], NB.stock.nfMax, "上がりすぎない"); BG.boardAct(n1, { a: "pass", seq: n1.seq }, () => 0, SOLO);
  for (let k = 0; k < 14; k++) { nbGo(n1, 8, 3, SOLO, [3, 5]); BG.boardAct(n1, { a: "pass", seq: n1.seq }, () => 0, SOLO); } assert.equal(Math.min(...Object.values(n1.nf)), NB.stock.nfMin, "下がりすぎない");
  const n2 = nbNew(SOLO, 30, nbFlat(30, { c03: [4], c07: [-5] })); n2.sq.forEach((x) => { if (x.kind === "stock") x.ch = x.id === "c07" ? -5 : x.id === "c03" ? 4 : 0; });
  const up = nbGo(n2, 8, 3, SOLO, [0])[1]; assert.equal(up.kind, "hot"); assert.ok(up.real === true || !CO(n2).includes("c03")); BG.boardAct(n2, { a: "pass", seq: n2.seq }, () => 0, SOLO);
  n2.sq.forEach((x) => { if (x.kind === "stock") x.ch = x.id === "c07" ? -5 : x.id === "c03" ? 4 : 0; }); const dn = nbGo(n2, 8, 3, SOLO, [3])[1]; assert.equal(dn.kind, "cold"); assert.ok(dn.sp < dn.was);
});

test("ニュース: おまけの株・ボーナス・みんなに分け前。銀行から出る(だれも、減らない)", () => {
  const st = nbNew(DUO), ids = CO(st); assert.deepEqual(NB.stock.news, [["hot", 3], ["cold", 2], ["gift", 2], ["bonus", 2], ["payout", 1]]);
  const g = nbGo(st, 8, 3, DUO, [5, 2])[1]; assert.deepEqual([g.kind, g.id, g.n], ["gift", ids[2], NB.stock.gift]); assert.deepEqual(st.players[0].sh, { [ids[2]]: 3 }); assert.equal(st.players[0].coins, 1600);
  st.players[0].sh[ids[2]] = NB.stock.max - 1; BG.boardAct(st, { a: "pass", seq: st.seq }, () => 0, DUO); const g2 = nbGo(st, 8, 3, DUO, [5, 2])[1]; assert.equal(g2.n, 1, "持てる数までしか、増えない"); assert.equal(st.players[0].sh[ids[2]], NB.stock.max);
  st.players[0].sh = { [ids[0]]: 100 }; st.players[1].sh = { [ids[1]]: 50 }; st.players[0].lv = 20; BG.boardAct(st, { a: "pass", seq: st.seq }, () => 0, DUO); const c0 = st.players[0].coins, c1 = st.players[1].coins, v0 = BG.boardShares(st, 0, DUO), v1 = BG.boardShares(st, 1, DUO);
  const p = nbGo(st, 8, 3, DUO, [9])[1]; assert.equal(p.kind, "payout"); assert.deepEqual(p.pays.map((x) => [x.p, x.gain]), [[0, Math.round(v0 * NB.stock.payout)], [1, Math.round(v1 * NB.stock.payout)]]); assert.equal(st.players[0].coins, c0 + Math.round(v0 * 0.02)); assert.equal(st.players[1].coins, c1 + Math.round(v1 * 0.02));
  BG.boardAct(st, { a: "pass", seq: st.seq }, () => 0, DUO); const c = st.players[0].coins, bo = nbGo(st, 8, 3, DUO, [8])[1]; assert.deepEqual([bo.kind, bo.gain], ["bonus", NB.stock.bonus * NB.pay.maxLevel]); assert.equal(st.players[0].coins, c + bo.gain, "ボーナスは、レベルで増える(頭打ちあり)");
});

test("町をそろえるほど、買い取られにくい。株主は、その会社のマスの通行料が安い(1株につき 3%。45% まで)", () => {
  assert.deepEqual(NB.takeArea, [1, 1, 1.25, 1.5, 2, 2.5, 4]); assert.deepEqual([NB.stock.off, NB.stock.offCap], [0.03, 0.45]); assert.equal(BG.BOARD_CLASSIC.takeArea, null, "20マスの盤は、これまでどおり");
  const st = nbNew(DUO), cells = NB.areas[0], i0 = cells[0], free = NB.areas[1][0]; st.players[0].hand = [];
  cells.forEach((i, n) => { st.sq[i].owner = 1; st.sq[i].lv = 1; assert.equal(BG.boardTakeMul(st, i0, DUO), NB.takeArea[n + 1], `町に ${n + 1}つ`); assert.equal(BG.boardTake(st, i0, DUO), Math.round(BG.boardValue(st, i0, DUO) * NB.takeMul * NB.takeArea[n + 1])); });
  assert.equal(BG.boardTakeMul(st, free, DUO), 1, "持ち主のいないマス");
  st.sq[cells[5]].owner = 0; assert.equal(BG.boardTakeMul(st, i0, DUO), NB.takeArea[5], "1つ買い取られると、残りのマスの倍率も下がる"); assert.equal(BG.boardTakeMul(st, cells[5], DUO), NB.takeArea[1]); st.sq[cells[5]].owner = 1;
  // 止まって、買い取る: 値段は、町の数の倍率で決まる
  st.players[0].coins = 50000; st.players[1].pos = 22; const cost = BG.boardTake(st, i0, DUO), ev = nbGo(st, i0 - 1, 1, DUO); // CPU は、遠くに置く(次の番で、買い取り返さないように) assert.ok(ev.some((e) => e.t === "toll")); assert.deepEqual([st.wait.type, st.wait.cost], ["take", cost]);
  const tk = BG.boardAct(st, { a: "take", seq: st.seq }, () => 0, DUO).events.find((e) => e.t === "take"); assert.equal(tk.cost, cost); assert.equal(st.sq[i0].owner, 0); assert.equal(BG.boardTakeMul(st, cells[1], DUO), NB.takeArea[5]);
  // 株主の割引
  const s2 = nbNew(DUO), id = s2.sq[i0].id, other = CO(s2).find((x) => x !== id); s2.sq[i0].owner = 1; s2.sq[i0].lv = 2; const toll = BG.boardToll(s2, i0, DUO);
  for (const [n, off] of [[0, 0], [1, 0.03], [5, 0.15], [15, 0.45], [40, 0.45]]) { s2.players[0].sh = n ? { [id]: n } : {}; assert.equal(BG.boardOff(s2, 0, i0, DUO), off, `${n}株`); assert.equal(BG.boardTollFor(s2, 0, i0, DUO), Math.round(toll * (1 - off))); }
  s2.players[0].sh = { [other]: 30 }; assert.equal(BG.boardOff(s2, 0, i0, DUO), 0, "ほかの会社の株では、安くならない"); assert.equal(BG.boardOff(s2, 0, 0, DUO), 0, "株のマスでなければ、0");
  // 画面に送るもの(自分の割引・買い取りの倍率・決まりの数字)
  s2.players[0].sh = { [id]: 5 }; const v = BG.boardView(s2, DUO); assert.deepEqual([v.takeArea, v.stock.off, v.stock.offCap, v.stock.areaUp], [NB.takeArea, 0.03, 0.45, NB.stock.areaUp]); assert.deepEqual([v.sq[i0].tm, v.sq[i0].off, v.sq[i0].take], [1, 0.15, BG.boardTake(s2, i0, DUO)]);
});

test("分け前: 通行料が払われるたびに、その会社の株を持つ人に、銀行からコインが出る(1株につき 0.5%。合わせて 30% まで)。払えないときは、先に株を売る", () => {
  assert.deepEqual([NB.stock.div, NB.stock.divCap], [0.005, 0.3]); const HOME = NB.areas[0][0], OTHER = NB.areas[2][0];
  const mk = () => { const st = nbNew(DUO); st.players[0].hand = []; st.sq[HOME].owner = 1; st.sq[HOME].lv = 2; return st; };
  const st = mk(), id = st.sq[HOME].id, toll = BG.boardToll(st, HOME, DUO); st.players[0].sh = { [id]: 10 }; st.players[1].sh = { [id]: 20, [st.sq[OTHER].id]: 5 }; st.players[0].coins = 500; st.players[1].coins = 1000;
  const ev = nbGo(st, HOME - 1, 1, DUO), t = ev.find((e) => e.t === "toll"), d = ev.find((e) => e.t === "div"); const pay = Math.round(toll * (1 - 0.3)); assert.deepEqual([t.amt, t.full, t.base, t.off, t.coins, t.toCoins], [pay, pay, toll, 0.3, 500 - pay, 1000 + pay], "払う人が株主なら、持ち株の分だけ安い(10株で 3割引き)"); assert.ok(ev.indexOf(d) === ev.indexOf(t) + 1);
  assert.deepEqual(d, { t: "div", sq: HOME, id, amt: pay, pays: [{ p: 0, n: 10, gain: Math.round(pay * 0.05), coins: 500 - pay + Math.round(pay * 0.05) }, { p: 1, n: 20, gain: Math.round(pay * 0.1), coins: 1000 + pay + Math.round(pay * 0.1) }] }, "払った人も、持っていれば、もらえる");
  // 合わせて 30% まで: こえるときは、持っている数の割合で分ける
  const s2 = mk(); s2.players[0].sh = { [id]: 100 }; s2.players[1].sh = { [id]: 300 }; s2.players[0].coins = 5000; const pay2 = Math.round(toll * (1 - NB.stock.offCap)), d2 = nbGo(s2, HOME - 1, 1, DUO).find((e) => e.t === "div"); assert.equal(d2.amt, pay2, "株主の割引は、45% まで"); assert.deepEqual(d2.pays.map((x) => x.gain), [Math.round(pay2 * 0.3 * 0.25), Math.round(pay2 * 0.3 * 0.75)]); assert.ok(d2.pays.reduce((a, x) => a + x.gain, 0) <= Math.round(pay2 * 0.3) + 1);
  const s3 = mk(); s3.players[0].coins = 5000; assert.equal(nbGo(s3, HOME - 1, 1, DUO).find((e) => e.t === "div"), undefined, "だれも持っていなければ、出ない");
  // 足りないとき: 先に、株を売る(いまの株価で、足りる分だけ)。それでも足りなければ、マスを半額で手放す。それでも足りないと、倒産(分け前は、出ない)
  const s4 = mk(), other = s4.sq[OTHER].id; s4.players[0].coins = 10; s4.players[0].sh = { [other]: 50 }; s4.sq[OTHER].owner = 0; s4.sq[OTHER].lv = 1; const opx = BG.boardShare(s4, other, DUO), e4 = nbGo(s4, HOME - 1, 1, DUO), need = Math.ceil((toll - 10) / opx);
  assert.deepEqual(e4.filter((e) => e.t === "shsell"), [{ t: "shsell", p: 0, id: other, symbol: s4.sq[OTHER].symbol, n: need, gain: need * opx, coins: 10 + need * opx }]); assert.equal(e4.find((e) => e.t === "sell"), undefined, "株で足りたら、マスは手放さない"); assert.equal(s4.players[0].sh[other], 50 - need); assert.equal(s4.sq[OTHER].owner, 0); assert.equal(e4.find((e) => e.t === "toll").amt, toll);
  const s5 = mk(); s5.players[0].coins = 0; s5.players[0].sh = { [other]: 1 }; s5.sq[OTHER].owner = 0; s5.sq[OTHER].lv = 3; const e5 = nbGo(s5, HOME - 1, 1, DUO); assert.deepEqual(e5.map((e) => e.t).filter((x) => ["shsell", "sell", "toll", "bust"].includes(x)), ["shsell", "sell", "toll"]); assert.deepEqual(s5.players[0].sh, {}); assert.equal(s5.sq[OTHER].owner, -1);
  const s6 = mk(); s6.players[0].coins = 0; s6.players[0].sh = { [id]: 1 }; const e6 = nbGo(s6, HOME - 1, 1, DUO); assert.deepEqual(e6.map((e) => e.t).filter((x) => x !== "move"), ["shsell", "toll", "bust", "end"]); assert.equal(s6.bust, 0); assert.equal(e6.find((e) => e.t === "div"), undefined); assert.equal(s6.players[0].coins, 0);
});

test("CPU も、取引所で売り買いする。4つの長さとも、さいごまで進む。コインも株も、マイナスにならない。先の日の値動きと、ニュースの下ごしらえは、画面に渡さない", () => {
  for (const [name, C] of Object.entries(NB.cpu)) assert.ok(C.stock > 0 && C.stock <= 0.5, `${name} が株に回すのは、余ったコインの半分まで`);
  const st = nbNew(DUO); st.players[1].pos = 8; st.sq[NB.areas[1][1]].owner = 1; st.sq[NB.areas[1][1]].lv = 1; nbGo(st, 0, 1, DUO); assert.equal(st.wait.type, "buy"); // 自分が1進む → 買うか聞かれる → 見送る → CPU の番(サイコロ 3・3。3進んで、取引所。ニュースは、ボーナス)
  const r = BG.boardAct(st, { a: "pass", seq: st.seq }, seqRand([2, 2, 7]), DUO); const tr = r.events.find((e) => e.t === "trade" && e.p === 1); assert.ok(tr && tr.list.length === 1 && tr.list[0][1] > 0, "余っていれば、1社を買い足す"); assert.equal(tr.list[0][0], st.sq[NB.areas[1][1]].id, "自分のマスの会社を、えらぶ");
  assert.equal(tr.coins, st.players[1].coins); assert.ok(st.players[1].coins >= NB.cpu.cpu1.keep, "手もとは、残す"); assert.equal(st.players[1].sh[st.sq[NB.areas[1][1]].id], tr.list[0][1]);
  const s2 = nbNew(DUO); s2.players[1].pos = 8; s2.players[1].coins = 10; s2.players[1].sh = { [s2.sq[1].id]: 40 }; nbGo(s2, 0, 1, DUO); const r2 = BG.boardAct(s2, { a: "pass", seq: s2.seq }, seqRand([2, 2, 7]), DUO), t2 = r2.events.find((e) => e.t === "trade" && e.p === 1);
  assert.ok(t2.list[0][1] < 0 && t2.net > 0 && s2.players[1].coins >= NB.cpu.cpu1.keep, "手もとが少なければ、株を売る");
  // 通しで回す(乱数は、決めた種から)
  let seed = 20261205; const rand = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; }, rnd = () => rand(1e6) / 1e6;
  for (const T of [30, 60, 120, 180]) for (let g = 0; g < (T > 60 ? 3 : 8); g++) {
    const win = { from: 1, to: T, days: Array.from({ length: T }, (_, d) => 20000 + d), ch: Object.fromEntries(rows24.map((r0, i) => [r0.id, Array.from({ length: T }, () => Math.round((rnd() - 0.5) * (2 + (i % 5)) * 200) / 100)])) };
    const s = BG.boardNew(rows24, [rows24[0].id], rand, NB, win, T), K = { now: 1e9 }; let n = 0, seqNo = s.seq;
    while (!s.over && n++ < 20000) {
      const w = s.wait, me = s.players[0], v = BG.boardView(s); let a;
      if (!w) a = { a: "roll" }; else if (w.type === "pick") a = { a: "pick", i: rand(w.dice.length) };
      else if (w.type === "trade") { const c = v.co[rand(v.co.length)], k = Math.floor((me.coins * 0.4) / c.sp), have = me.sh[c.id] || 0; a = rand(4) === 0 && have ? { a: "trade", orders: [[c.id, -have]] } : k > 0 && have + k <= NB.stock.max ? { a: "trade", orders: [[c.id, k]] } : { a: "pass" }; }
      else if (w.type === "mini") a = nbMini(w, K); // 出来事マスのミニゲーム(screen130)も、まぜて回す
      else a = { a: me.coins - w.cost >= 150 ? w.type : "pass" };
      assert.ok(!/"mk"|"nf"|"intro"|"tell"|"fake"|"T"|"cpu":\{|"phi"|"dph"|"lim"|"nz"|"kc"/.test(JSON.stringify(v)) && !("from" in v.mkt) && !("to" in v.mkt) && !("days" in v.mkt), "先の日の値動き・期間は、渡さない"); assert.equal(v.co.reduce((x, c) => x + c.held[0] * c.sp, 0), v.players[0].shares);
      const res = BG.boardAct(s, { ...a, seq: s.seq }, rand, NB, K.now); assert.equal(res.stale, false); assert.equal(s.seq, ++seqNo);
      for (const [pi, p] of s.players.entries()) { assert.ok(Number.isInteger(p.coins) && p.coins >= 0, `コイン ${p.coins}`); for (const k of Object.values(p.sh)) assert.ok(Number.isInteger(k) && k > 0 && k <= NB.stock.max); assert.equal(BG.boardAssets(s, pi), p.coins + s.sq.reduce((x, q, i) => x + (q.owner === pi ? BG.boardValue(s, i) : 0), 0) + BG.boardShares(s, pi) + BG.boardBonus(s, pi)); }
    }
    assert.equal(s.over, true, `${T}ターンのゲームが、終わる`); assert.ok(s.turn <= T && s.day <= T); const end = BG.boardView(s); assert.equal(end.rank.length, 4); assert.deepEqual([end.mkt.from, end.mkt.days], [20000, s.day]); assert.deepEqual(end.rank.map((x) => x.assets), end.rank.map((x) => BG.boardAssets(s, x.p)));
  }
});

test("期間えらび(screen126): 1年ぶんの値段から、180日の期間もえらべる。少しの抜けは、前の日の値段でつなぐ(その日は、動かない)", () => {
  assert.equal(S.HISTORY.days, 365); assert.equal(S.HISTORY.fill, 0.9); const wd = []; for (let d = 20000; wd.length < 200; d++) { const k = (((d + 4) % 7) + 7) % 7; if (k !== 0 && k !== 6) wd.push(d); }
  const full = wd.map((d, i) => [d, 100 + i]), gap = full.filter((_, i) => i % 15 !== 7), thin = full.filter((_, i) => i % 3 !== 1), late = full.slice(19);
  const hist = new Map([["a", full], ["a2", full.map(([d, v]) => [d, v * 2])], ["b", gap], ["c", thin], ["d", late]]), w = S.marketWindow(hist, ["a", "a2", "b", "c", "d"], 180, () => 0); assert.ok(w, "180日の期間が、えらべる"); assert.equal(w.days.length, 180); assert.equal(w.ch.a.length, 180);
  assert.deepEqual(w.flat.sort(), ["c", "d"], "抜けが多い銘柄・はじめの日が無い銘柄は、動かさない"); assert.ok(w.ch.c.every((x) => x === 0)); assert.ok(w.ch.a.every((x) => x > 0)); const zeros = w.ch.b.filter((x) => x === 0).length; assert.ok(zeros >= 10 && zeros <= 13, `抜けた日は、動かない(${zeros})`);
  const total = (ch) => ch.reduce((p, x) => p * (1 + x / 100), 1), i0 = wd.indexOf(w.days[0]) - 1; assert.ok(Math.abs(total(w.ch.b) - (100 + i0 + 180) / (100 + i0)) < 0.02, "つないだあとも、はじめから終わりまでの動きは、合う");
  assert.equal(S.marketWindow(new Map([["a", full.slice(0, 100)]]), ["a"], 180, () => 0), null, "日数が足りなければ、えらべない"); assert.ok(S.marketWindow(hist, ["a", "b"], 30, () => 0), "短い期間は、これまでどおり");
});

test("窓口(screen126): 一覧に、えらべる長さと目標。始めるときに、長さを渡す。値段の日数が足りない長さは、短い期間をくり返して使う", async () => {
  const { cg } = fakeCg(), rows = (await stockFetchFull(cg)).rows.filter((r) => r.ok); let t = Date.now(); const hist = histKeeper(cg, { now: () => t });
  const api = tryApiNow({ cg, lineup: () => rows, asOf: () => t, logos: () => true, on: () => true, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", board: { on: () => true }, hist }, { rand: fixed(1), now: () => t });
  assert.deepEqual(api.list().lens, { 30: 7000, 60: 19000, 120: 48000, 180: 80000 }); await hist.ensure(rows);
  const g = await api.board.start([], 60); assert.deepEqual([g.sq.length, g.turns, g.goal, g.mode, g.mkt.amp, g.co.length], [44, 60, 19000, 60, 2.5, 6]); assert.deepEqual(g.events.map((e) => e.t), ["day"]);
  for (const bad of [undefined, 45, "abc", { a: 1 }]) { const x = await api.board.start([], bad); assert.deepEqual([x.turns, x.goal], [30, 7000]); }
  const long = await api.board.start([], 180); assert.deepEqual([long.turns, long.goal, long.mkt.amp], [180, 80000, 1.5], "値段は80日ぶんしか無い(見本)。それでも、値動きつきで始まる"); assert.equal(long.day, 1);
  const v = api.board.view(g.id); assert.equal(v.turns, 60); assert.deepEqual(v.events, [], "つづきから: 番号で、いまの様子を読める(はじめの日のできごとは、もう出ない)");
  const off = tryApiNow({ cg, lineup: () => rows, asOf: () => t, logos: () => true, on: () => true, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", board: { on: () => false } }, { now: () => t }); assert.equal(off.list().lens, undefined, "閉じているときは、出さない");
});

// ---- 出来事マスのミニゲーム(screen130): 売り抜け。だれが止まっても、全員で勝負。順位で、盤のマスか盤の株。コインは、動かない
const NM = NB.mini, nmMul = (t) => BG.popMul(t, NM.pop), nmDo = (st, m, now, more = {}, C = NB, rand = () => 0) => BG.boardAct(st, { a: "mini", m, seq: st.seq, ...more }, rand, C, now);
/** 出来事マス(6)に止まって、ミニゲームの入口が出たところまで進める。by: 止まった人(0 = 自分。1 = CPU 1)。kind: 種類(乱数の目で、えらぶ) */
const NK = { pop: [0], wave: [1], bid: [2, 0] }; // 種類をえらぶ目(早押しせりは、つづけて、会社をえらぶ目)
const nmEntry = (by = 0, C = NB, kind = "pop", prep = null) => { const st = nbNew(C); let ev; if (prep) prep(st);
  if (by === 0) ev = nbGo(st, 4, 2, C, [0, ...NK[kind]]); else { st.players[1].pos = 4; nbGo(st, 0, 1, C); ev = BG.boardAct(st, { a: "pass", seq: st.seq }, seqRand([1, 1, 0, ...NK[kind]]), C, 1e9).events; }
  assert.deepEqual(ev[ev.length - 1], { t: "mini", ph: "in", kind, by }); assert.deepEqual({ ...st.wait, item: undefined }, { type: "mini", kind, phase: "entry", by, ...(by === 0 ? { card: true } : {}), item: undefined }); return st; };
/** 「あそぶ」を押して、筋書きを、決めたものに置きかえる(売り抜け: はじける時点 T・震え・CPU が売る時点。波のり・早押しせりは、渡したものを、そのまま重ねる)。返すのは、始まってから s 秒の時刻を出す関数 */
const nmRun = (st, plan = {}, C = NB) => { const kind = st.wait.kind, item = st.wait.item, r = nmDo(st, "play", 1e9, {}, C), t0 = 1e9 + NM.readyMs; assert.deepEqual(r.events, [{ t: "mini", ph: "go", kind, by: st.wait.by, t0 }]); assert.deepEqual(st.wait, { type: "mini", kind, phase: "run", by: st.mini.by, t0, ...(item ? { item } : {}) });
  Object.assign(st.mini, kind === "pop" ? { T: 5, tell: null, fake: null, cpu: Object.fromEntries(st.players.map((p, i) => [i, null]).filter(([i]) => st.players[i].cpu)) } : {}, plan); return (sec) => t0 + Math.round(sec * 1000); };

test("ミニゲーム: 出来事マスに止まると、決まった割合で始まる。だれが止まっても、全員で勝負。入口は、えらぶまで進まない。自分が止まったときだけ、カードも引ける。切ってあれば、カードだけ", () => {
  assert.deepEqual([NM.rate, NM.kinds, NM.readyMs, NM.graceMs, NM.tickMs, NM.prize], [0.5, ["pop", "wave", "bid"], 1000, 150, 200, { first: 3, second: 1, lot: true }]); assert.equal(BG.BOARD_CLASSIC.mini, null, "前の盤には、無い");
  // 割合: 1000 のうち 500 より小さい目なら、ミニゲーム
  const hit = (n, C = NB) => { const st = nbNew(C); return [nbGo(st, 4, 2, C, [n, 0]).map((e) => e.t), st.wait && st.wait.type]; };
  assert.deepEqual(hit(499), [["move", "mini"], "mini"]); assert.ok(hit(500)[0].includes("card") && !hit(500)[0].includes("mini"), "残りは、これまでどおりカード");
  assert.ok(hit(0, { ...NB, mini: null })[0].includes("card") && !hit(0, { ...NB, mini: null })[0].includes("mini"), "切ってあれば、カードだけ"); assert.ok(hit(0, { ...NB, stock: null })[0].includes("card"), "株の無い盤では、出さない");
  // 自分が止まった: えらぶまで、進まない
  let st = nmEntry(0); const seq = st.seq, me = JSON.stringify(st.players);
  for (const a of ["roll", "pass", "buy", "pick", "trade"]) assert.throws(() => BG.boardAct(st, { a, seq: st.seq }, () => 0, NB, 1e9), (e) => e instanceof BG.BoardError && /ミニゲームの途中/.test(e.message));
  assert.throws(() => nmDo(st, "sell", 1e9), /はじめてください/); assert.throws(() => nmDo(st, "lot", 1e9, { sq: 1 }), /はじめてください/);
  let r = nmDo(st, "tick", 1e9 + 3600e3); assert.deepEqual([r.quiet, r.events, st.seq, st.wait.phase, JSON.stringify(st.players)], [true, [], seq, "entry", me], "1時間たっても、入口のまま(時間では、切らない)");
  r = nmDo(st, "card", 1e9); assert.deepEqual(r.events.slice(0, 2).map((e) => [e.t, e.ph || e.card]), [["mini", "skip"], ["card", "again"]], "カードを引く: これまでどおり"); assert.equal(st.seq, seq + 1); assert.ok(!st.wait || st.wait.type !== "mini"); assert.equal(st.mini, null);
  // CPU が止まった: かならず遊ぶ(カードは、えらべない)。始めるのは、人
  st = nmEntry(1); assert.equal(st.cur, 1); assert.throws(() => nmDo(st, "card", 1e9), /はじめてください/); assert.equal(st.wait.phase, "entry");
  const go = nmRun(st); assert.equal(st.wait.by, 1); assert.equal(BG.boardView(st, NB, go(1)).mini.e, 1);
  // 途中でスイッチを切った: カードにもどす
  st = nmEntry(0); r = BG.boardAct(st, { a: "roll", seq: st.seq }, () => 0, { ...NB, mini: null }, 1e9); assert.deepEqual(r.events.slice(0, 2).map((e) => e.t), ["mini", "card"]); assert.equal(st.mini, null);
});

test("売り抜け: 時計は、サーバーが持つ。押した時点は、届いた時刻の 0.15秒前。はじけたあとは、売れない。高く売った順(はじけた人は、順位なし)。並んだら、止まった人 → 人 → 席の順", () => {
  assert.deepEqual([0, 3, 5, 7, 9, 20].map(nmMul), [1, 1.29, 1.69, 2.23, 2.89, 3], "倍率 = 1 + 0.045 × 秒^1.7(3倍まで)");
  let st = nmEntry(0), T = nmRun(st, { T: 5, tell: [3.8, 5], fake: [1.5, 2], cpu: { 1: 4, 2: null, 3: 2 } }); const t0 = T(0), v = (s) => BG.boardView(st, NB, T(s)).mini;
  assert.deepEqual(v(-0.5), { kind: "pop", t0, e: -0.5, shake: false, pop: false, res: [null, null, null, null] }); assert.deepEqual(BG.boardMini(st, NB, T(-0.5)), v(-0.5));
  assert.deepEqual([1.4, 1.6, 2.1, 3.7, 3.9].map((s) => v(s).shake), [false, true, false, false, true], "だましの震え(1.5〜2秒)と、本物の震え(3.8秒〜)");
  assert.deepEqual(v(1.9).res, [null, null, null, null], "この先に売る人は、まだ出さない"); assert.deepEqual(v(2).res, [null, null, null, { m: nmMul(2) }]); assert.deepEqual(v(4.2).res, [null, { m: nmMul(4) }, null, { m: nmMul(2) }]);
  const seq = st.seq; let r = nmDo(st, "sell", T(-0.2)); assert.deepEqual([r.quiet, st.mini.sold, st.seq], [true, {}, seq], "「よーい」の間は、売れない");
  r = nmDo(st, "tick", T(1)); assert.deepEqual([r.quiet, r.events, st.seq], [true, [], seq], "様子を見に来ただけなら、番号は進まない");
  r = nmDo(st, "sell", T(3.15)); assert.deepEqual([r.quiet, st.mini.sold, st.seq], [undefined, { 0: 3 }, seq + 1], "3.15秒に届いた → 3秒に押したことにする"); assert.deepEqual(v(3.2).res[0], { m: 1.29 });
  r = nmDo(st, "sell", T(3.4)); assert.deepEqual([r.quiet, st.mini.sold, st.seq], [true, { 0: 3 }, seq + 1], "2度押しても、はじめの1回だけ");
  assert.throws(() => BG.boardAct(st, { a: "roll", seq: st.seq }, () => 0, NB, T(3.5)), /ミニゲームの途中/); assert.throws(() => nmDo(st, "card", T(3.5)), /ミニゲームのボタンだけ/); assert.equal(BG.boardAct(st, { a: "mini", m: "sell", seq: seq }, () => 0, NB, T(3.5)).stale, true, "古い番号は、受け付けない");
  // はじけた直後(猶予の間)は、まだ知らせない(知ってから押しても、間に合わないように)
  assert.deepEqual([v(5.1).pop, v(5.1).shake], [false, true]); r = nmDo(st, "tick", T(5.1)); assert.equal(r.quiet, true); assert.equal(st.wait.phase, "run");
  r = nmDo(st, "tick", T(5.15)); assert.deepEqual(r.events[0], { t: "mini", ph: "end", kind: "pop", by: 0, pop: 1.69, res: [1.29, nmMul(4), null, nmMul(2)], order: [1, 0, 3] }); assert.equal(st.seq, seq + 2);
  assert.deepEqual(r.events.slice(1).map((e) => [e.t, e.p, e.place, e.n]), [["prize", 1, 1, 3]], "1位の CPU は、おまかせで受け取る"); assert.deepEqual(st.wait, { type: "mini", kind: "pop", phase: "pick", by: 0, who: st.wait.who, place: 2, n: 1, lots: [], pop: 1.69, res: [1.29, nmMul(4), null, nmMul(2)], order: [1, 0, 3] });
  // 猶予: はじけてから 0.15秒より前に届けば、間に合う。すぎていたら、売れない
  st = nmEntry(0); T = nmRun(st); nmDo(st, "sell", T(5.14)); assert.deepEqual(st.mini.sold, { 0: 4.99 }); assert.equal(st.wait.phase, "run");
  st = nmEntry(0); T = nmRun(st); r = nmDo(st, "sell", T(5.16)); assert.deepEqual(r.events[0].res, [null, null, null, null]); assert.deepEqual(r.events[0].order, []); assert.ok(!r.events.some((e) => e.t === "prize"), "全員はじけたら、ごほうびは無い"); assert.ok(!st.wait || st.wait.type !== "mini" || st.wait.phase === "entry");
  // 全員が売ったら、はじけるのを待たずに終わる
  st = nmEntry(0); T = nmRun(st, { T: 9, cpu: { 1: 1, 2: 1.2, 3: 1.4 } }); r = nmDo(st, "sell", T(2.15)); assert.deepEqual(r.events[0].order, [0, 3, 2, 1]); assert.equal(r.events[0].pop, nmMul(9));
  // 並んだとき: 止まった人 → 人 → 席の順
  st = nmEntry(1); T = nmRun(st, { cpu: { 1: 3, 2: 3, 3: null } }); nmDo(st, "sell", T(3.15)); r = nmDo(st, "tick", T(6)); assert.deepEqual(r.events[0].order, [1, 0, 2]);
  st = nmEntry(0); T = nmRun(st, { cpu: { 1: 3, 2: 3, 3: 3 } }); r = nmDo(st, "sell", T(3.15)); assert.deepEqual(r.events[0].order, [0, 1, 2, 3]);
});

test("ごほうび: 1位は、空きマス1つか、盤の株 3株。2位は、盤の株 1株。コインは、動かない。CPU と時間切れは、おまかせ。2度押しても、渡すのは1回", () => {
  // 自分が2位(止まったのは CPU): 株をえらぶ。終わったら、次の人の番
  let st = nmEntry(1, DUO), T = nmRun(st, { cpu: { 1: 4 } }, DUO); const coins = st.players.map((p) => p.coins), ids = CO(st); nmDo(st, "sell", T(3.15), {}, DUO); let r = nmDo(st, "tick", T(5.2), {}, DUO);
  const top = ids.map((id) => [id, BG.boardShare(st, id, DUO)]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
  assert.deepEqual(r.events[1], { t: "prize", p: 1, place: 1, id: top, symbol: st.sq.find((s) => s.id === top).symbol, n: 3, sp: BG.boardShare(st, top, DUO) }, "マスを持たない CPU の1位は、いちばん株価の高い会社の株"); assert.equal(st.players[1].sh[top], 3);
  for (const [m, more] of [["lot", { sq: 1 }], ["shares", { co: "nope" }], ["shares", { id: ids[2] }], ["shares", {}], ["sell", {}], ["play", {}]]) assert.throws(() => nmDo(st, m, T(6), more, DUO), /盤のマスか、盤の株を、えらんでください/); assert.equal(st.wait.place, 2);
  const seq = st.seq; r = nmDo(st, "shares", T(3600), { co: ids[2] }, DUO); assert.deepEqual(r.events[0], { t: "prize", p: 0, place: 2, id: ids[2], symbol: st.sq.find((s) => s.id === ids[2]).symbol, n: 1, sp: BG.boardShare(st, ids[2], DUO) }); assert.deepEqual(st.players[0].sh, { [ids[2]]: 1 });
  assert.deepEqual([st.wait, st.mini, st.miniLast, st.cur, st.seq], [null, null, "pop", 0, seq + 1], "終わったら、止まった人の番を終えて、次へ"); assert.deepEqual(st.players.map((p) => p.coins), coins, "コインは、動かない");
  assert.equal(BG.boardAct(st, { a: "mini", m: "shares", co: ids[2], seq }, () => 0, DUO, T(3601)).stale, true); assert.deepEqual(st.players[0].sh, { [ids[2]]: 1 }, "2度押しても、1回だけ");
  // 自分が1位: 空きマスを1つ(1段で、自分のものになる)
  st = nmEntry(0, SOLO); T = nmRun(st, {}, SOLO); nmDo(st, "sell", T(3.15), {}, SOLO); r = nmDo(st, "tick", T(5.2), {}, SOLO); const lots = st.sq.map((s, i) => (s.kind === "stock" && s.owner < 0 ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(st.wait, { type: "mini", kind: "pop", phase: "pick", by: 0, who: st.wait.who, place: 1, n: 3, lots, pop: 1.69, res: [1.29], order: [0] }); assert.equal(lots.length, 36);
  for (const sq of [0, 6, 11, -1, 44, 1.5, "7; drop", null]) assert.throws(() => nmDo(st, "lot", T(6), { sq }, SOLO), /盤のマスか、盤の株を、えらんでください/);
  r = nmDo(st, "lot", T(6), { sq: 7 }, SOLO); assert.deepEqual(r.events[0], { t: "prize", p: 0, place: 1, sq: 7, lv: 1, n: 1, at: [[7, BG.boardToll(st, 7, SOLO)]], sp: BG.boardShare(st, st.sq[7].id, SOLO) }); assert.deepEqual([st.sq[7].owner, st.sq[7].lv, st.players[0].coins], [0, 1, 1600]);
  // 持てる株の数までしか、もらえない。さいごの1マスをもらえば、制覇
  st = nmEntry(0, SOLO); T = nmRun(st, {}, SOLO); st.players[0].sh = { [ids[0]]: NB.stock.max - 1 }; for (const i of NB.areas[0].slice(0, 5)) { st.sq[i].owner = 0; st.sq[i].lv = 1; } nmDo(st, "sell", T(3.15), {}, SOLO); nmDo(st, "tick", T(5.2), {}, SOLO);
  assert.deepEqual(st.wait.lots.filter((i) => NB.areas[0].includes(i)), [7]); const s2 = structuredClone(st); r = nmDo(s2, "shares", T(6), { co: ids[0] }, SOLO); assert.equal(r.events[0].n, 1); assert.equal(s2.players[0].sh[ids[0]], NB.stock.max);
  r = nmDo(st, "lot", T(6), { sq: 7 }, SOLO); assert.deepEqual(r.events.slice(0, 2).map((e) => [e.t, e.p]), [["prize", 0], ["mono", 0]]); assert.equal(r.events[0].n, 6);
  // おまかせ: 自分がマスを持つ町の空きマス(多く持つ町から。並べば、大きいマス)。無ければ、自分がマスを持つ会社の株。2位は、いつも株
  st = nbNew(NB); const own = (pi, list) => list.forEach((i) => { st.sq[i].owner = pi; st.sq[i].lv = 1; }); own(1, [1, 15, 17]);
  assert.deepEqual(BG.miniAuto(st, 1, 1, NB), { sq: 21 }, "2つ持つ町(15・17)の、いちばん大きい空きマス"); assert.deepEqual(BG.miniAuto(st, 1, 2, NB), { id: st.sq[15].id }); assert.deepEqual(BG.miniAuto(st, 1, 1, { ...NB, mini: { ...NM, prize: { ...NM.prize, lot: false } } }), { id: st.sq[15].id });
  own(2, [18, 19, 20, 21, 2, 3, 4, 5, 7]); assert.deepEqual(BG.miniAuto(st, 1, 1, NB), { id: st.sq[15].id }, "自分の町に空きマスが無ければ、株"); assert.ok("id" in BG.miniAuto(st, 3, 1, NB), "マスを持たない人は、株");
  st = nmEntry(0, SOLO); T = nmRun(st, {}, SOLO); st.sq[3].owner = 0; st.sq[3].lv = 1; nmDo(st, "sell", T(3.15), {}, SOLO); nmDo(st, "tick", T(5.2), {}, SOLO); r = nmDo(st, "auto", T(99), {}, SOLO); assert.deepEqual([r.events[0].t, r.events[0].sq], ["prize", 7], "時間切れ(おまかせ)も、同じえらび方");
});

test("売り抜けの筋書き: 何度回しても、決まりの中。答えになるもの(はじける時点・この先の震え・CPU がいつ売るか)は、画面に渡らない", () => {
  let seed = 20261211; const rand = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; }, P = NM.pop, N = 1500, c = { tell: 0, late: 0, fake: 0, out: [0, 0, 0, 0] };
  for (let g = 0; g < N; g++) {
    const st = nmEntry(g % 2); nmDo(st, "play", 1e9, {}, NB, rand); const G = st.mini, t0 = G.t0;
    assert.ok(G.T >= P.t0 && G.T <= P.t0 + P.span, `はじける時点 ${G.T}`); if (G.tell) { c.tell++; assert.deepEqual(G.tell, [Math.round(Math.max(0, G.T - P.lead) * 1000) / 1000, G.T]); }
    if (G.T > P.fakeMin) c.late++; if (G.fake) { c.fake++; assert.ok(G.T > P.fakeMin && G.fake[0] >= P.fakeFrom && G.fake[0] <= G.T - P.fakeGap + 0.001 && Math.abs(G.fake[1] - G.fake[0] - P.fakeLen) < 0.002, JSON.stringify(G)); }
    for (const [i, at] of Object.entries(G.cpu)) { if (at == null) c.out[i]++; else assert.ok(at > 0 && at < G.T); } assert.deepEqual(Object.keys(G.cpu), ["1", "2", "3"]);
    for (const s of [-0.5, 0.5, G.T / 2, G.T - 0.01, G.T + 0.1]) { const v = BG.boardView(st, NB, t0 + s * 1000), j = JSON.stringify(v);
      assert.ok(!/"T"|"tell"|"fake"|"cpu":\{|"sold"/.test(j), "筋書きは、入れない"); assert.deepEqual(Object.keys(v.mini), ["kind", "t0", "e", "shake", "pop", "res"]); assert.equal(v.mini.pop, false);
      v.mini.res.forEach((x, i) => { if (x) assert.ok(i > 0 && G.cpu[i] <= s && x.m === nmMul(G.cpu[i]), "売ったあとの人だけ、倍率が出る"); }); }
    assert.deepEqual(BG.boardView(st, NB, t0 + 1000).miniCfg, { readyMs: 1000, graceMs: 150, pick1Ms: 8000, pick2Ms: 5000, tickMs: 200, first: 3, second: 1, lot: true, pop: { a: 0.045, k: 1.7, max: 3 }, wave: { len: 10, buyBy: 5, dt: 0.06 }, bid: { from: 1.5, step: 0.1, steps: 11, stepMs: 700 } }, "画面に渡す決まりは、倍率の式・長さ・持ち時間だけ");
  }
  assert.ok(c.tell / N > 0.64 && c.tell / N < 0.76, `本物の震え ${c.tell / N}`); assert.ok(c.fake / c.late > 0.43 && c.fake / c.late < 0.57, `だましの震え ${c.fake / c.late}`);
  assert.ok(c.out[2] < c.out[3] && c.out[3] < c.out[1], `はじける回数は、慎重(CPU 2)< ふつう(CPU 3)< 強気(CPU 1): ${c.out}`); assert.ok(c.out[1] / N < 0.75 && c.out[2] / N > 0.02);
});

// ---- 波のり・早押しせり(screen131): 売り抜けと同じ土台(同じ入口・同じ時計・同じ猶予)に乗る
const NW = NM.wave, NBD = NM.bid;
/** 波のりの値段(決まりの式を、ここで書き直したもの。サーバーの返す値段と、つき合わせる) */
const nwPx = (G, t) => { const k = Math.min(1, Math.max(0, (t - G.tc) / NW.shiftLen)), sm = k * k * (3 - 2 * k); return Math.round(NW.base + NW.amp.reduce((a, A, i) => a + A * Math.sin((2 * Math.PI * t) / NW.per[i] + G.phi[i] + (i ? 0 : G.dph * sm)), 0)); };
const nwAt = (G, t) => nwPx(G, Math.round(Math.min(NW.len, Math.max(0, t)) / NW.dt) * NW.dt), nbPx = (list, k) => Math.round(list * (NBD.from - NBD.step * k));

test("ミニゲームの種類: 3つから、同じ割合で1つ。直前に出た種類は、つづけて出さない。早押しせりは、だれも払えないときは、出さない", () => {
  const kindOf = (after, prep, C = NB) => { const st = nbNew(C); if (prep) prep(st); const ev = nbGo(st, 4, 2, C, [0, ...after]); return [ev[ev.length - 1].kind, st.wait.kind, st.wait.item ? st.wait.item.n : null]; };
  assert.deepEqual([kindOf([0]), kindOf([1]), kindOf([2, 0])], [["pop", "pop", null], ["wave", "wave", null], ["bid", "bid", 3]]);
  assert.deepEqual([kindOf([0], (st) => { st.miniLast = "pop"; })[0], kindOf([1], (st) => { st.miniLast = "pop"; })[0], kindOf([0], (st) => { st.miniLast = "wave"; })[0], kindOf([1], (st) => { st.miniLast = "bid"; })[0]], ["wave", "bid", "pop", "wave"], "直前の種類を、はずして、えらぶ");
  assert.equal(kindOf([0], (st) => { st.miniLast = "pop"; }, { ...NB, mini: { ...NM, kinds: ["pop"] } })[0], "pop", "種類が1つだけなら、つづけて出る");
  assert.deepEqual(kindOf([2, 0, 1], (st) => st.players.forEach((p) => { p.coins = 5; })), ["wave", "wave", null], "4人とも、いちばん下の値段を払えない: 早押しせりを、はずして、えらび直す");
  const only = { ...NB, mini: { ...NM, kinds: ["bid"] } }, st = nbNew(only); st.players.forEach((p) => { p.coins = 5; }); assert.ok(nbGo(st, 4, 2, only, [0, 0, 0]).some((e) => e.t === "card"), "出せる種類が無ければ、カード");
  // 売り物: だれかが、その町にマスを持つ会社から。株数は3。定価 = いまの株価 × 3。得の上限をこえるときは、株数を減らす
  let g = nmEntry(0, NB, "bid"); const ids = CO(g); assert.deepEqual(g.wait.item, { id: ids[0], symbol: g.sq.find((x) => x.id === ids[0]).symbol, n: 3, list: Math.round(BG.boardShare(g, ids[0], NB) * 3) });
  g = nmEntry(0, NB, "bid", (x) => { x.sq[15].owner = 1; x.sq[15].lv = 1; }); assert.equal(g.wait.item.id, g.sq[15].id, "マスの持ち主がいる町の会社"); assert.equal(g.wait.item.list, Math.round(BG.boardShare(g, g.sq[15].id, NB) * 3));
  const tight = { ...NB, mini: { ...NM, bid: { ...NBD, cap: 10 } } }; g = nmEntry(0, tight, "bid"); assert.deepEqual([g.wait.item.n, g.wait.item.list], [1, BG.boardShare(g, ids[0], tight)], "定価の半分が上限をこえる: 1株まで減らす");
});

test("波のり: 安く買って、高く売る。差の大きい順(差が 0 以下の人は、順位なし)。押さなければ、5秒で買い、10秒で売る。値段は、0.3秒先までしか渡さない", () => {
  const G0 = { phi: [0, 0, 0], tc: 99, dph: 0 }, px = (t) => nwAt(G0, t), cpu = { 1: { b: 1.02, s: 4.02 }, 2: { b: 2.04, s: 9 }, 3: { b: 3, s: 10 } }; assert.deepEqual([px(2), px(2.04), px(5), px(8.5), px(9), px(10)], [69, 68, 68, 128, 117, 77]);
  let st = nmEntry(0, NB, "wave"), T = nmRun(st, { ...G0, cpu }); const t0 = T(0), v = (s) => BG.boardView(st, NB, T(s)).mini;
  assert.deepEqual(v(-0.5), { kind: "wave", t0, e: -0.5, n0: 0, px: [], res: [null, null, null, null] }, "「よーい」の間は、値段を渡さない");
  let m = v(2); assert.deepEqual([m.n0, m.px.length], [14, 25]); m.px.forEach((p, k) => assert.equal(p, nwPx(G0, (14 + k) * NW.dt))); assert.ok((m.n0 + m.px.length - 1) * NW.dt <= 2 + NW.ahead + 1e-9, "先は、0.3秒まで"); assert.deepEqual(m.res, [null, { b: 122 }, null, null]);
  assert.deepEqual(v(4.1).res, [null, { b: 122, s: 88 }, { b: 68 }, { b: 101 }], "CPU が買った値段・売った値段は、そのあとで出る"); assert.ok(!/"phi"|"tc"|"dph"|"cpu":\{|"me":/.test(JSON.stringify(BG.boardView(st, NB, T(4.1)))));
  const seq = st.seq; let r = nmDo(st, "sell", T(1)); assert.deepEqual([r.quiet, st.mini.hum[0], st.seq], [true, { b: null, s: null }, seq], "買う前は、売れない"); r = nmDo(st, "buy", T(-0.3)); assert.equal(r.quiet, true, "「よーい」の間は、買えない");
  r = nmDo(st, "buy", T(2.15)); assert.deepEqual([r.quiet, st.mini.hum[0], st.seq], [undefined, { b: 2, s: null }, seq + 1], "2.15秒に届いた → 2秒に買ったことにする"); assert.deepEqual(v(2.2).res[0], { b: 69 });
  r = nmDo(st, "buy", T(2.5)); assert.deepEqual([r.quiet, st.mini.hum[0].b], [true, 2], "2度押しても、はじめの1回"); r = nmDo(st, "sell", T(2.15)); assert.deepEqual([r.quiet, st.mini.hum[0].s], [true, null], "買ったのと同じ時点では、売れない");
  assert.throws(() => nmDo(st, "card", T(3)), /ミニゲームのボタンだけ/); assert.throws(() => BG.boardAct(st, { a: "roll", seq: st.seq }, () => 0, NB, T(3)), /ミニゲームの途中/);
  r = nmDo(st, "sell", T(8.65)); assert.deepEqual([r.quiet, st.mini.hum[0], st.seq], [undefined, { b: 2, s: 8.5 }, seq + 2]); assert.deepEqual(v(8.7).res[0], { b: 69, s: 128 }); r = nmDo(st, "sell", T(9)); assert.equal(r.quiet, true);
  r = nmDo(st, "tick", T(9.9)); assert.equal(r.quiet, true); r = nmDo(st, "tick", T(10)); // CPU 3 が 10秒で売って、全員が売りおわった
  assert.deepEqual(r.events[0], { t: "mini", ph: "end", kind: "wave", by: 0, res: [{ b: 69, s: 128, d: 59 }, { b: 122, s: 88, d: -34 }, { b: 68, s: 117, d: 49 }, { b: 101, s: 77, d: -24 }], order: [0, 2] }, "差の大きい順。差が 0 以下の2人は、順位なし");
  assert.deepEqual(r.events.slice(1), [], "1位は自分: えらぶのを待つ"); assert.deepEqual(st.wait, { type: "mini", kind: "wave", phase: "pick", by: 0, who: st.wait.who, place: 1, n: 3, lots: st.wait.lots, res: r.events[0].res, order: [0, 2] }); assert.equal(st.wait.lots.length, 36);
  const coins = st.players.map((p) => p.coins); r = nmDo(st, "lot", T(12), { sq: 7 }); assert.deepEqual(r.events.slice(0, 2).map((e) => [e.t, e.p, e.place]), [["prize", 0, 1], ["prize", 2, 2]]); assert.deepEqual([st.sq[7].owner, st.miniLast, st.mini], [0, "wave", null]); assert.equal(st.players[0].coins, coins[0], "コインは、動かない");
  // 押さなければ: 5秒で買い、10秒で売る(猶予の 0.15秒がすぎてから、そう扱う。その間に届いた押しは、間に合う)
  st = nmEntry(1, NB, "wave"); T = nmRun(st, { ...G0, cpu }); const w = (s) => BG.boardView(st, NB, T(s)).mini.res[0];
  assert.deepEqual([w(5.1), w(5.15), w(9)], [null, { b: 68 }, { b: 68 }]); r = nmDo(st, "tick", T(10.1)); assert.equal(r.quiet, true, "10秒をすぎても、猶予の間は、終わらない"); r = nmDo(st, "tick", T(10.15));
  assert.deepEqual(r.events[0].res[0], { b: 68, s: 77, d: 9 }); assert.deepEqual(r.events[0].order, [2, 0]); assert.deepEqual([st.wait.phase, st.wait.place, st.wait.n, st.wait.lots], ["pick", 2, 1, []]);
  st = nmEntry(0, NB, "wave"); T = nmRun(st, { ...G0, cpu }); nmDo(st, "buy", T(5.1)); assert.equal(st.mini.hum[0].b, 4.95, "5.1秒に届いた押しは、4.95秒の買い"); nmDo(st, "sell", T(10.1)); assert.equal(st.mini.hum[0].s, 9.95);
  st = nmEntry(0, NB, "wave"); T = nmRun(st, { ...G0, cpu }); nmDo(st, "buy", T(5.3)); assert.equal(st.mini.hum[0].b, 5, "おそい押しは、5秒の買い"); r = nmDo(st, "sell", T(10.2)); assert.deepEqual(r.events[0].res[0], { b: 68, s: 77, d: 9 });
  st = nmEntry(0, NB, "wave"); T = nmRun(st, { ...G0, cpu }); r = nmDo(st, "sell", T(6.15)); assert.deepEqual(st.mini.hum[0], { b: 5, s: 6 }, "買わないまま5秒をすぎて「売る」: 5秒で買って、いま売る");
  // 高く買って、安く売った人は、順位なし。全員がそうなら、ごほうびは無い
  st = nmEntry(0, NB, "wave"); T = nmRun(st, { ...G0, cpu: { 1: { b: 1.02, s: 4.02 }, 2: { b: 1.02, s: 4.02 }, 3: { b: 3, s: 10 } } }); nmDo(st, "buy", T(0.65)); r = nmDo(st, "sell", T(2.15));
  r = nmDo(st, "tick", T(10)); assert.deepEqual([r.events[0].res[0], r.events[0].order], [{ b: 129, s: 69, d: -60 }, []]); assert.ok(!r.events.some((e) => e.t === "prize")); assert.ok(!st.wait || st.wait.phase !== "pick");
});

test("波のりの筋書き: 何度回しても、決まりの中。波のずれ・ずれを変える時点・CPU の買い時と売り時は、画面に渡らない", () => {
  let seed = 20261212; const rand = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; }, N = 400, sum = [0, 0, 0, 0], neg = [0, 0, 0, 0], nSmp = Math.round(NW.len / NW.dt); let lo = 999, hi = 0, jump = 0;
  for (let g = 0; g < N; g++) {
    const st = nmEntry(g % 2, NB, "wave"); nmDo(st, "play", 1e9, {}, NB, rand); const G = st.mini, t0 = G.t0;
    assert.ok(G.phi.length === 3 && G.phi.every((x) => x >= 0 && x <= 2 * Math.PI + 0.01) && G.tc >= NW.shiftFrom && G.tc <= NW.shiftTo && Math.abs(G.dph) >= 0.4 * Math.PI - 0.01 && Math.abs(G.dph) <= Math.PI + 0.01, JSON.stringify([G.phi, G.tc, G.dph]));
    let prev = null; for (let n = 0; n <= nSmp; n++) { const p = nwPx(G, n * NW.dt); lo = Math.min(lo, p); hi = Math.max(hi, p); if (prev != null) jump = Math.max(jump, Math.abs(p - prev)); prev = p; }
    assert.deepEqual(Object.keys(G.cpu), ["1", "2", "3"]); for (const [i, c] of Object.entries(G.cpu)) { assert.ok(c.b >= 0.3 && c.b <= NW.buyBy && c.s >= c.b + 0.3 && c.s <= NW.len, JSON.stringify(c)); const d = nwAt(G, c.s) - nwAt(G, c.b); sum[i] += d; if (d <= 0) neg[i]++; }
    for (const s of [-0.4, 1, G.tc - 0.1, G.tc + 0.2, 9.5]) { const v = BG.boardView(st, NB, t0 + s * 1000), j = JSON.stringify(v); assert.ok(!/"phi"|"tc"|"dph"|"cpu":\{|"me":/.test(j), "筋書きは、入れない"); assert.deepEqual(Object.keys(v.mini), ["kind", "t0", "e", "n0", "px", "res"]);
      v.mini.px.forEach((p, k) => assert.equal(p, nwPx(G, (v.mini.n0 + k) * NW.dt))); assert.ok(!v.mini.px.length || (v.mini.n0 + v.mini.px.length - 1) * NW.dt <= s + NW.ahead + 1e-9); assert.ok(v.mini.px.length <= Math.round((NW.back + NW.ahead) / NW.dt) + 1);
      v.mini.res.forEach((x, i) => { if (x && i > 0) assert.ok(G.cpu[i].b <= s && x.b === nwAt(G, G.cpu[i].b) && (x.s == null ? G.cpu[i].s > s : x.s === nwAt(G, G.cpu[i].s))); }); }
  }
  assert.ok(lo >= 55 && hi <= 145, `値段の幅 ${lo}〜${hi}`); assert.ok(jump <= 26, `1きざみの動き ${jump}(ずれを変えるときも、飛ばない)`);
  assert.ok(sum[2] < sum[3] && sum[3] < sum[1], `差の平均は、慎重(CPU 2)< ふつう(CPU 3)< 強気(CPU 1): ${sum.map((x) => Math.round(x / N))}`); assert.ok(neg.every((x) => x === 0), `CPU の差は、いつもプラス: ${neg}`);
});

test("早押しせり: 盤の株が、定価の 150% から 50% まで下がる。先に押した人が、その値段を盤のコインで払って買う。足りない間は、押せない。CPU は、限度以下になった段で買う。だれも買わなければ、流れる", () => {
  const nz = (n) => Array.from({ length: 11 }, () => Array(n).fill(0)), none = { lim: { 1: 0, 2: 0, 3: 0 }, win: null, kc: -1, tc: null, nz: nz(4) }, none2 = { ...none, lim: { 1: 0 }, nz: nz(2) };
  // 止まったのは CPU(自分と CPU 1人の盤): 終わったら、自分の番にもどるので、コインの動きを、そのまま見られる
  let st = nmEntry(1, DUO, "bid"); const it = st.wait.item, L = it.list, P = (k) => nbPx(L, k), id = it.id; let T = nmRun(st, none2, DUO); const t0 = T(0), v = (sec) => BG.boardView(st, DUO, T(sec)).mini, D = (m, now, more) => nmDo(st, m, now, more, DUO);
  assert.deepEqual([NBD.n, NBD.from, NBD.to, NBD.step, NBD.stepMs, st.mini.K], [3, 1.5, 0.5, 0.1, 700, 11]); assert.deepEqual([P(0), P(5), P(10)], [Math.round(L * 1.5), L, Math.round(L * 0.5)]);
  assert.deepEqual(v(-0.5), { kind: "bid", t0, e: -0.5, k: 0, pr: P(0), g: [null, 0.04] }); assert.deepEqual([0.69, 0.7, 3.6, 7.69, 9].map((sec) => [v(sec).k, v(sec).pr]), [[0, P(0)], [1, P(1)], [5, P(5)], [10, P(10)], [10, P(10)]], "0.7秒ごとに、1段下がる");
  // 自分が買う: 押した時点の段の値段を払って、3株を受け取る。番号は1つ進む。2度押しても、1回
  const seq = st.seq, c0 = st.players.map((p) => p.coins); let r = D("buy", T(-0.2)); assert.equal(r.quiet, true, "「よーい」の間は、買えない"); r = D("tick", T(3)); assert.deepEqual([r.quiet, st.seq], [true, seq]);
  assert.throws(() => D("lot", T(3), { sq: 1 }), /ミニゲームのボタンだけ/); r = D("buy", T(3.75));
  assert.deepEqual(r.events[0], { t: "mini", ph: "end", kind: "bid", by: 1, id, symbol: it.symbol, n: 3, list: L, win: { p: 0, k: 5, px: P(5), n: 3, coins: c0[0] - P(5) } }, "3.75秒に届いた → 3.6秒(6段め = 定価ちょうど)で買った");
  assert.deepEqual([st.players.map((p) => p.coins), st.players[0].sh, st.players[1].sh, st.mini, st.miniLast, st.wait, st.cur, st.seq], [[c0[0] - P(5), c0[1]], { [id]: 3 }, {}, null, "bid", null, 0, seq + 1], "払うのは、買った人だけ。順位のごほうびは無い。次は、自分の番");
  assert.equal(BG.boardAct(st, { a: "mini", m: "buy", seq }, () => 0, DUO, T(3.8)).stale, true); assert.deepEqual(st.players[0].sh, { [id]: 3 });
  // コインが足りない間は、押せない(足りる段まで下がれば、買える)
  st = nmEntry(1, DUO, "bid"); T = nmRun(st, none2, DUO); st.players[0].coins = P(6); r = D("buy", T(3.75)); assert.deepEqual([r.quiet, st.mini.me], [true, null]); r = D("buy", T(4.4)); assert.deepEqual([r.events[0].win.k, r.events[0].win.px, st.players[0].coins], [6, P(6), 0]);
  // CPU: 限度以下になった段の、まん中(0.35秒)で買う。それより前に人が押せば、同じ段でも、人が買える。買ったことは、猶予がすぎるまで知らせない
  const cpu = { lim: { 1: P(4) }, win: 1, kc: 4, tc: 3.15, nz: nz(2) }; st = nmEntry(1, DUO, "bid"); T = nmRun(st, cpu, DUO); const c1 = st.players.map((p) => p.coins);
  r = D("tick", T(3.2)); assert.equal(r.quiet, true); assert.ok(!/"lim"|"nz"|"kc"|"tc"|"win"/.test(JSON.stringify(BG.boardView(st, DUO, T(3.2)).mini)), "限度も、だれが買ったかも、まだ出さない"); r = D("tick", T(3.3));
  assert.deepEqual(r.events[0].win, { p: 1, k: 4, px: P(4), n: 3, coins: c1[1] - P(4) }); assert.deepEqual([st.players[1].sh, st.players.map((p) => p.coins), st.cur, st.wait], [{ [id]: 3 }, [c1[0], c1[1] - P(4)], 0, null], "CPU が買った。自分は、何も失わない");
  st = nmEntry(1, DUO, "bid"); T = nmRun(st, cpu, DUO); r = D("buy", T(3.25)); assert.deepEqual([r.events[0].win.p, r.events[0].win.k, r.events[0].win.px], [0, 4, P(4)], "同じ段でも、先に押せば、人が買える");
  st = nmEntry(1, DUO, "bid"); T = nmRun(st, cpu, DUO); r = D("buy", T(3.31)); assert.equal(r.events[0].win.p, 1, "CPU が買ったあとの押しは、間に合わない");
  // だれも買わない: 流れる(何も動かない)。さいごの段(定価の半分)でも、買える
  st = nmEntry(1, DUO, "bid"); T = nmRun(st, none2, DUO); const c2 = JSON.stringify(st.players.map((p) => [p.coins, p.sh])); r = D("tick", T(7.8)); assert.equal(r.quiet, true); r = D("tick", T(7.85)); assert.deepEqual([r.events[0].win, r.events[0].ph], [null, "end"]); assert.equal(JSON.stringify(st.players.map((p) => [p.coins, p.sh])), c2);
  st = nmEntry(1, DUO, "bid"); T = nmRun(st, none2, DUO); r = D("buy", T(7.8)); assert.deepEqual([r.events[0].win.k, r.events[0].win.px], [10, P(10)]);
  // 買う気のゲージ(4人の盤): 限度に近づくほど、高い。限度そのものは、出さない
  st = nmEntry(0, NB, "bid"); const L4 = st.wait.item.list, Q = (k) => nbPx(L4, k), gz = (k, lim) => Math.round(Math.max(0.04, Math.min(0.97, ((Q(0) - Q(k)) / (Q(0) - lim)) * NBD.gk)) * 1000) / 1000; T = nmRun(st, { lim: { 1: Q(4), 2: Q(7), 3: 0 }, win: 1, kc: 4, tc: 3.15, nz: nz(4) });
  assert.deepEqual([0, 3, 4].map((k) => BG.boardView(st, NB, T(k * 0.7 + 0.1)).mini.g), [[null, 0.04, 0.04, 0.04], [null, gz(3, Q(4)), gz(3, Q(7)), gz(3, 0)], [null, 0.85, gz(4, Q(7)), gz(4, 0)]]); assert.ok(gz(3, Q(4)) > 0.55 && gz(3, Q(4)) < 0.75);
  // 筋書き: CPU の限度は、性格と、その町のマスと、ゆらぎで決まる。手もとに残すコインは、使わない。いちばん限度の高い CPU が、はじめに届いた段で買う
  let seed = 7; const rand = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; }; const N = 500, avg = [0, 0, 0, 0]; let bought = 0;
  for (let g = 0; g < N; g++) { const poor = g % 5 === 4; st = nmEntry(g % 2, NB, "bid", (x) => { if (g % 3 === 0) { x.sq[1].owner = 1; x.sq[2].owner = 1; } if (poor) x.players[2].coins = 300; }); const item = st.wait.item; nmDo(st, "play", 1e9, {}, NB, rand); const G = st.mini, px0 = nbPx(item.list, 0);
    for (const i of [1, 2, 3]) { const p = st.players[i], keep = NB.cpu[p.name].keep, own = st.sq.filter((x) => x.kind === "stock" && x.id === item.id && x.owner === i).length, base = item.list * NBD.base[NB.cpu[p.name].nerve] * (1 + Math.min(NBD.townMax, NBD.town * own));
      assert.ok(G.lim[i] <= p.coins - keep && G.lim[i] <= Math.round(base * (1 + NBD.noise)) && (G.lim[i] >= Math.round(base * (1 - NBD.noise)) - 1 || G.lim[i] === p.coins - keep), `限度 ${G.lim[i]} / ${base}`); if (!poor && g % 3) avg[i] += G.lim[i] / item.list; }
    const top = [1, 2, 3].sort((a, b) => G.lim[b] - G.lim[a] || a - b)[0], kc = Array.from({ length: 11 }, (_, k) => k).find((k) => nbPx(item.list, k) <= G.lim[top]);
    assert.deepEqual([G.win, G.kc, G.tc], kc == null ? [null, -1, null] : [top, kc, Math.round((kc + NBD.cpuAt) * NBD.stepMs) / 1000]); if (kc != null) bought++; assert.ok(G.nz.length === 11 && G.nz.every((row) => row.every((x) => Math.abs(x) <= NBD.gauge)));
    for (const sec of [0.1, 2.9, 7.6]) { const v2 = BG.boardView(st, NB, G.t0 + sec * 1000), j = JSON.stringify(v2); assert.ok(!/"lim"|"nz"|"kc"|"tc"|"K"/.test(j), "筋書きは、入れない"); assert.deepEqual(Object.keys(v2.mini), ["kind", "t0", "e", "k", "pr", "g"]); assert.ok(v2.mini.g.every((x, i) => (i === 0 ? x === null : x >= 0.04 && x <= 0.97)) && v2.mini.pr <= px0); assert.deepEqual(v2.wait.item, item); } }
  assert.ok(avg[2] < avg[3] && avg[3] < avg[1], `限度の平均は、慎重 < ふつう < 強気: ${avg.map((x) => (x / N).toFixed(2))}`); assert.ok(bought === N, "CPU は、どこかの段で、かならず買う気がある");
});

test("窓口(screen130): ミニゲームの時計は、サーバーが渡す。様子を見に来ただけの返事は、軽い。画面と同じ形の注文で、さいごまで通る。MINI を切ると、カードだけ", async () => {
  const { cg } = fakeCg(), rows = (await stockFetchFull(cg)).rows.filter((r) => r.ok), q = [], rand = (n) => (q.length ? q.shift() : 0) % n; let t = 1e12, on = true, rate = 1;
  const api = tryApiNow({ cg, lineup: () => rows, asOf: () => t, logos: () => true, on: () => true, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", board: { on: () => true, mini: () => on, miniRate: () => rate } }, { rand, now: () => t });
  const act = (g, a, more = {}) => api.board.act(g.id, { do: "act", id: g.id, a, seq: g.seq, ...more }), land = async () => { let g = await api.board.start([]); q.push(5, 5); g = act(g, "roll"); assert.deepEqual(g.wait.dice, [6, 6]); return act(g, "pick", { i: 0 }); }; // サイコロ 6 で、出来事マス(6)へ
  assert.equal(api.list().mini, true); let g = await land(); assert.deepEqual(g.wait, { type: "mini", kind: "pop", phase: "entry", by: 0, card: true }); assert.equal(g.mini, null); assert.equal(g.miniCfg.tickMs, 200);
  // 様子を見に来ただけ: 軽い返事(盤の全部は、送らない)。番号は、進まない
  let r = act(g, "mini", { m: "tick" }); assert.deepEqual(r, { id: g.id, quiet: true, seq: g.seq, now: t, mini: null, events: [] });
  g = act(g, "mini", { m: "play" }); assert.deepEqual(g.events, [{ t: "mini", ph: "go", kind: "pop", by: 0, t0: t + 1000 }]); assert.deepEqual([g.now, g.mini.e, g.wait.phase], [t, -1, "run"]);
  t += 2000; r = act(g, "mini", { m: "tick" }); assert.deepEqual(Object.keys(r), ["id", "quiet", "seq", "now", "mini", "events"]); assert.deepEqual([r.mini.e, r.seq, r.now], [1, g.seq, t], "時計は、サーバーの時刻"); assert.ok(!/"T"|"tell"|"fake"|"cpu"|"sold"/.test(JSON.stringify(r)));
  assert.deepEqual(r.mini.res, [null, null, null, null]); t += 800; r = act(g, "mini", { m: "tick" }); assert.deepEqual(r.mini.res.map((x) => !!x), [false, true, true, true], "CPU は、震えを見て売った(乱数が 0 の筋書き)"); assert.equal(r.mini.shake, true);
  // 売る → 全員が売ったので、すぐ終わる。自分が1位: 画面と同じ形(会社は co。id は、ゲームの番号)で、株をえらぶ
  t += 350; g = act(g, "mini", { m: "sell" }); assert.deepEqual([g.events[0].t, g.events[0].ph, g.events[0].order, g.events[0].res[0]], ["mini", "end", [0, 1, 2, 3], BG.popMul(2)]); assert.deepEqual([g.wait.phase, g.wait.place, g.wait.n], ["pick", 1, 3]); assert.equal(g.mini, null);
  const co = g.co[1].id, coins = g.players.map((p) => p.coins); r = act(g, "mini", { m: "shares", co }); assert.deepEqual(r.events.slice(0, 2).map((e) => [e.t, e.p, e.place, e.n]), [["prize", 0, 1, 3], ["prize", 1, 2, 1]]); assert.equal(r.co[1].held[0], 3);
  assert.equal(r.events[0].id, co); assert.equal(act(g, "mini", { m: "shares", co }).stale, true, "2度押しても、1回"); assert.equal(api.board.view(g.id).co[1].held[0], 3); assert.equal(r.players[0].coins, coins[0], "コインは、動かない");
  // 起きる割合の付けかえ(手元の確かめ用): 0 なら、出ない。決めていなければ、決まりどおり(半分)
  rate = 0; g = await land(); assert.ok(g.events.some((e) => e.t === "card") && !g.events.some((e) => e.t === "mini")); rate = null; q.length = 0; g = await api.board.start([]); q.push(5, 5); g = act(g, "roll"); q.push(499); g = act(g, "pick", { i: 0 }); assert.equal(g.wait.type, "mini");
  // スイッチを切る: 一覧に出さない。出来事マスは、カードだけ。入口で止まっていたゲームは、次の操作で、カードにもどる
  on = false; assert.equal(api.list().mini, undefined); r = act(g, "mini", { m: "play" }); assert.deepEqual(r.events.slice(0, 2).map((e) => e.t), ["mini", "card"]); assert.equal(r.miniCfg, null); rate = 1; g = await land(); assert.ok(g.events.some((e) => e.t === "card") && !g.events.some((e) => e.t === "mini")); assert.equal(g.miniCfg, null);
  // 種類をしぼる(MINI_KINDS): 決めた種類だけが出る。知らない名前だけなら、ミニゲームは出ない。波のり・早押しせりも、画面と同じ形の注文(m: "buy"・"sell")で、さいごまで通る
  on = true; rate = 1; let kinds = ["wave"]; const api2 = tryApiNow({ cg, lineup: () => rows, asOf: () => t, logos: () => true, on: () => true, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", board: { on: () => true, mini: () => on, miniRate: () => rate, miniKinds: () => kinds } }, { rand, now: () => t });
  const act2 = (x, a, more = {}) => api2.board.act(x.id, { do: "act", id: x.id, a, seq: x.seq, ...more }), land2 = async () => { let x = await api2.board.start([]); q.length = 0; q.push(5, 5); x = act2(x, "roll"); return act2(x, "pick", { i: 0 }); };
  g = await land2(); assert.deepEqual([g.wait.kind, g.wait.phase, g.miniCfg.wave, g.miniCfg.graceMs], ["wave", "entry", { len: 10, buyBy: 5, dt: 0.06 }, 150]); g = act2(g, "mini", { m: "play" }); assert.deepEqual([g.mini.kind, g.mini.px, g.mini.res], ["wave", [], [null, null, null, null]]);
  t += 3150; r = act2(g, "mini", { m: "buy" }); assert.equal(r.quiet, undefined); assert.equal(typeof r.mini.res[0].b, "number"); assert.ok(r.mini.px.length >= 20 && !/"phi"|"dph"|"tc"/.test(JSON.stringify(r))); t += 3000; r = act2(r, "mini", { m: "sell" }); assert.equal(typeof r.mini.res[0].s, "number");
  t += 5000; r = act2(r, "mini", { m: "tick" }); assert.deepEqual([r.events[0].kind, r.events[0].ph, r.events[0].res.length], ["wave", "end", 4]); assert.equal(r.events[0].res[0].d, r.events[0].res[0].s - r.events[0].res[0].b);
  kinds = ["bid"]; g = await land2(); assert.deepEqual([g.wait.kind, g.wait.item.n, g.miniCfg.bid], ["bid", 3, { from: 1.5, step: 0.1, steps: 11, stepMs: 700 }]); const c0 = g.players[0].coins, L = g.wait.item.list; g = act2(g, "mini", { m: "play" }); assert.deepEqual([g.mini.kind, g.mini.k, g.mini.pr, g.wait.item.list], ["bid", 0, Math.round(L * 1.5), L]);
  t += 1000 + 150; r = act2(g, "mini", { m: "buy" }); assert.deepEqual([r.events[0].kind, r.events[0].win.p, r.events[0].win.k, r.events[0].win.px, r.events[0].win.coins], ["bid", 0, 0, Math.round(L * 1.5), c0 - Math.round(L * 1.5)], "始まってすぐ押した: いちばん上の段で買った"); assert.equal(r.co.find((x) => x.id === g.wait.item.id).held[0], 3);
  kinds = ["pop", "bid"]; for (let n = 0; n < 6; n++) { q.length = 0; let x = await api2.board.start([]); q.push(5, 5); x = act2(x, "roll"); q.push(0, n % 2); x = act2(x, "pick", { i: 0 }); assert.ok(["pop", "bid"].includes(x.wait.kind), "しぼった種類だけが出る"); } assert.equal(api2.list().mini, true);
  kinds = ["nope"]; assert.equal(api2.list().mini, undefined, "知らない名前だけ: ミニゲームは出ない"); g = await land2(); assert.ok(g.events.some((e) => e.t === "card") && !g.events.some((e) => e.t === "mini")); kinds = null; assert.equal(api2.list().mini, true);
  assert.match(read("scripts", "try-core.mjs"), /const r = B\.boardAct\(g\.st, action \|\| \{\}, rand, cfg\(\), t\); if \(r\.quiet\) return \{ id: String\(id\), quiet: true, seq: g\.st\.seq, now: t, mini: B\.boardMini\(g\.st, cfg\(\), t\), events: \[\] \};/);
  for (const f of ["web.mjs", "try-server.mjs"]) { if (!fs.existsSync(path.join(root, "scripts", f))) continue; const src = read("scripts", f); // 様子を見に来る回(?tick=1)は、全体の回数に入れず、専用の上限で数える。中身が「様子を見る」でなければ、断る
    assert.match(src, /const tick = p === "\/api\/try\/board" && post && url\.searchParams\.get\("tick"\) === "1";/, f); assert.match(src, /!tick && tooMany\(/, f); assert.match(src, /BOARD\.mini\?\.tickPerMin \|\| BOARD\.perMin/, f); assert.match(src, /if \(tick && !\(body\.a === "mini" && body\.m === "tick"\)\) return reply\(400,/, f); } assert.equal(NM.tickPerMin, 1200);
  assert.match(read("web", "try.html"), /tyApi\(m === "tick" \? "\/api\/try\/board\?tick=1" : "\/api\/try\/board", true, \{ do: "act", id: BD\.id, a: "mini", m, seq: BD\.seq \}\)/);
});

// ---- 通信対戦(screen134): 4人までの部屋。空いた席は CPU。持ち時間を過ぎた番は、おまかせ。試合は、だれでも見られる(見るだけ)
test("通信対戦の決まり: 席ごとに、人か CPU。盤は、見る人の席の目で。おまかせ(boardAuto)は、人の番を CPU のやり方で1つ進める", () => {
  const C = { ...BG.BOARD, mini: null }, rows = brows(11); let x = 0; const rnd = (n) => x++ % n;
  const st = BG.boardNew(rows, [], rnd, C, null, 30, [{ name: "@AAAA…1111", cards: ["s3"] }, { name: "@BBBB…2222", cards: ["s5", "s3"] }, null, null]);
  assert.deepEqual(st.players.map((p) => [p.name, p.cpu]), [["@AAAA…1111", false], ["@BBBB…2222", false], ["cpu2", true], ["cpu3", true]], "人の席は、渡した名前。CPU の席は、席の番号の名前");
  assert.ok(st.players[0].hand.some((h) => h.id === "s3" && !h.loan) && st.players[1].hand.some((h) => h.id === "s5" && !h.loan), "持ちこんだカードは、その人の手に入る");
  const towns = [...new Set(st.sq.filter((s) => s.kind === "stock").map((s) => s.id))]; assert.ok(towns.includes("s3") && towns.includes("s5"), "町になる会社は、人が持ちこんだカードから(席の順に1枚ずつ)");
  const solo = BG.boardNew(rows, ["s1"], fixed(1), C); assert.deepEqual(solo.players.map((p) => [p.name, p.cpu]), [["you", false], ["cpu1", true], ["cpu2", true], ["cpu3", true]], "席を渡さなければ、これまでどおり(0番が人)");
  // 見る人の席の目: カードがある銘柄の値引きは、その人の分だけ
  const only = st.players[1].hand.map((h) => h.id).find((id) => !st.players[0].hand.some((h) => h.id === id) && st.sq.some((s) => s.id === id)); assert.ok(only, "1番だけが持つカードの会社が、盤にある");
  const i5 = st.sq.findIndex((s) => s.kind === "stock" && s.id === only), v0 = BG.boardView(st, C, 0, 0), v1 = BG.boardView(st, C, 0, 1), vw = BG.boardView(st, C, 0, -1);
  assert.equal(v0.sq[i5].card, false); assert.equal(v1.sq[i5].card, true); assert.equal(v1.sq[i5].price, Math.round(v0.sq[i5].price * (1 - C.cardOff)), "カードの値引きは、持っている人にだけ"); assert.deepEqual(vw.sq[i5], v0.sq[i5], "見るだけの人は、0番の席の目");
  // 人の操作のあと、つぎの人の番で止まる(人の番を、勝手に進めない)
  let r = BG.boardAct(st, { a: "roll", seq: st.seq }, rnd, C, 1); assert.equal(st.wait.type, "pick"); assert.equal(st.cur, 0);
  for (let k = 0; k < 8 && st.cur === 0; k++) r = BG.boardAuto(st, rnd, C, 2); // のこりを、おまかせで
  assert.equal(st.cur, 1, "0番の番が終わったら、1番(人)の番で止まる"); assert.equal(st.wait, null); assert.ok(r.events.length > 0);
  // おまかせ: サイコロ → えらぶ → 買う・見送る。番が終わると、つぎの CPU も進んで、つぎの人で止まる
  const seen = []; for (let k = 0; k < 8 && st.cur === 1; k++) { const a = BG.boardAuto(st, rnd, C, 3); seen.push(...a.events.map((e) => e.t)); }
  assert.ok(seen.includes("roll") && seen.includes("pick") && seen.includes("move"), `おまかせのできごと ${seen}`); assert.equal(st.cur, 0, "1番 → CPU 2人 → 0番"); assert.equal(st.turn, 2);
  assert.throws(() => { st.players[0].cpu = true; BG.boardAct(st, { a: "roll", seq: st.seq }, rnd, C, 4); }, /いまは、操作できません/, "るす番(CPU)にした席は、人の操作を受けない");
  const before = st.turn; r = BG.boardAuto(st, rnd, C, 5); assert.ok(st.cur === 1 && st.turn === before && r.events.some((e) => e.t === "roll" && e.p === 0), "るす番の席の番は、CPU として進む(つぎの人で止まる)");
  st.over = true; assert.deepEqual(BG.boardAuto(st, rnd, C, 6), { events: [], stale: true });
  for (const k of ["codeLen", "turnMs", "miss", "goneMs", "max", "ttlMs", "logKeep", "behind", "list", "eyeMs", "eyes", "pollPerMin", "watchPerMin", "actPerMin"]) assert.ok(BG.BOARD.room[k] > 0, `部屋の決まり ${k}`);
  assert.equal(BG.BOARD.room.turnMs, 120e3, "1つの番の持ち時間は、2分"); assert.equal(BG.BOARD.room.miss, 2);
});

test("通信対戦の窓口: 部屋を作る・すわる・始める・番を回す。見るのは、だれでも。合言葉は、席の人と、合言葉で開いた人にだけ", async () => {
  const { cg } = fakeCg(), rows = (await stockFetchFull(cg)).rows.filter((r) => r.ok); let t = Date.now(), x = 0, open = true, roomOn = true, listOn = true;
  const src = { cg, lineup: () => rows, asOf: () => t, logos: () => true, on: () => open, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", board: { on: () => true, room: () => roomOn, roomList: () => listOn, miniRate: () => 0 } }; // ここでは、番の回し方を見る(ミニゲームは、起きない割合にしておく。ミニゲームは、下の screen136 の確かめで)
  const api = tryApiNow(src, { rand: (n) => x++ % n, now: () => t }), R = api.board.room, who = (c) => ({ id: `${c.repeat(4)}wallet${c}`, name: `${c.repeat(4)}…${c.repeat(4)}` }), [A, Bq, Cq, D, E] = ["A", "B", "C", "D", "E"].map(who);
  assert.throws(() => R.create(null, {}), (e) => e.status === 401, "作れるのは、ログインした人だけ");
  let v = R.create(A, { mode: 30, cards: [rows[0].id], pawn: "/nft/img/egg.png" }); const code = v.room.code, w = v.room.w;
  assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/, "合言葉は、まぎらわしい字(0・1・I・O)を使わない6文字"); assert.ok(w && w !== code && !w.includes(code));
  assert.deepEqual([v.room.phase, v.room.me, v.room.mode, v.room.n], ["lobby", 0, 30, 0]); assert.deepEqual(v.room.seats, [{ name: "AAAA…AAAA", pawn: "/nft/img/egg.png" }, null, null, null]);
  assert.equal(R.create(who("Z"), { pawn: "https://evil.example/x.png" }).room.seats[0].pawn, undefined, "コマの絵は、このサイトの中の NFT の絵の場所だけ");
  // 見る: だれでも。見るための番号(w)では、合言葉は返らない。w では、すわれない
  assert.equal(R.view(null, { code }).room.code, code); assert.equal(R.view(null, { w }).room.code, undefined); assert.equal(R.view(null, { w }).room.me, -1); assert.equal(R.view(Bq, { w }).room.code, undefined);
  assert.throws(() => R.sit(Bq, { w }), (e) => e.status === 404, "すわるには、合言葉が要る"); assert.throws(() => R.sit(null, { code }), (e) => e.status === 401); assert.throws(() => R.view(null, { code: "ZZZZZZ" }), (e) => e.status === 404);
  assert.equal(R.view(null, { code: code.toLowerCase() }).room.code, code, "小文字で打っても、同じ部屋");
  // すわる: 空いている席へ。2度すわっても、席は1つ。5人めは、すわれない
  v = R.sit(Bq, { code, cards: [rows[1].id] }); assert.equal(v.room.me, 1); v = R.sit(Bq, { code }); assert.equal(v.room.me, 1); assert.equal(v.room.seats.filter(Boolean).length, 2);
  R.sit(Cq, { code }); R.sit(D, { code }); assert.throws(() => R.sit(E, { code }), (e) => e.status === 409 && /席が、いっぱい/.test(e.message));
  // 席を立つ(始まる前): うしろの人が、前へつめる。作った人が立ったら、つぎの人が、作った人の代わり
  v = R.leave(Cq, { code }); assert.equal(v.room.me, -1); assert.deepEqual(R.view(null, { code }).room.seats.map((s) => s && s.name), ["AAAA…AAAA", "BBBB…BBBB", "DDDD…DDDD", null]);
  R.leave(D, { code }); await assert.rejects(() => R.start(Bq, { code }), (e) => e.status === 403, "始められるのは、作った人(0番の席)だけ");
  // ほかの部屋を作ると、前の部屋の席は空く(ひとりが、すわれる部屋は1つ)
  const other = R.create(Cq, {}).room.code; R.sit(Cq, { code }); assert.throws(() => R.view(null, { code: other }), (e) => e.status === 404, "だれもいなくなった部屋は、消える"); R.leave(Cq, { code });
  // 一覧: 始まる前の部屋は、出ない
  assert.equal(R.list().rooms.some((r) => r.w === w), false);
  // 始める: 空いた席は、CPU。2度押しても、始まるのは1回
  v = await R.start(A, { code, since: 0 }); assert.equal(v.room.phase, "play"); assert.deepEqual(v.players.map((p) => [p.name, p.cpu]), [["@AAAA…AAAA", false], ["@BBBB…BBBB", false], ["cpu2", true], ["cpu3", true]]);
  assert.equal(v.miniCfg.readyMs, BG.BOARD.room.readyMs, "通信対戦でも、ミニゲームの決まりが届く(「よーい」は、部屋用の長さ。screen136)"); assert.equal(v.room.due, t + BG.BOARD.room.turnMs, "持ち時間は、2分"); const seq0 = v.seq;
  assert.equal((await R.start(A, { code })).seq, seq0); assert.throws(() => R.sit(E, { code }), (e) => e.status === 409 && /もう始まっています/.test(e.message)); assert.equal(R.sit(Bq, { code }).room.me, 1, "席の人は、そのまま");
  const li = R.list().rooms.find((r) => r.w === w); assert.ok(li && !JSON.stringify(li).includes(code), "試合中の部屋は、一覧に出る。合言葉は、入れない"); assert.deepEqual(li.seats.map((s) => s.cpu), [false, false, true, true]); assert.equal(li.seats[0].pawn, "/nft/img/egg.png");
  listOn = false; assert.deepEqual(R.list().rooms, []); listOn = true;
  // 番: 進められるのは、その席の人だけ。ほかの人・古い画面からの操作は、何も起きない
  assert.throws(() => R.act(null, { code, a: "roll", seq: seq0 }), (e) => e.status === 401); assert.throws(() => R.act(E, { code, a: "roll", seq: seq0 }), (e) => e.status === 403);
  let b = R.act(Bq, { code, a: "roll", seq: seq0 }); assert.equal(b.stale, true); assert.equal(b.cur, 0); assert.equal(b.seq, seq0);
  let a = R.act(A, { code, a: "roll", seq: seq0, since: v.room.n }); assert.equal(a.wait.type, "pick"); assert.deepEqual(a.events.map((e) => e.t), ["roll"]);
  assert.equal(R.act(A, { code, a: "pick", i: 0, seq: seq0 }).stale, true, "古い番号(seq)の操作は、何も起きない");
  for (let k = 0; k < 6 && a.cur === 0; k++) a = R.act(A, { code, ...(a.wait.type === "pick" ? { a: "pick", i: 0 } : { a: "pass" }), seq: a.seq, since: a.room.n });
  assert.equal(a.cur, 1, "0番の番が終わると、1番(人)の番"); assert.equal(a.wait, null);
  // できごとは、受け取った数のつづきから。変わりなければ、軽い返事。はじめて開いた画面・遅れすぎた画面は、いまの盤だけ
  b = R.view(Bq, { code, since: 0 }); assert.equal(b.room.n, a.room.n); assert.equal(b.events.length, a.room.n); assert.equal(b.reset, undefined); assert.equal(b.cur, 1);
  const q = R.view(Bq, { code, since: b.room.n, seq: b.seq, rev: b.room.rev }); assert.equal(q.quiet, true); assert.equal(q.sq, undefined); assert.equal(q.room.n, b.room.n);
  const s1 = R.view(null, { w, v: "eye-1" }); assert.deepEqual([s1.reset, s1.events.length, s1.room.me, s1.sq.length], [true, 0, -1, 44]); assert.equal(s1.room.eyes, 1, "見ている人の数");
  R.view(null, { w, v: "eye-2" }); assert.equal(R.view(A, { code }).room.eyes, 2); assert.equal(R.view(null, { w, since: 5.5 }).reset, true); assert.equal(R.view(null, { w, since: -3 }).reset, true); assert.equal(R.view(null, { w, since: 1e9 }).reset, true);
  assert.deepEqual(Object.keys(s1).sort(), Object.keys(b).filter((k) => k !== "reset").concat("reset").sort(), "見るだけの人に返すものは、席の人と同じ形(操作は、できない)");
  // 止めるスイッチ
  roomOn = false; for (const f of [() => R.view(null, { w }), () => R.list(), () => R.create(A, {}), () => R.act(A, { code })]) assert.throws(f, (e) => e.status === 404 && /通信対戦は、いま準備中/.test(e.message)); roomOn = true;
  open = false; assert.throws(() => R.view(null, { w }), (e) => e.status === 404); open = true;
  // 部屋の数の上限・覚えておく時間
  const tiny = tryApiNow(src, { now: () => t, K: { ...BG.BOARD, room: { ...BG.BOARD.room, max: 1 } } }).board.room; tiny.create(A, {}); assert.throws(() => tiny.create(Bq, {}), (e) => e.status === 503 && /部屋が、いっぱい/.test(e.message));
  t += BG.BOARD.room.ttlMs + 1; R.list(); assert.throws(() => R.view(null, { w }), (e) => e.status === 404, "だれも来なくなった部屋は、消える"); assert.equal(R.count(), 0);
  assert.equal(tryApiNow({ ...src, board: undefined }).board, null);
});

test("通信対戦の時間: 持ち時間(2分)を過ぎた番は、おまかせ。2回つづくと、るす番(CPU が代わる)。もどれる。人がいなくなったら、止めておく。おしまいのあと、同じ部屋で もう1回", async () => {
  const { cg } = fakeCg(), rows = (await stockFetchFull(cg)).rows.filter((r) => r.ok); let t = Date.now(), x = 0; const RK = BG.BOARD.room;
  const src = { cg, lineup: () => rows, asOf: () => t, logos: () => true, on: () => true, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", board: { on: () => true, miniRate: () => 0 } }; // ミニゲームは、起きない割合(番の持ち時間だけを見る)
  const R = tryApiNow(src, { rand: (n) => x++ % n, now: () => t }).board.room, A = { id: "walletA", name: "AAAA…AAAA" }, Bq = { id: "walletB", name: "BBBB…BBBB" };
  const code = R.create(A, { mode: 30 }).room.code; R.sit(Bq, { code }); let v = await R.start(A, { code, since: 0 });
  /** A の番を、ふつうに進める(サイコロ → 先頭の目 → 見送る) */
  const play = () => { let a = R.view(A, { code }); const t0 = a.turn; for (let k = 0; k < 8 && a.cur === 0 && a.turn === t0 && !a.over; k++) a = R.act(A, { code, ...(!a.wait ? { a: "roll" } : a.wait.type === "pick" ? { a: "pick", i: 0 } : { a: "pass" }), seq: a.seq }); return a; };
  v = play(); assert.equal(v.cur, 1); const due = v.room.due; assert.equal(due, t + RK.turnMs, "番が変わるたびに、持ち時間を数え直す");
  // 持ち時間の中は、待つ
  t += RK.turnMs - 1; R.view(Bq, { code }); v = R.view(A, { code }); assert.equal(v.cur, 1); assert.equal(v.turn, 1);
  // 過ぎたら、その番は、おまかせ(だれが見に来ても、進む)。1回めは、まだ るす番にしない
  t += 2; v = R.view(null, { w: v.room.w }); assert.equal(v.cur, 0, "B の番は、おまかせで終わって、CPU 2人も進み、A の番"); assert.equal(v.turn, 2); assert.equal(v.room.seats[1].away, undefined); assert.equal(v.players[1].cpu, false);
  // 自分で進めると、数え直し(つづけて2回、でなければ、るす番にならない)
  v = play(); assert.equal(v.cur, 1); let bb = R.view(Bq, { code }); for (let k = 0; k < 8 && bb.cur === 1; k++) bb = R.act(Bq, { code, ...(!bb.wait ? { a: "roll" } : bb.wait.type === "pick" ? { a: "pick", i: 0 } : { a: "pass" }), seq: bb.seq });
  v = play(); assert.equal(v.cur, 1); t += RK.turnMs + 1; R.view(A, { code }); v = R.view(Bq, { code }); assert.equal(v.cur, 0); assert.equal(v.room.seats[1].away, undefined, "あいだに自分で進めていれば、1回の時間切れでは、るす番にならない");
  // つづけて2回めの時間切れで、るす番(A は、その間も画面を見ている)
  v = play(); assert.equal(v.cur, 1); t += RK.turnMs + 1; assert.ok(RK.goneMs > RK.turnMs, "持ち時間の間、目をはなしただけでは、るす番にしない"); R.view(Bq, { code }); v = R.view(A, { code }); assert.equal(v.cur, 0); assert.equal(v.room.seats[1].away, true, "つづけて2回 時間切れ: るす番"); assert.equal(v.players[1].cpu, true);
  // るす番の席は、待たずに、CPU として進む
  const turn = v.turn; v = play(); assert.equal(v.cur, 0); assert.equal(v.turn, turn + 1, "A が終えると、B(るす番)と CPU 2人が、すぐ進む");
  assert.equal(R.act(Bq, { code, a: "roll", seq: v.seq }).stale, true, "るす番の間は、操作できない");
  // もどる
  v = R.back(Bq, { code }); assert.equal(v.room.seats[1].away, undefined); assert.equal(v.players[1].cpu, false); v = play(); assert.equal(v.cur, 1, "もどったら、B の番で止まる");
  let b = R.act(Bq, { code, a: "roll", seq: v.seq }); assert.equal(b.stale, undefined); assert.equal(b.wait.type, "pick");
  // 席を立つ(試合中): 番の途中なら、のこりは おまかせ。そのあと、るす番
  b = R.leave(Bq, { code }); assert.equal(b.room.seats[1].away, true); assert.equal(b.cur, 0); R.back(Bq, { code });
  // 画面から、はなれた席: 番が来たとき、しばらく画面が来ていなければ、すぐ るす番
  t += RK.goneMs + 1; v = play(); assert.equal(v.cur, 0); assert.equal(v.room.seats[1].away, true, "はなれた席は、待たずに るす番");
  // 人が、だれもいなくなったら、止めておく(だれも見ていない試合を、CPU だけで進めない)
  R.leave(A, { code }); const at = R.view(null, { code }); t += RK.turnMs * 5; const later = R.view(null, { code }); assert.equal(later.seq, at.seq, "止まっている"); assert.equal(later.turn, at.turn); assert.deepEqual(later.room.seats.map((s) => s && s.away), [true, true, null, null]);
  v = R.back(A, { code }); assert.equal(v.room.seats[0].away, undefined); assert.equal(v.players[v.cur].cpu, false, "もどると、つづきから");
  // おしまいまで: A は自分で、B は るす番
  for (let k = 0; k < 400 && !v.over; k++) v = play();
  assert.equal(v.over, true); assert.equal(v.room.phase, "over"); assert.ok(v.rank && v.rank.length === 4);
  assert.equal(R.act(A, { code, a: "roll", seq: v.seq }).stale, true); assert.throws(() => R.again(Bq, { code }), (e) => e.status === 403, "もう1回は、作った人だけ");
  // もう1回: 同じ部屋・同じ合言葉で、始める前にもどる。るす番のままの人の席は、空く
  const again = R.again(A, { code }); assert.deepEqual([again.room.phase, again.room.n, again.room.code, again.sq], ["lobby", 0, code, undefined]); assert.deepEqual(again.room.seats.map((s) => s && s.name), ["AAAA…AAAA", null, null, null]);
  R.sit(Bq, { code }); v = await R.start(A, { code, since: 0 }); assert.equal(v.room.phase, "play"); assert.equal(v.turn, 1); assert.deepEqual(v.players.map((p) => p.cpu), [false, false, true, true]);
});

// ---- 通信対戦のミニゲーム(screen136): 席の人みんなが、同時に押す。売る・買うは、その人の分だけ。もらうものをえらべるのは、その順位の人だけ
test("通信対戦のミニゲーム(決まり): 人ごとに押す。売り抜け・波のりは、その人の分だけが変わる。早押しせりは、先に届いた人。もらうものは、その順位の人だけ", () => {
  const C = BG.BOARD, M = C.mini, rows = brows(11), seats = [{ name: "@AAAA…1111", cards: [] }, { name: "@BBBB…2222", cards: [] }, null, null], g = M.graceMs;
  const mk = (kind, more = {}) => { const st = BG.boardNew(rows, [], fixed(1), C, null, 30, seats); st.wait = { type: "mini", kind, phase: "entry", by: 0, card: true, ...more }; const r = BG.boardAct(st, { a: "mini", m: "play", seq: st.seq }, fixed(1), C, 1e9, 0); assert.deepEqual(r.events.map((e) => e.ph), ["go"]); return st; };
  const at = (st, sec) => st.mini.t0 + Math.round(sec * 1000) + g, D = (st, m, sec, who, more = {}) => BG.boardAct(st, { a: "mini", m, seq: st.seq, ...more }, fixed(1), C, at(st, sec), who);
  // 売り抜け: 2人の人と、CPU 2人
  let st = mk("pop"); assert.deepEqual(st.mini.bot, [false, false, true, true], "始まった時に CPU だった席を、覚えておく"); Object.assign(st.mini, { T: 5, tell: null, fake: null, cpu: { 2: 2, 3: null } });
  let r = D(st, "sell", 1, 1); assert.equal(r.quiet, undefined); assert.deepEqual(st.mini.sold, { 1: 1 }, "1番の人が売った: 1番の分だけ"); assert.deepEqual(BG.boardMini(st, C, at(st, 1.2)).res.map((x) => x && x.m), [null, BG.popMul(1, M.pop), null, null]);
  assert.equal(D(st, "sell", 1.5, 1).quiet, true, "同じ人の2度押しは、はじめの1回だけ"); assert.equal(D(st, "sell", 1.6, 2).quiet, true, "CPU の席からは、押せない"); assert.deepEqual(st.mini.sold, { 1: 1 });
  st.players[1].cpu = true; r = D(st, "sell", 3, 0); assert.deepEqual(st.mini.sold, { 0: 3, 1: 1 }, "0番の人も、自分の分を売れる(途中で、ほかの席が るす番になっても、その回は、そのまま)"); st.players[1].cpu = false;
  r = D(st, "tick", 5.2); const end = r.events[0]; assert.deepEqual([end.t, end.ph, end.order], ["mini", "end", [0, 2, 1]], "高く売った順: 0番(3秒)→ CPU(2秒)→ 1番(1秒)。売らなかった CPU は、順位なし"); assert.deepEqual(end.res.map((x) => x != null), [true, true, true, false]);
  assert.deepEqual([st.wait.phase, st.wait.who, st.wait.place], ["pick", 0, 1], "1位は人: その人が、えらぶのを待つ");
  assert.throws(() => BG.boardAct(st, { a: "mini", m: "auto", seq: st.seq }, fixed(1), C, at(st, 6), 1), /いまは、操作できません/, "ほかの人は、えらべない"); assert.equal(BG.boardAct(st, { a: "mini", m: "tick", seq: st.seq }, fixed(1), C, at(st, 6), 1).quiet, true);
  const co = [...new Set(st.sq.filter((s) => s.kind === "stock").map((s) => s.id))]; r = BG.boardAct(st, { a: "mini", m: "shares", co: co[0], seq: st.seq }, fixed(1), C, at(st, 7), 0);
  assert.deepEqual(r.events.filter((e) => e.t === "prize").map((e) => [e.p, e.place]), [[0, 1], [2, 2]], "1位(人)がえらぶと、2位(CPU)は おまかせ"); assert.equal(st.players[0].sh[co[0]], M.prize.first); assert.equal(st.mini, null); assert.equal(st.cur, 1, "止まった人の番が終わって、つぎの人");
  // 2位が人のとき: その人が、えらぶ
  st = mk("pop"); Object.assign(st.mini, { T: 5, tell: null, fake: null, cpu: { 2: 4, 3: null } }); D(st, "sell", 2, 1); r = D(st, "tick", 5.2); assert.deepEqual(r.events[0].order, [2, 1]); assert.deepEqual([st.wait.phase, st.wait.who, st.wait.place], ["pick", 1, 2], "1位(CPU)は おまかせ。2位(人)が、えらぶ");
  r = BG.boardAct(st, { a: "mini", m: "auto", seq: st.seq }, fixed(1), C, at(st, 9), 1); assert.equal(r.events.filter((e) => e.t === "prize" && e.p === 1 && e.place === 2).length, 1);
  // 波のり: 買った時点・売った時点は、人ごと。押さなかった人は、決まった時点で買って、さいごに売ったことになる
  st = mk("wave"); assert.deepEqual(st.mini.hum, { 0: { b: null, s: null }, 1: { b: null, s: null } }); D(st, "buy", 1, 0); D(st, "buy", 2, 1); D(st, "sell", 3, 0); assert.deepEqual(st.mini.hum, { 0: { b: 1, s: 3 }, 1: { b: 2, s: null } });
  assert.equal(D(st, "sell", 3.5, 3).quiet, true, "CPU の席からは、押せない"); r = D(st, "tick", M.wave.len + 0.2); assert.equal(r.events[0].ph, "end"); assert.equal(r.events[0].res.length, 4); assert.ok(r.events[0].res.every((x) => x.b != null && x.s != null));
  // 早押しせり: 先に届いた人が、その段の値段で買う。あとから押した人は、買えない
  const sq0 = rows[0]; st = mk("bid", { item: { id: BG.boardView(BG.boardNew(rows, [], fixed(1), C, null, 30, seats), C).co[0].id, symbol: "X", n: 3, list: 100 } }); const it = st.mini; Object.assign(it, { win: null, kc: -1, tc: null });
  const k1 = 3, t1 = (k1 * M.bid.stepMs) / 1000 + 0.1; r = D(st, "buy", t1, 1); const w = r.events[0].win; assert.deepEqual([r.events[0].ph, w.p, w.k], ["end", 1, k1], "1番の人が、先に押した"); assert.equal(w.px, Math.round(100 * (M.bid.from - M.bid.step * k1))); assert.equal(st.players[1].coins, C.coins - w.px); assert.equal(st.players[0].coins, C.coins);
  void sq0;
});

test("通信対戦のミニゲーム(窓口): みんなの画面が入口まで来てから、始まる。押すのは、番号が古くても届く。見るだけの人は、押せない。えらばない人は、おまかせ", async () => {
  const { cg } = fakeCg(), rows = (await stockFetchFull(cg)).rows.filter((r) => r.ok), RK = BG.BOARD.room; let t = Date.now(), x = 3, roomMini = true;
  const src = { cg, lineup: () => rows, asOf: () => t, logos: () => true, on: () => true, seen: () => {}, view: new Map(), rule: () => ({}), app: "/app", board: { on: () => true, miniRate: () => 1, miniKinds: () => ["pop"], roomMini: () => roomMini } };
  const mkApi = () => tryApiNow(src, { rand: (n) => (x = (x * 1103515245 + 12345) % 2147483648) % n, now: () => t }).board.room, A = { id: "walletA", name: "AAAA…AAAA" }, Bq = { id: "walletB", name: "BBBB…BBBB" }, W = [A, Bq];
  /** ミニゲームの入口が出るまで、2人の番を進める */
  const toMini = async (R) => { const code = R.create(A, { mode: 30 }).room.code; R.sit(Bq, { code }); let v = await R.start(A, { code, since: 0 });
    for (let k = 0; k < 400 && !(v.wait && v.wait.type === "mini") && !v.over; k++) { const c = v.cur, w = v.wait; t += 400; R.view(W[1 - c], { code }); v = R.act(W[c], { code, ...(!w ? { a: "roll" } : w.type === "pick" ? { a: "pick", i: 0 } : { a: "pass" }), seq: v.seq }); } return { code, v }; };
  let R = mkApi(), { code, v } = await toMini(R); assert.equal(v.wait.type, "mini"); assert.equal(v.wait.phase, "entry"); assert.equal(v.miniCfg.readyMs, RK.readyMs, "「よーい」は、部屋用の長さ(3秒)"); assert.ok(RK.readyMs >= 2000);
  const by = v.wait.by, seq0 = v.seq;
  if (by < 2) { const other = 1 - by; assert.equal(v.wait.card, true); assert.equal(R.act(W[other], { code, a: "mini", m: "play", seq: seq0 }).stale, true, "えらべるのは、止まった人だけ"); assert.equal(R.act(W[other], { code, a: "mini", m: "card", seq: seq0 }).stale, true);
    let a = R.act(W[by], { code, a: "mini", m: "play", seq: seq0 }); assert.equal(a.wait.phase, "entry", "あそぶと決めても、ほかの人の画面が来るまでは、始まらない"); assert.equal(a.room.go, true); assert.equal(R.act(W[by], { code, a: "mini", m: "card", seq: seq0 }).stale, true, "決めたあとは、変えられない");
    t += 300; assert.equal(R.view(null, { code, v: "eye" }).wait.phase, "entry"); a = R.act(W[other], { code, a: "mini", m: "ready", seq: seq0 }); assert.equal(a.wait.phase, "run", "みんなの用意がそろったら、始まる"); assert.equal(a.wait.t0, t + RK.readyMs); assert.equal(a.room.go, false, "始まったら、「決まった」の印は消える(つぎの回の入口で、ボタンが出るように)"); }
  else { let a = R.view(A, { code }); assert.equal(a.wait.phase, "entry"); assert.equal(a.room.go, true, "CPU が止まったときは、かならず遊ぶ"); assert.equal(a.wait.card, undefined); a = R.act(A, { code, a: "mini", m: "ready", seq: seq0 }); assert.equal(a.wait.phase, "entry"); a = R.act(Bq, { code, a: "mini", m: "ready", seq: seq0 }); assert.equal(a.wait.phase, "run"); assert.equal(a.wait.t0, t + RK.readyMs); }
  v = R.view(A, { code }); const t0 = v.wait.t0, n0 = v.room.n; assert.deepEqual(v.events.slice(-1).map((e) => [e.t, e.ph]), []); assert.equal(v.mini.kind, "pop");
  // 動いている間: 変わりなければ、軽い返事に、いまの様子が付く。見るだけの人にも
  t = t0 + 500; let q = R.view(A, { code, since: n0, seq: v.seq, rev: v.room.rev }); assert.equal(q.quiet, true); assert.equal(q.mini.kind, "pop"); assert.ok(Math.abs(q.mini.e - 0.5) < 1e-9); const sv = R.view(null, { code, v: "eye" }); assert.equal(sv.mini.kind, "pop"); assert.equal(sv.room.me, -1);
  assert.throws(() => R.act(null, { code, a: "mini", m: "sell", seq: v.seq }), (e) => e.status === 401, "見るだけの人は、押せない");
  // 2人が押す: あとの人の番号(seq)が古くても、届く。CPU の席・関係のない操作は、何も起きない
  t = t0 + 800; let a = R.act(A, { code, a: "mini", m: "sell", seq: v.seq }); const live = a.wait && a.wait.type === "mini" && a.wait.phase === "run";
  if (live) { assert.equal(a.seq, v.seq + 1); assert.ok(a.mini.res[0] && a.mini.res[0].m > 1, "0番が売った"); t = t0 + 1000; const b = R.act(Bq, { code, a: "mini", m: "sell", seq: v.seq /* 古い番号 */ });
    if (b.wait && b.wait.type === "mini" && b.wait.phase === "run") { assert.equal(b.stale, undefined); assert.ok(b.mini.res[1] && b.mini.res[1].m >= a.mini.res[0].m, "1番も売れた(番号が古くても、落とさない)"); assert.equal(R.act(Bq, { code, a: "roll", seq: b.seq }).stale, true, "ミニゲームの間は、ほかの操作は、何も起きない"); } }
  // 時間で終わる(だれかが様子を見に来たとき)。もらうものは、その順位の人。えらばなければ、pickMs で おまかせ
  for (let k = 0; k < 60; k++) { v = R.view(null, { code }); if (!(v.wait && v.wait.type === "mini" && v.wait.phase === "run")) break; t += 500; }
  const log = R.view(A, { code, since: n0 }).events, end = log.find((e) => e.t === "mini" && e.ph === "end"); assert.ok(end && end.order, "終わりのできごと(順位)"); assert.equal(end.res.length, 4);
  for (let k = 0; k < 4; k++) { v = R.view(A, { code }); if (!(v.wait && v.wait.type === "mini")) break; assert.equal(v.wait.phase, "pick"); const who = v.wait.who; assert.ok(who < 2, "待つのは、人がえらぶときだけ");
    assert.equal(R.act(W[1 - who], { code, a: "mini", m: "auto", seq: v.seq }).stale, true, "ほかの人は、えらべない"); t += RK.pickMs - 1; assert.equal(R.view(null, { code }).wait.phase, "pick"); t += 2; R.view(null, { code }); } // 過ぎたら、おまかせ
  v = R.view(A, { code }); assert.ok(!(v.wait && v.wait.type === "mini"), "ミニゲームが終わって、つぎへ進む"); assert.ok(R.view(A, { code, since: n0 }).events.some((e) => e.t === "prize") || end.order.length === 0, "順位の人に、もらうものが渡る");
  // 止まった人が、えらばないまま 番の持ち時間が切れたら、あそぶ。ほかの人の用意が来なくても、readyWaitMs で始まる。止まった人が部屋を出ても、同じ
  R = mkApi(); ({ code, v } = await toMini(R)); let by2 = v.wait.by;
  if (by2 < 2) { t = v.room.due + 1; R.view(W[by2], { code }); a = R.view(W[1 - by2], { code }); assert.equal(a.wait.phase, "entry"); assert.equal(a.room.go, true, "時間切れ: あそぶ"); assert.equal(a.room.seats[by2].away, undefined, "1回めの時間切れでは、るす番にしない");
    t += RK.readyWaitMs - 1; assert.equal(R.view(W[by2], { code }).wait.phase, "entry"); t += 2; a = R.view(W[by2], { code }); assert.equal(a.wait.phase, "run", "用意が来なくても、待つのは readyWaitMs まで"); assert.equal(a.wait.t0, t + RK.readyMs); }
  R = mkApi(); ({ code, v } = await toMini(R)); by2 = v.wait.by;
  if (by2 < 2) { a = R.leave(W[by2], { code }); assert.equal(a.room.seats[by2].away, true); a = R.view(W[1 - by2], { code }); assert.equal(a.room.go, true, "止まった人が るす番になったら、かならず遊ぶ(CPU が止まったときと同じ)"); a = R.act(W[1 - by2], { code, a: "mini", m: "ready", seq: a.seq }); assert.equal(a.wait.phase, "run", "いる人の用意がそろえば、始まる"); assert.deepEqual(a.cpu, undefined);
    t = a.wait.t0 + 900; const b2 = R.act(W[by2], { code, a: "mini", m: "sell", seq: a.seq }); assert.equal(b2.stale, true, "るす番の人は、押せない"); }
  // 止まった人が「カードを引く」: ミニゲームをやめて、これまでどおりカード
  R = mkApi(); ({ code, v } = await toMini(R)); by2 = v.wait.by;
  if (by2 < 2) { const n1 = v.room.n; a = R.act(W[by2], { code, a: "mini", m: "card", seq: v.seq, since: n1 }); assert.ok(!(a.wait && a.wait.type === "mini")); assert.deepEqual(a.events.slice(0, 2).map((e) => [e.t, e.ph || e.card != null]), [["mini", "skip"], ["card", true]]); }
  // 止めるスイッチ(ROOM_MINI=off): 通信対戦では、ミニゲームなし
  roomMini = false; R = mkApi(); const c2 = R.create(A, { mode: 30 }).room.code; assert.equal((await R.start(A, { code: c2, since: 0 })).miniCfg, null); roomMini = true;
});
