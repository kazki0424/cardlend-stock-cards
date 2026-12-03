// お試しページ(screen119)のサーバー側。ログインなしで、株カードを1パック(5枚)引ける。ごほうびは、つかない。記録も、書かない。
// English: server-side logic of the free trial page ("/try"). No login, no rewards, nothing is stored on the server.
//          The color of each card is its rank by 24-hour price move (absolute value) among today's lineup — all from CoinGecko API data.
//
// ここは、決まりをつなぐだけ(データは src から受け取る)。本体のサーバー(scripts/web.mjs)と、単体で動くサーバー(scripts/try-server.mjs)が、同じものを使う。
//   list()            一覧: いまの中身(24時間で動いた順・色の段つき)
//   pull()            1パック引く(同じ銘柄は1枚まで。どの銘柄が出るかは、同じ割合)
//   detail(id, days)  銘柄のページ(線・売買されている場所・さいきんの売買)。見られるのは、いまの中身の銘柄だけ
import { randomInt } from "node:crypto";
import * as S from "../sdk/stockdata.mjs";
import { stockPage } from "./coingecko.mjs";

/** 利用者に、そのまま見せてよいまちがい(status は、HTTP の番号) */
export class TryError extends Error { constructor(message, status = 400) { super(message); this.status = status; this.explained = true; } }

/**
 * src: {
 *   cg: CoinGecko の呼び出し口, lineup(): いまの中身の行, asOf(): 値段を読んだ時刻(ミリ秒), logos(): ロゴを出すか, on(): 開けているか,
 *   seen(): だれかが見た印(値段の読み直しを起こす), view: 銘柄のページの覚え書き(Map), rule(): 中身をえらぶ決まり(画面の説明用), app: 本体のゲームの場所
 * }
 * rand(n): 0 以上 n 未満の整数(暗号用の乱数)。テストでは、決まった数を返すものに差しかえる
 */
export function tryApi(src, { rand = (n) => randomInt(n), now = () => Date.now(), C = S.TRY, D = S.STOCK_DATA } = {}) {
  const ready = () => src.lineup().length > 0 && now() - src.asOf() <= D.staleMs;
  const rows = () => S.tryRows(src.lineup(), src.logos(), C);
  const gate = () => { if (!src.on()) throw new TryError("お試しページは、いま準備中です。", 404); };
  return {
    list() {
      if (!src.on()) return { off: true };
      src.seen(); const lineup = rows();
      return { ready: ready(), lineup, counts: S.rankCounts(new Map(lineup.map((r) => [r.id, r.k]))), pack: C.pack, perDay: C.perDay, logos: src.logos(), asOf: src.asOf(), now: now(), rule: src.rule(), app: src.app };
    },
    pull() {
      gate(); src.seen();
      if (!ready()) throw new TryError("株のデータを取れていないため、いまは引けません。少し待ってから、もう一度お試しください。", 503);
      const p = S.tryPack(rows(), rand, C);
      return { results: p.results, best: p.best, asOf: src.asOf(), now: now() };
    },
    async detail(idRaw, daysRaw) {
      gate(); const id = String(idRaw || "").slice(0, 80), row = src.lineup().find((r) => r.id === id);
      if (!row) throw new TryError("その銘柄は、見つかりません。", 404);
      src.seen(); const page = await stockPage(src.cg, row, daysRaw, src.view), logos = src.logos();
      return { id, symbol: row.symbol, name: row.name, type: row.type, k: S.moveRanks(src.lineup(), C).get(id) || 1, img: logos ? row.img || null : null, logos, live: true, price: row.price ?? null, ch24: row.ch24 ?? null, ch7: row.ch7 ?? null, liq: row.liq ?? null, vol: row.vol ?? null,
        ...page, mine: null, asOf: src.asOf(), now: now() };
    },
  };
}

/** 1つの接続元が、1分に何回まで、を数える(単体のサーバー用。本体のサーバーは、自分の数え方を使う) */
export function rateLimiter(windowMs = 60e3) {
  const hits = new Map();
  return (key, max) => {
    const t = Date.now(), list = (hits.get(key) || []).filter((x) => t - x < windowMs);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || t - v[v.length - 1] >= windowMs) hits.delete(k);
    if (list.length >= max) { hits.set(key, list); return true; }
    list.push(t); hits.set(key, list); return false;
  };
}
