// CoinGecko API の呼び出し(サーバーだけで使う)。
// English: the only place that talks to the CoinGecko API. Server-side only; the key never reaches the browser, the repository or the logs.
//
// 鍵(COINGECKO_API_KEY)は、サーバーの設定(Render の Environment)にだけ置く。画面のコード・リポジトリ・記録(ログ)には、出さない。
// 使う窓口(7つ):
//   /rwas/issuers/{id}                                 発行元が出しているトークンと、網ごとの公式のアドレス
//   /rwas/markets?issuer=…                             もとの資産(株か ETF か、名前)
//   /onchain/networks/solana/tokens/multi/{addresses}  Solana の DEX での、値段・取引の厚み・1日の売買・ロゴ
//   /coins/markets?ids=…&sparkline=true                値段・24時間と7日の動き・7日の線・ロゴ
//   /coins/{id}/market_chart?days=…                    値段の線(1日・7日・30日)。夜の値動きの起点(市場が閉まった時の値段)も、ここから取る。ボードの「値動きの早送り」に使う、日ごとの値段(365日ぶん。screen126)も、ここから
//   /onchain/networks/solana/tokens/{address}/pools    売買されている場所(プール)と、交換所の名前
//   /onchain/networks/solana/pools/{pool}/trades       さいきんの売買
// 画面でこのデータを出すところには「Data by CoinGecko API」と入れる。
import * as S from "../sdk/stockdata.mjs";

export const CG_HOSTS = { pro: "https://pro-api.coingecko.com/api/v3", demo: "https://api.coingecko.com/api/v3" };
const HEADER = { pro: "x-cg-pro-api-key", demo: "x-cg-demo-api-key" };
export class CgError extends Error { constructor(message, { status = 0, code = 0, retry = false } = {}) { super(message); this.status = status; this.code = code; this.retry = retry; } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** まちがいの答えから、CoinGecko のまちがいの番号を探す(形がいくつかある) */
function errCode(body) { try { const m = /"error_code"\s*:\s*(\d+)/.exec(JSON.stringify(body)); return m ? Number(m[1]) : 0; } catch { return 0; } }
const WHY = { 400: "頼み方が正しくありません", 401: "鍵が正しくありません", 403: "この窓口は、いまのプランでは使えません", 404: "見つかりません", 408: "時間切れ", 429: "呼び出しが多すぎます", 500: "CoinGecko の側のまちがい", 503: "CoinGecko が止まっています" };

/**
 * 呼び出し口を作る。key: API の鍵、plan: "pro"(有料のプラン。Analyst など)か "demo"、base: 接続先を変えるとき(手元の確かめ用)。
 * 鍵の種類と接続先が合わないと言われたら(10010・10011)、接続先を1度だけ切り替えて、やり直す。
 */
export function cgClient({ key, plan = "pro", base = null, fetchFn = globalThis.fetch, gapMs = 350, timeoutMs = 15000 } = {}) {
  const st = { plan: plan === "demo" ? "demo" : "pro", calls: 0, okAt: 0, err: null, switched: false };
  let last = 0;
  async function once(path, params) {
    const wait = last + gapMs - Date.now(); if (wait > 0) await sleep(wait); last = Date.now();
    const qs = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)])).toString();
    st.calls++;
    let res, body = null;
    try { res = await fetchFn(`${base || CG_HOSTS[st.plan]}${path}${qs ? `?${qs}` : ""}`, { headers: { accept: "application/json", [HEADER[st.plan]]: key }, signal: AbortSignal.timeout(timeoutMs) }); }
    catch (e) { throw new CgError(e?.name === "TimeoutError" ? "CoinGecko: 時間切れ" : "CoinGecko: つながりませんでした", { retry: true }); }
    try { body = await res.json(); } catch { body = null; }
    if (!res.ok) { const code = errCode(body); throw new CgError(`CoinGecko: ${WHY[res.status] || "失敗"}(${res.status}${code ? `・${code}` : ""})`, { status: res.status, code, retry: res.status === 429 || res.status >= 500 }); }
    if (body === null) throw new CgError("CoinGecko: 答えを読めませんでした", { status: res.status, retry: true });
    return body;
  }
  async function get(path, params) {
    try { const out = await once(path, params); st.okAt = Date.now(); return out; }
    catch (e) {
      // 10010: 有料の鍵なのに、無料用の接続先。10011: 無料の鍵なのに、有料用の接続先
      if (!base && !st.switched && e instanceof CgError && (e.code === 10010 || e.code === 10011)) { st.switched = true; st.plan = e.code === 10010 ? "pro" : "demo"; const out = await once(path, params); st.okAt = Date.now(); return out; }
      st.err = { at: Date.now(), text: e.message, path: path.replace(/\/multi\/.*/, "/multi/…") }; throw e;
    }
  }
  return { get, state: st, imgHosts: base ? [new URL(base).host] : [] }; // imgHosts: 接続先を変えたとき(手元の確かめ)だけ、その見本サーバーの絵も通す
}

const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
/** Solana の DEX の数字を、アドレスをまとめて取る(1回に per 個まで) */
async function onchain(cg, addresses, C, per = 30) {
  const by = new Map();
  for (const part of chunks(addresses, per)) for (const [k, v] of S.cgOnchain(await cg.get(`/onchain/networks/${C.network}/tokens/multi/${part.join(",")}`))) by.set(k, v);
  return by;
}
const markets = async (cg, ids) => (ids.length ? S.cgMarkets(await cg.get("/coins/markets", { vs_currency: "usd", ids: ids.join(","), per_page: 250, sparkline: true, price_change_percentage: "24h,7d" })) : new Map());

/**
 * ぜんぶ取り直す(1日1回): 発行元のトークン → もとの資産 → Solana の数字 → 決まりに当てる → 入った銘柄の値段と線。
 * cfg: { minLiq, minVol }(運営が決めた下限)。返すのは { rows, lineup, tokens }(rows は、外れた銘柄と、その理由も入る)
 */
export async function stockFetchFull(cg, cfg = {}, C = S.STOCK_DATA) {
  const tokens = [], rwa = new Map(), rule = { ...C, minLiq: cfg.minLiq ?? C.minLiq, minVol: cfg.minVol ?? C.minVol };
  for (const issuer of C.issuers) {
    tokens.push(...S.cgIssuerTokens(await cg.get(`/rwas/issuers/${issuer}`), issuer, C.network));
    // もとの資産の一覧は、無くても進める(株か ETF かの印と、名前が出ないだけ)
    try { for (const [k, v] of S.cgRwaIndex(await cg.get("/rwas/markets", { issuer, per_page: 250 }))) if (!rwa.has(k)) rwa.set(k, v); } catch (e) { if (!(e instanceof CgError) || e.retry) throw e; }
  }
  if (!tokens.length) throw new CgError("CoinGecko: 発行元のトークンが、1つも取れませんでした");
  const chain = await onchain(cg, tokens.map((t) => t.address), C);
  // 値段と線は、決まりを通りそうな銘柄の分だけ取る(呼び出しを減らす)
  const hosts = cg.imgHosts || [], first = S.stockSelect(S.stockRows(tokens, rwa, chain), rule), want = first.rows.filter((r) => r.ok || r.why === "max").map((r) => r.id);
  const sel = S.stockSelect(S.stockRows(tokens, rwa, chain, await markets(cg, want), hosts), rule);
  return { ...sel, tokens: tokens.length };
}
/** 値段だけ読み直す(中身に入っている銘柄の分)。rows を書きかえて返す。入る・外れるは、次の見直しまで変えない */
export async function stockFetchLight(cg, rows, C = S.STOCK_DATA) {
  const live = rows.filter((r) => r.ok); if (!live.length) return rows;
  const m = await markets(cg, live.map((r) => r.id)), chain = await onchain(cg, live.map((r) => r.address), C);
  for (const r of live) {
    const a = m.get(r.id) || {}, c = chain.get(r.address) || {};
    if (c.price > 0) r.chain = c.price; if (c.liq !== null && c.liq !== undefined) r.liq = c.liq; if (c.vol !== null && c.vol !== undefined) r.vol = c.vol;
    if (a.price > 0) r.price = a.price; else if (c.price > 0) r.price = c.price;
    if (a.ch7 !== null && a.ch7 !== undefined) r.ch7 = a.ch7; if (a.ch24 !== null && a.ch24 !== undefined) r.ch24 = a.ch24; if (a.spark && a.spark.length) r.spark = a.spark;
    const img = S.stockImg(a.img, cg.imgHosts || []) || S.stockImg(c.img, cg.imgHosts || []); if (img) r.img = img; // ロゴの場所(前から入っている銘柄にも、次の読み直しで付く)
  }
  return rows;
}

// ---- 銘柄のページ(screen118): 開いたときにだけ取る(サーバーが、少しのあいだ覚えておく)
/** 値段の線(days 日ぶん。1日は5分ごと、2〜90日は1時間ごとの数字が返る。それを間引く) */
export const stockChart = async (cg, id, days) => S.cgChart(await cg.get(`/coins/${encodeURIComponent(id)}/market_chart`, { vs_currency: "usd", days }));
/** その銘柄が売買されている場所(Solana のプール)。交換所の名前つき */
export const stockPools = async (cg, address, C = S.STOCK_DATA) => S.cgPools(await cg.get(`/onchain/networks/${C.network}/tokens/${address}/pools`, { include: "dex" }));
/** そのプールの、さいきんの売買 */
export const stockTrades = async (cg, pool, C = S.STOCK_DATA) => S.cgTrades(await cg.get(`/onchain/networks/${C.network}/pools/${pool}/trades`));
/**
 * 銘柄のページのデータ(線・売買されている場所・さいきんの売買)を、まとめて取る。row: 中身の1行(id と address を使う)。daysRaw: 線の長さ(1・7・30。ほかは 7)。
 * 取った答えは cache(Map: 銘柄の ID → 覚え書き)に、決めた時間だけ覚えておく(同じ銘柄を何人が開いても、CoinGecko を呼ぶのは決まった間隔に1回)。
 * 取れなかった部分は、空で返す(miss に、その名前)。外へのリンクは、データのページ(GeckoTerminal)だけ。買う画面へは、つながない
 */
export async function stockPage(cg, row, daysRaw, cache, V = S.STOCK_VIEW, C = S.STOCK_DATA) {
  const id = row.id, days = V.days.includes(Number(daysRaw)) ? Number(daysRaw) : 7;
  const v = cache.get(id) || cache.set(id, { chart: {}, pools: null, trades: null, jobs: {} }).get(id), miss = [];
  const fresh = (e, ttl) => !!e && Date.now() - e.at < ttl, once = (key, fn) => (v.jobs[key] ||= fn().finally(() => { delete v.jobs[key]; }));
  const [chart, pools] = await Promise.all([
    fresh(v.chart[days], V.ttl[days]) ? v.chart[days] : once(`c${days}`, async () => (v.chart[days] = { at: Date.now(), pts: await stockChart(cg, id, days) })).catch(() => { miss.push("chart"); return v.chart[days] || null; }),
    fresh(v.pools, V.ttl.pools) ? v.pools : once("p", async () => (v.pools = { at: Date.now(), list: await stockPools(cg, row.address, C) })).catch(() => { miss.push("pools"); return v.pools || null; }),
  ]);
  const top = pools && pools.list[0] ? pools.list[0] : null;
  const trades = !top ? null : fresh(v.trades, V.ttl.trades) && v.trades.pool === top.address ? v.trades : await once("t", async () => (v.trades = { at: Date.now(), pool: top.address, list: await stockTrades(cg, top.address, C) })).catch(() => { miss.push("trades"); return v.trades && v.trades.pool === top.address ? v.trades : null; });
  return { days, chart: chart ? chart.pts : [], pools: pools ? pools.list.map((p) => ({ dex: p.dex, name: p.name, liq: p.liq, vol: p.vol })) : [], trades: trades ? trades.list : [],
    link: top ? `https://www.geckoterminal.com/${C.network}/pools/${top.address}` : null, miss };
}

// ---- 値動きの早送り(screen124): ボードで使う、日ごとの値段。銘柄ごとに、半日に1回だけ取る
/**
 * 日ごとの値段の、覚え書きと取り方。
 *   ensure(rows)         まだ持っていない(か、古くなった)銘柄の分を、CoinGecko から取る。同時に動くのは、1つだけ。呼び出しが多すぎると言われたら、そこでやめる
 *   have(rows)           持っている銘柄の数
 *   window(ids, n, rand) 早送りに使う期間を、えらぶ(sdk/stockdata.mjs の marketWindow)。まだ足りなければ null
 * 取り方: /coins/{id}/market_chart を、日ごと(interval=daily)で。その指定を断られたら、指定なしで取り直す(90日より長い線は、もともと日ごとの数字が返る)
 */
export function histKeeper(cg, { now = () => Date.now(), H = S.HISTORY } = {}) {
  const data = new Map(), tried = new Map(); let job = null;
  const fresh = (id) => { const e = data.get(id); return !!e && now() - e.at < H.ttlMs; };
  async function daily(id) {
    const path = `/coins/${encodeURIComponent(id)}/market_chart`, q = { vs_currency: "usd", days: H.days };
    try { return S.cgDaily(await cg.get(path, { ...q, interval: "daily" })); }
    catch (e) { if (![400, 401, 403, 422].includes(e?.status) || e?.code === 10002) throw e; return S.cgDaily(await cg.get(path, q)); }
  }
  function ensure(rows) {
    if (job) return job;
    const t = now(), want = (rows || []).filter((r) => r && r.id && !fresh(r.id) && t - (tried.get(r.id) || 0) >= H.retryMs);
    if (!want.length) return Promise.resolve(false);
    job = (async () => {
      let got = 0;
      for (const r of want) { tried.set(r.id, now()); try { const days = await daily(r.id); if (days.length) { data.set(r.id, { at: now(), days }); got++; } } catch (e) { if (e?.status === 429) break; } }
      return got > 0;
    })().finally(() => { job = null; });
    return job;
  }
  return { ensure, have: (rows) => (rows || []).filter((r) => r && data.has(r.id)).length, size: () => data.size,
    window: (ids, n, rand) => S.marketWindow(new Map([...data].map(([id, e]) => [id, e.days])), ids, n, rand, H) };
}

// ---- 夜の値動き(screen121): 米国の株式市場が閉まっている間の、トークンの値動き。起点は、市場が閉まった時刻の値段(値段の線から、いちばん近い点を取る)
/**
 * 夜の値動きの、覚え書きと取り方。state: { close: いま数えている「閉まった時刻」, base: { 銘柄の ID: { p: その時の値段, t: 点の時刻 } } }(保存は、呼ぶ側がする。変わったら save() を呼ぶ)。
 *   view(rows, asOf)  いまの様子: market(開いているか・いつから・いつまで)と、moves(銘柄ごとの値動きと月の印)。出すのは、閉まっている間で、値段を閉まったあとに読んでいるときだけ
 *   ensure(rows)      起点が足りない銘柄の分を、CoinGecko から取る(閉まっている間だけ。1銘柄に1回。閉まって1日までは5分ごとの線、それより前は1時間ごとの線)
 * 新しく閉まるたびに、起点は取り直す。呼ぶ回数は、1回閉まるごとに、銘柄の数だけ
 */
export function nightKeeper(cg, { state = {}, save = () => {}, now = () => Date.now(), M = S.US_MARKET } = {}) {
  const st = state; st.close = Number(st.close) || 0; if (!st.base || typeof st.base !== "object") st.base = {};
  const tried = new Map(); let job = null;
  function view(rows, asOf) {
    const t = now(), market = { ...S.marketNow(t, M), now: t }, ok = !market.open && !!market.since && st.close === market.since && asOf >= market.since; // now: サーバーの時計(画面の「あと◯時間」は、これに合わせる)
    return { market, moves: ok ? S.nightMoves(rows, st.base, M) : new Map(), base: ok ? st.base : {} };
  }
  function ensure(rows) {
    if (job) return job;
    const t = now(), market = S.marketNow(t, M); if (market.open || !market.since) return Promise.resolve(false);
    if (st.close !== market.since) { st.close = market.since; st.base = {}; tried.clear(); save(); }
    const age = t - market.since, days = age < 23 * 3600e3 ? 1 : 7, close = market.since;
    if (age < 3 * 60e3) return Promise.resolve(false); // 閉まってすぐは、その時刻の数字が、まだ線に入っていない
    const want = (rows || []).filter((r) => !st.base[r.id] && t - (tried.get(r.id) || 0) >= M.retryMs).slice(0, M.perTick);
    if (!want.length) return Promise.resolve(false);
    job = (async () => {
      let got = 0;
      for (const r of want) {
        tried.set(r.id, now());
        try {
          const pts = S.cgChart(await cg.get(`/coins/${encodeURIComponent(r.id)}/market_chart`, { vs_currency: "usd", days }), Infinity), b = S.nightBase(pts, close, M.tol[days]);
          if (b && st.close === close) { st.base[r.id] = b; got++; }
        } catch (e) { if (e?.status === 429) break; } // 呼び出しが多すぎると言われたら、ここでやめる(次の機会に、のこりを取る)
      }
      if (got) save(); return got > 0;
    })().finally(() => { job = null; });
    return job;
  }
  return { view, ensure, state: st };
}
/** 銘柄のページに足す分。market: 市場の様子。sessions: 線に重なる取引時間(1日と7日の線だけ。夜の帯を描く)。night: 夜の値動き(閉まった時の値段 p・その時刻 t・動き move) */
export function nightPage(nv, id, page, M = S.US_MARKET) {
  if (!nv) return {};
  const pts = page.chart || [], x = nv.moves.get(id), b = nv.base[id];
  return { market: nv.market, sessions: page.days <= 7 && pts.length > 1 ? S.marketSessions(pts[0][0], pts[pts.length - 1][0], M) : [], night: x && b ? { p: b.p, t: nv.market.since, move: x.move, moon: x.moon } : null };
}
