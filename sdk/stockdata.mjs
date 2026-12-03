// 株カードのデータ(CoinGecko API の答えを、使う形にそろえる決まり)。通信はしない。サーバーと、テストと、画面で、同じものを使う。
// English: pure functions that turn CoinGecko API responses into the rows the stock cards use (no network calls here).
//
//  ・中身(どの銘柄をカードにするか)は、CoinGecko API のデータで、毎日えらび直す。
//    発行元が公表しているアドレスのトークンだけを数え、Solana の取引の厚み(流動性)と1日の売買が、決めた額に届いた銘柄だけを入れる。
//  ・カードの色(お試しページ)は、24時間の値動きの大きさの順で決まる(上がった・下がったは区別しない)。
//  ・カードは、ゲームの中のカード。カードそのものは、売り買いできない。

/** 中身をえらぶ決まり(額はドル)。issuers は CoinGecko の発行元の ID。上場前の会社のトークンを出す発行元は、入れない */
export const STOCK_DATA = {
  issuers: ["xstocks-ecosystem"], network: "solana", minLiq: 250_000, minVol: 100_000, max: 16, types: ["stock", "etf"],
  refreshHourJst: 9, // 毎日この時刻(日本時間)に、中身を見直す
  lightMs: 10 * 60e3, // 値段だけの読み直しの間隔(だれかが見ている間だけ)
  staleMs: 36 * 3600e3, // データがこれより古くなったら、引けなくする
  liqSteps: [250_000, 1_000_000, 3_000_000, 10_000_000], // 取引の厚みの目盛り(1〜5)
  spark: 24,
};

const num = (v) => { const n = typeof v === "string" ? Number(v) : v; return typeof n === "number" && Number.isFinite(n) ? n : null; };
const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/; // Solana のアドレスの形
export const stockAddrOk = (a) => typeof a === "string" && ADDR.test(a);
/** 画面に出す記号。CoinGecko は小文字で返すので、大文字にする。末尾の x(xStocks の印)は、小文字のまま(tslax → TSLAx) */
/**
 * ロゴ(トークンのアイコン)の場所。CoinGecko のデータに入っている絵だけを通す: https で、CoinGecko の置き場(coingecko.com・geckoterminal.com)のもの。
 * 絵が無い印(missing)や、形のおかしいものは、無し(null)にする。extra: 手元の確かめ用の見本サーバー(本番では渡さない)
 */
const IMG_HOSTS = /(^|\.)(coingecko\.com|geckoterminal\.com)$/;
export function stockImg(url, extra = []) {
  if (typeof url !== "string" || url.length < 12 || url.length > 300 || /[\s"'<>\\`]/.test(url)) return null;
  let u; try { u = new URL(url); } catch { return null; }
  const test = extra.includes(u.host);
  if (u.protocol !== "https:" && !(test && u.protocol === "http:")) return null;
  if ((!test && !IMG_HOSTS.test(u.hostname)) || u.username || u.password || /missing/i.test(u.pathname)) return null;
  return u.href;
}
export const stockSym = (v) => { const t = String(v || "").trim().slice(0, 16); return t.length > 1 && /x$/i.test(t) ? `${t.slice(0, -1).toUpperCase()}x` : t.toUpperCase(); };

// ---- CoinGecko API の答えを、使う形にそろえる(形が違うものは、だまって捨てる。にせのデータで落ちないようにする)
/** /rwas/issuers/{id}: 発行元のトークン。その網(Solana)のアドレスがあるものだけ */
export function cgIssuerTokens(json, issuer, network = STOCK_DATA.network) {
  const out = [], seen = new Set();
  for (const t of Array.isArray(json?.tokens) ? json.tokens : []) {
    const id = typeof t?.id === "string" ? t.id.slice(0, 80) : "", address = t?.platforms && typeof t.platforms === "object" ? t.platforms[network] : null;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || !stockAddrOk(address) || seen.has(id) || seen.has(address)) continue;
    seen.add(id); seen.add(address);
    out.push({ id, symbol: stockSym(t.symbol), name: String(t.name || "").slice(0, 60), address, issuer });
  }
  return out;
}
/** /rwas/markets: もとの資産(株・ETF)の一覧。記号(ティッカー)で引けるようにする */
export function cgRwaIndex(json) {
  const by = new Map();
  for (const r of Array.isArray(json) ? json : []) {
    const symbol = String(r?.symbol || "").toLowerCase(); if (!symbol || typeof r.id !== "string") continue;
    if (!by.has(symbol)) by.set(symbol, { id: r.id.slice(0, 80), symbol, name: String(r.name || "").slice(0, 60), type: String(r.asset_type || "").slice(0, 12) });
  }
  return by;
}
/** トークンに、もとの資産を当てる。記号が同じ → 末尾の x を取ると同じ(xStocks の付け方)→ 名前の頭が同じ、の順に探す */
export function rwaOf(token, index) {
  const s = String(token.symbol || "").toLowerCase(), name = String(token.name || "").toLowerCase();
  if (index.has(s)) return index.get(s);
  if (s.length > 1 && s.endsWith("x") && index.has(s.slice(0, -1))) return index.get(s.slice(0, -1));
  for (const r of index.values()) { const rn = r.name.toLowerCase(); if (rn.length >= 3 && (name === rn || name.startsWith(`${rn} `))) return r; }
  return null;
}
/** /onchain/networks/{network}/tokens/multi/{addresses}: アドレスごとの、値段・取引の厚み・1日の売買(その網の DEX の数字) */
export function cgOnchain(json) {
  const by = new Map();
  for (const d of Array.isArray(json?.data) ? json.data : []) {
    const a = d?.attributes; if (!a || !stockAddrOk(a.address)) continue;
    by.set(a.address, { price: num(a.price_usd), liq: num(a.total_reserve_in_usd), vol: num(a.volume_usd?.h24), cgId: typeof a.coingecko_coin_id === "string" ? a.coingecko_coin_id : null, decimals: Number.isInteger(a.decimals) ? a.decimals : null, img: typeof a.image_url === "string" ? a.image_url : null });
  }
  return by;
}
/** 線の点を、決めた数まで間引く(はじめと終わりは残す) */
export function sparkThin(list, n = STOCK_DATA.spark) {
  const xs = (Array.isArray(list) ? list : []).map(num).filter((v) => v !== null && v > 0);
  if (xs.length <= n) return xs;
  return Array.from({ length: n }, (_, i) => xs[Math.round((i * (xs.length - 1)) / (n - 1))]);
}
/** /coins/markets: コインの ID ごとの、値段・7日の動き・7日の線 */
export function cgMarkets(json) {
  const by = new Map();
  for (const c of Array.isArray(json) ? json : []) {
    if (typeof c?.id !== "string") continue;
    by.set(c.id, { price: num(c.current_price), ch7: num(c.price_change_percentage_7d_in_currency), ch24: num(c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h), spark: sparkThin(c.sparkline_in_7d?.price), updated: typeof c.last_updated === "string" ? Date.parse(c.last_updated) || null : null, img: typeof c.image === "string" ? c.image : null });
  }
  return by;
}

// ---- 中身をえらぶ
/** 取引の厚みの目盛り(1〜5) */
export const liqLevel = (liq, steps = STOCK_DATA.liqSteps) => 1 + steps.filter((s) => (liq || 0) >= s).length;
/**
 * 発行元のトークンに、もとの資産・Solana の数字・値段を合わせて、1行ずつにする。
 * tokens: cgIssuerTokens の結果、rwa: cgRwaIndex、chain: cgOnchain、markets: cgMarkets(まだ無ければ空の Map)。
 * img: ロゴの場所(CoinGecko のデータの絵。/coins/markets のものを先に、無ければ Solana の数字に付いているもの)。imgHosts は、手元の確かめ用
 */
export function stockRows(tokens, rwa, chain, markets = new Map(), imgHosts = []) {
  return tokens.map((t) => {
    const r = rwaOf(t, rwa), c = chain.get(t.address) || {}, m = markets.get(t.id) || {};
    return { id: t.id, symbol: t.symbol, name: r ? r.name : t.name, token: t.name, address: t.address, issuer: t.issuer, type: r ? r.type : "", rwa: r ? r.id : null,
      price: m.price ?? c.price ?? null, chain: c.price ?? null, liq: c.liq ?? null, vol: c.vol ?? null, ch7: m.ch7 ?? null, ch24: m.ch24 ?? null, spark: m.spark || [], img: stockImg(m.img, imgHosts) || stockImg(c.img, imgHosts) };
  });
}
/**
 * 決まりに当てて、入る・外れるを決める。why: 外れた理由(type: 株でも ETF でもない(金など。種類が分からないものは、発行元で絞ってあるので通す)、price: 値段が取れない、liq: 厚みが足りない、vol: 売買が足りない、max: 上限の数からもれた)。
 * 入るものは、厚みの大きい順に max 個まで。
 */
export function stockSelect(rows, C = STOCK_DATA) {
  const out = rows.map((r) => ({ ...r, ok: false, why: r.type && !C.types.includes(r.type) ? "type" : !(r.price > 0) ? "price" : !(r.liq >= C.minLiq) ? "liq" : !(r.vol >= C.minVol) ? "vol" : null }));
  const pass = out.filter((r) => !r.why).sort((a, b) => b.liq - a.liq || (a.id < b.id ? -1 : 1));
  pass.forEach((r, i) => { if (i < C.max) r.ok = true; else r.why = "max"; });
  return { rows: out.sort((a, b) => Number(b.ok) - Number(a.ok) || (b.liq || 0) - (a.liq || 0) || (a.id < b.id ? -1 : 1)), lineup: pass.filter((r) => r.ok).map((r) => r.id) };
}
/** 中身を見直す時刻(毎日 refreshHourJst 時)を、最後に見直してからまたいだか */
export function stockRefreshDue(now, lastAt, C = STOCK_DATA) {
  if (!lastAt) return true;
  const JST = 9 * 3600e3, key = (t) => Math.floor((t + JST - C.refreshHourJst * 3600e3) / 86400e3);
  return key(now) > key(lastAt);
}

// ---- 銘柄のページと、もっているカードの値動き(screen118)
/** 銘柄のページの決まり。days: 線の長さ。points: 線の点の数。ttl: CoinGecko から取った答えを覚えておく時間(ミリ秒)。perMin: 1人が1分に開ける回数 */
export const STOCK_VIEW = { days: [1, 7, 30], points: 72, pools: 3, trades: 5, ttl: { 1: 5 * 60e3, 7: 30 * 60e3, 30: 2 * 3600e3, pools: 10 * 60e3, trades: 60e3 }, perMin: 40 };
/** /coins/{id}/market_chart: 値段の線。[時刻(ミリ秒), 値段] を、n 個まで間引く(はじめと終わりは残す) */
export function cgChart(json, n = STOCK_VIEW.points) {
  const xs = (Array.isArray(json?.prices) ? json.prices : []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[1] > 0).map((p) => [Math.round(p[0]), p[1]]);
  if (xs.length <= n) return xs;
  return Array.from({ length: n }, (_, i) => xs[Math.round((i * (xs.length - 1)) / (n - 1))]);
}
/** /onchain/networks/{network}/tokens/{address}/pools?include=dex: 売買されている場所(プール)。厚みの大きい順に n 個。dex は、交換所の名前 */
export function cgPools(json, n = STOCK_VIEW.pools) {
  const dex = new Map((Array.isArray(json?.included) ? json.included : []).filter((x) => x?.type === "dex" && typeof x.id === "string").map((x) => [x.id, String(x.attributes?.name || x.id).slice(0, 30)])), out = [];
  for (const d of Array.isArray(json?.data) ? json.data : []) {
    const a = d?.attributes; if (!a || !stockAddrOk(a.address)) continue; const id = d.relationships?.dex?.data?.id, liq = num(a.reserve_in_usd);
    if (!(liq > 0)) continue;
    out.push({ address: a.address, name: String(a.name || "").slice(0, 40), dex: dex.get(id) || (typeof id === "string" ? id.slice(0, 30).replace(/[-_]+/g, " ").replace(/^./, (ch) => ch.toUpperCase()) : ""), liq, vol: num(a.volume_usd?.h24) ?? 0 }); // 交換所の名前が付いて来ないときは、ID を読みやすくして出す
  }
  return out.sort((x, y) => y.liq - x.liq).slice(0, n);
}
/** /onchain/networks/{network}/pools/{pool}/trades: さいきんの売買。新しい順に n 件(時刻・買いか売りか・ドル) */
export function cgTrades(json, n = STOCK_VIEW.trades) {
  const out = [];
  for (const d of Array.isArray(json?.data) ? json.data : []) {
    const a = d?.attributes; if (!a) continue; const t = Date.parse(a.block_timestamp), usd = num(a.volume_in_usd);
    if (!Number.isFinite(t) || !(usd > 0) || (a.kind !== "buy" && a.kind !== "sell")) continue;
    out.push({ t, kind: a.kind, usd: Math.round(usd * 100) / 100 });
  }
  return out.sort((x, y) => y.t - x.t).slice(0, n);
}
/** 引いてからの値動き(%。小数1けた)。引いた時の値段か、いまの値段が分からないときは null */
export const stockMove = (p0, price) => (p0 > 0 && price > 0 ? Math.round((price / p0 - 1) * 1000) / 10 : null);
/** もっているカード全体: 値動きの平均(カード1種類を1つと数える。枚数では重みを付けない)と、いちばん動いた1枚(上でも下でも、動きの大きいもの) */
export function stockMoves(cards) {
  const xs = (cards || []).map((c) => ({ id: c.id, symbol: c.symbol, move: stockMove(c.p0, c.price) })).filter((c) => c.move !== null);
  if (!xs.length) return { avg: null, top: null, n: 0 };
  const top = xs.reduce((m, c) => (Math.abs(c.move) > Math.abs(m.move) ? c : m), xs[0]);
  return { avg: Math.round((xs.reduce((a, c) => a + c.move, 0) / xs.length) * 10) / 10, top, n: xs.length };
}

// ---- お試しページ(screen119): ログインなしで、1パック(5枚)を引ける。ごほうびは、つかない
/**
 * お試しページの決まり。pack: 1パックの枚数。perDay: 1日に引けるパックの数(ブラウザごと)。
 * share: 色の段ごとの銘柄の数。レインボー(5)は、いちばん動いた1銘柄。赤(4)・緑(3)・青(2)は、中身の数に掛ける割合(少なくとも1銘柄)。のこりは白(1)。
 * minMove: 24時間の値動きがこれより小さい銘柄(%)は、いつも白。perMin・viewPerMin: 1つの接続元が、1分に引ける回数・銘柄のページを開ける回数
 */
export const TRY = { pack: 5, perDay: 3, share: { 4: 0.08, 3: 0.17, 2: 0.25 }, minMove: 0.05, perMin: 12, viewPerMin: 30 };
/**
 * 色の段(1 白・2 青・3 緑・4 赤・5 レインボー)を、24時間の値動きの大きさの順に付ける。上がった・下がったは区別しない(大きさだけ)。
 * 返すのは Map(銘柄の ID → 段)。値動きが分からない銘柄・ほとんど動いていない銘柄は、白
 */
export function moveRanks(rows, C = TRY) {
  const out = new Map(), mag = (r) => (Number.isFinite(r.ch24) ? Math.abs(r.ch24) : -1);
  for (const r of rows || []) out.set(r.id, 1);
  const moved = (rows || []).filter((r) => mag(r) >= C.minMove).sort((a, b) => mag(b) - mag(a) || (a.id < b.id ? -1 : 1)), n = (rows || []).length;
  let i = 0; const take = (k, count) => { for (let j = 0; j < count && i < moved.length; j++, i++) out.set(moved[i].id, k); };
  take(5, 1); for (const k of [4, 3, 2]) take(k, Math.max(1, Math.round(n * C.share[k])));
  return out;
}
/** 段ごとの銘柄の数(色の決まりの説明に出す)。[白, 青, 緑, 赤, レインボー] の順ではなく、{ 1: 数, …, 5: 数 } */
export function rankCounts(ranks) { const c = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }; for (const k of ranks.values()) c[k]++; return c; }
/** お試しの一覧に出す形(動いた順)。logos: ロゴを出すか */
export function tryRows(rows, logos = true, C = TRY) {
  const ranks = moveRanks(rows, C), mag = (r) => (Number.isFinite(r.ch24) ? Math.abs(r.ch24) : -1);
  return [...(rows || [])].sort((a, b) => ranks.get(b.id) - ranks.get(a.id) || mag(b) - mag(a) || (a.id < b.id ? -1 : 1))
    .map((r) => ({ id: r.id, symbol: r.symbol, name: r.name, type: r.type, k: ranks.get(r.id), price: r.price ?? null, ch24: r.ch24 ?? null, ch7: r.ch7 ?? null, img: logos ? r.img || null : null }));
}
/**
 * 1パックを引く。list: tryRows の結果。rand(n): 0 以上 n 未満の整数を返す(サーバーが、暗号用の乱数で作る)。
 * 同じ銘柄は、1パックに1枚まで。どの銘柄が出るかは、同じ割合。中身が pack より少ないときは、ある分だけ。best: いちばん上の段
 */
export function tryPack(list, rand, C = TRY) {
  const pool = [...(list || [])], results = [];
  while (results.length < C.pack && pool.length) results.push(pool.splice(Math.min(pool.length - 1, Math.max(0, Math.floor(rand(pool.length)))), 1)[0]);
  results.sort((a, b) => b.k - a.k || Math.abs(b.ch24 || 0) - Math.abs(a.ch24 || 0));
  return { results, best: results.reduce((m, r) => Math.max(m, r.k), 1) };
}

// ---- 週のリーグ(screen120): 引いたカードから5枚えらんで出る。出た時の値段からの値動き(%)を、5枚ぶん足したものがスコア(上がればプラス、下がればマイナス)。ごほうびは、バッジだけ
/**
 * 週のリーグの決まり。size: デッキの枚数。maxEntries: 1週間に出られる人数。top: ランキングに出す人数。medals: バッジが付く順位。
 * receiptDays: 引いたカードの印(サーバーが付ける)が使える日数。keepWeeks: 終わった週の結果を残す数。perMin: 1人が1分に「出る」を押せる回数。tzHours: 週の区切りの時刻帯(日本時間)
 */
export const LEAGUE = { size: 5, maxEntries: 2000, top: 50, medals: 3, receiptDays: 60, keepWeeks: 4, perMin: 10, tzHours: 9 };
/** その時刻が入る週。月曜 0:00(日本時間)から、つぎの月曜 0:00 の手前まで。id は、月曜の日付(YYYY-MM-DD) */
export function leagueWeek(now = Date.now(), C = LEAGUE) {
  const tz = C.tzHours * 3600e3, d = new Date(Number(now) + tz), dow = (d.getUTCDay() + 6) % 7; // 月曜を 0 にする
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow) - tz;
  return { id: new Date(start + tz).toISOString().slice(0, 10), start, end: start + 7 * 86400e3 };
}
/** 1枚の値動き(%)。出た時の値段(p0)から、いまの値段まで。上がればプラス、下がればマイナス。分からないときは 0 */
export const leagueMove = (p0, price) => (p0 > 0 && price > 0 ? (price / p0 - 1) * 100 : 0);
const r1 = (v) => Math.round(v * 10) / 10 || 0; // 小数1けた(-0 は 0 にする)
/** デッキのスコア: 5枚の値動き(%)の合計(小数1けた)。cards: [{ id, p0 }]。priceOf(id): いまの値段 */
export function leagueScore(cards, priceOf) { return r1((cards || []).reduce((a, c) => a + leagueMove(c.p0, priceOf(c.id)), 0)); }
/**
 * ランキング。entries: { だれ(ウォレット): { name, t: 出た時刻, cards: [{ id, symbol, k, p0 }] } }。スコアの大きい順。同じなら、先に出た人が上。
 * 返すのは [{ rank, who, name, t, score, cards: [{ id, symbol, k, move }] }]
 */
export function leagueBoard(entries, priceOf) {
  return Object.entries(entries || {}).map(([who, e]) => ({ who, name: e.name, t: e.t, score: leagueScore(e.cards, priceOf), cards: e.cards.map((c) => ({ id: c.id, symbol: c.symbol, k: c.k, move: r1(leagueMove(c.p0, priceOf(c.id))) })) }))
    .sort((a, b) => b.score - a.score || a.t - b.t || (a.who < b.who ? -1 : 1)).map((e, i) => ({ rank: i + 1, ...e }));
}
