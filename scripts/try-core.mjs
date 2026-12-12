// お試しページ(screen119)のサーバー側。ログインなしで、株カードを1パック(5枚)引ける。ごほうびは、つかない。記録も、書かない。
// English: server-side logic of the free trial page ("/try"). No login, no rewards, nothing is stored on the server.
//          The color of each card is its rank by 24-hour price move (absolute value) among today's lineup — all from CoinGecko API data.
//
// ここは、決まりをつなぐだけ(データは src から受け取る)。本体のサーバー(scripts/web.mjs)と、単体で動くサーバー(scripts/try-server.mjs)が、同じものを使う。
//   list()            一覧: いまの中身(24時間で動いた順・色の段つき)
//   pull()            1パック引く(同じ銘柄は1枚まで。どの銘柄が出るかは、同じ割合)
//   detail(id, days)  銘柄のページ(線・売買されている場所・さいきんの売買)。見られるのは、いまの中身の銘柄だけ
//   夜の値動き(screen121): 一覧と銘柄のページに、市場の様子(開いているか)と、閉まっている間の値動き・月の印を足す。月の印の銘柄を引くと、カードにも印が付く
//   board.start(cards)・board.act(id, action)・board.view(id)  株カード ボード(screen122): 1人 対 CPU 3人の盤のゲーム。遊びかけは、動いている間だけ覚える(記録は、書かない)
//   値動きの早送り(screen124): ボードの1ターンを、本物の1日にする。使う期間(過去の、つづいた取引日)は、始めるときにサーバーがえらぶ。先の日の値動きは、画面に渡さない
//   league.view(me)   週のリーグ(screen120): 今週のランキングと、自分のデッキ・順位。先週の結果
//   league.enter(me, cards)  引いたカードから5枚で出る(週に1回。あとから変えられない)。出られるのは、名前の分かる人(本体では、ウォレットでログインした人)だけ
import { randomInt, randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import * as S from "../sdk/stockdata.mjs";
import * as B from "../sdk/boardgame.mjs";
import { stockPage, nightPage } from "./coingecko.mjs";

/** 利用者に、そのまま見せてよいまちがい(status は、HTTP の番号) */
export class TryError extends Error { constructor(message, status = 400) { super(message); this.status = status; this.explained = true; } }

/**
 * src: {
 *   cg: CoinGecko の呼び出し口, lineup(): いまの中身の行, asOf(): 値段を読んだ時刻(ミリ秒), logos(): ロゴを出すか, on(): 開けているか,
 *   seen(): だれかが見た印(値段の読み直しを起こす), view: 銘柄のページの覚え書き(Map), rule(): 中身をえらぶ決まり(画面の説明用), app: 本体のゲームの場所,
 *   board: { on(): ボードを開けているか }(無ければ、ボードは出さない),
 *   hist: 日ごとの値段の覚え書き(scripts/coingecko.mjs の histKeeper。無ければ、ボードは値動きなし), histOn(): 値動きの早送りを使うか(無ければ、使う),
 *   night: 夜の値動きの覚え書き(scripts/coingecko.mjs の nightKeeper。無ければ、出さない), nightOn(): 夜の値動きを出すか(無ければ、出す)
 * }
 * rand(n): 0 以上 n 未満の整数(暗号用の乱数)。テストでは、決まった数を返すものに差しかえる
 */
export function tryApi(src, { rand = (n) => randomInt(n), now = () => Date.now(), C = S.TRY, D = S.STOCK_DATA, L = S.LEAGUE, K = B.BOARD } = {}) { // K: 盤の決まり(ふつうは、8の字の盤。テストでは、小さい盤も使う)
  const ready = () => src.lineup().length > 0 && now() - src.asOf() <= D.staleMs;
  const league = src.league ? leagueApi(src, { now, L, ready }) : null;
  const board = src.board ? boardApi(src, { rand, now, C, ready, K }) : null;
  const rows = () => S.tryRows(src.lineup(), src.logos(), C);
  const night = () => (src.night && (!src.nightOn || src.nightOn()) ? src.night.view(src.lineup(), src.asOf()) : null);
  const gate = () => { if (!src.on()) throw new TryError("お試しページは、いま準備中です。", 404); };
  return {
    list() {
      if (!src.on()) return { off: true };
      src.seen(); if (board && src.board.on()) board.warm(); const nv = night(), lineup = rows().map((r) => { const x = nv ? nv.moves.get(r.id) : null; return x ? { ...r, night: x.move, ...(x.moon ? { moon: true } : {}) } : r; }); // night: 夜の値動き(%)。moon: 月の印
      return { ready: ready(), lineup, market: nv ? nv.market : null, counts: S.rankCounts(new Map(lineup.map((r) => [r.id, r.k]))), pack: C.pack, perDay: C.perDay, logos: src.logos(), asOf: src.asOf(), now: now(), rule: src.rule(), app: src.app,
        league: !!(league && src.league.on()), board: !!(board && src.board.on()), // league・board: 週のリーグ・ボードを開けているか(閉じているときは、ページにタブを出さない)
        ...(board && src.board.on() ? { lens: board.lens(), ...(board.mini() ? { mini: true } : {}) } : {}), ...(board && src.board.on() && board.replay() ? { replay: true } : {}) }; // replay: ボードで、値動きの早送りを使える(日ごとの値段を、持っている)
    },
    pull() {
      gate(); src.seen();
      if (!ready()) throw new TryError("株のデータを取れていないため、いまは引けません。少し待ってから、もう一度お試しください。", 503);
      const p = S.tryPack(rows(), rand, C), t = now(), nv = night(), moon = (r) => { const x = nv ? nv.moves.get(r.id) : null; return x && x.moon ? { moon: true } : {}; }; // 月の印の銘柄を引いたら、カードにも印が付く(見た目だけ)
      // 引いたカードに、サーバーの印を付ける(週のリーグに出すとき、ほんとうに引いたカードかを確かめる)
      return { results: p.results.map((r) => ({ ...r, ...moon(r), ...(league ? { rt: t, r: league.sign(r.id, t) } : {}) })), best: p.best, asOf: src.asOf(), now: t };
    },
    async detail(idRaw, daysRaw) {
      gate(); const id = String(idRaw || "").slice(0, 80), row = src.lineup().find((r) => r.id === id);
      if (!row) throw new TryError("その銘柄は、見つかりません。", 404);
      src.seen(); const page = await stockPage(src.cg, row, daysRaw, src.view), logos = src.logos();
      return { id, symbol: row.symbol, name: row.name, type: row.type, k: S.moveRanks(src.lineup(), C).get(id) || 1, img: logos ? row.img || null : null, logos, live: true, price: row.price ?? null, ch24: row.ch24 ?? null, ch7: row.ch7 ?? null, liq: row.liq ?? null, vol: row.vol ?? null,
        ...page, ...nightPage(night(), id, page), mine: null, asOf: src.asOf(), now: now() };
    },
    league, board,
  };
}

/**
 * 株カード ボード(screen122)。決まりは sdk/boardgame.mjs。ここは、遊びかけのゲームを覚えて、操作をつなぐだけ。
 * ゲームは、番号(でたらめな文字)で見分ける。番号を知っている画面だけが、そのゲームを進められる。覚えているのは、動いている間だけ(決めた時間が過ぎたら、消す)。
 * ポイントも、利用者の記録も、動かさない。サイコロは、サーバーが振る
 */
function boardApi(src, { rand, now, C, ready, K = B.BOARD }) {
  const G = src.board, games = new Map();
  const gate = () => { if (!src.on() || !G.on()) throw new TryError("ボードは、いま準備中です。", 404); };
  const tidy = (t) => { for (const [id, g] of games) if (t - g.at > K.ttlMs) games.delete(id); for (const id of [...games.keys()].slice(0, Math.max(0, games.size - K.maxGames + 1))) games.delete(id); };
  const find = (id) => { const g = games.get(String(id || "").slice(0, 40)); if (!g) throw new TryError("このゲームは、もう残っていません。新しく始めてください。", 404); return g; };
  // ミニゲーム(screen130): 止めるスイッチ(G.mini() が false なら、これまでどおりカードだけ)。G.miniRate(): 手元の確かめ用に、起きる割合を付けかえる(本番では、渡さない)。G.miniKinds(): 出す種類を、しぼる(無ければ、ぜんぶ)
  const KOFF = K.mini ? { ...K, mini: null } : K, KR = new Map();
  const cfg = () => { if (!K.mini) return K; if (G.mini && !G.mini()) return KOFF; const r = G.miniRate ? G.miniRate() : null, rate = typeof r === "number" && r >= 0 && r <= 1 ? r : null, ks = G.miniKinds ? G.miniKinds() : null, kinds = Array.isArray(ks) ? K.mini.kinds.filter((k) => ks.includes(k)) : null; /* 決めていなければ(null)、決まりどおり */
    if (rate == null && !kinds) return K; const key = `${rate}|${kinds}`; if (!KR.has(key)) KR.set(key, { ...K, mini: { ...K.mini, ...(rate != null ? { rate } : {}), ...(kinds ? { kinds } : {}) } }); return KR.get(key); };
  const out = (id, g, extra, t = now()) => ({ id, ...B.boardView(g.st, cfg(), t), ...extra });
  const hist = () => (src.hist && (!src.histOn || src.histOn()) ? src.hist : null), enough = (h, rows) => h.have(rows) >= Math.max(1, Math.ceil(rows.length * S.HISTORY.minIds));
  return {
    count: () => games.size,
    /** えらべる長さ(ターン数 → 目標の総資産)。お試しページの一覧に付けて、画面に渡す */
    lens: () => Object.fromEntries(Object.entries(K.lengths || { [K.turns]: { goal: K.goal } }).map(([n, v]) => [n, v.goal])),
    /** 日ごとの値段を、先に取りはじめる(一覧を見た人がいたら)。待たない */
    warm() { const h = hist(); if (h) h.ensure(src.lineup()).catch(() => {}); },
    /** 値動きの早送りを、使えるか(日ごとの値段を、十分な数の銘柄ぶん持っている) */
    replay() { const h = hist(); return !!h && enough(h, src.lineup()); },
    /**
     * 新しいゲーム。cards: 持ちこむカード(銘柄の ID。5枚まで。足りない分は、貸しカード)。mode: 長さ(ターン数。盤の決まりにあるものだけ。ほかは、ふつうの長さ)。マスの色は、始めた時の「きょうの色」。
     * 値動きの早送り: 日ごとの値段がまだ足りなければ、少しだけ待つ(waitMs まで)。それでも足りなければ、値動きなしで始める。はじめの日の値動きは、答えの events に入る
     */
    async start(cards, mode) {
      gate(); src.seen(); if (!ready()) throw new TryError("株のデータを取れていないため、いまは始められません。少し待ってから、もう一度お試しください。", 503);
      const rows = S.tryRows(src.lineup(), src.logos(), C), h = hist(), lens = Object.keys(K.lengths || {}).map(Number).sort((a, b) => b - a), T = (["number", "string"].includes(typeof mode) && lens.includes(Number(mode))) ? Number(mode) : K.turns; let win = null;
      if (h) { if (!enough(h, src.lineup())) await Promise.race([h.ensure(src.lineup()), new Promise((r) => setTimeout(r, S.HISTORY.waitMs))]).catch(() => {}); for (const n of [T, ...lens.filter((x) => x < T)]) { win = h.window(rows.map((r) => r.id), n, rand); if (win) break; } } // その長さの期間が無ければ、短い期間(盤の決まりで、くり返して使う)
      const t = now(); tidy(t); const id = randomBytes(12).toString("base64url"), g = { st: B.boardNew(rows, (Array.isArray(cards) ? cards : []).slice(0, 20), rand, K, win, T), at: t };
      games.set(id, g); return out(id, g, { events: g.st.intro.splice(0) });
    },
    view(id) { gate(); return out(String(id), find(id), { events: [] }); },
    /** 操作を1つ進める(サイコロ・えらぶ・買う・増資・買い取り・見送る・売る・予想)。2度押しや、古い画面からの操作は、何もしないで、いまの様子を返す */
    act(id, action) { gate(); const g = find(id), t = now(); g.at = t; const r = B.boardAct(g.st, action || {}, rand, cfg(), t); if (r.quiet) return { id: String(id), quiet: true, seq: g.st.seq, now: t, mini: B.boardMini(g.st, cfg(), t), events: [] }; // 様子を見に来ただけ: 軽い返事(盤の全部は、送らない)
      return out(String(id), g, { events: r.events, ...(r.stale ? { stale: true } : {}) }, t); },
    /** ミニゲームが、いま出せるか(止めるスイッチ) */
    mini: () => !!(cfg().mini && cfg().mini.kinds.length),
  };
}

/**
 * 週のリーグ(screen120)。src.league: {
 *   on(): 開けているか, secret: 引いたカードの印を作る鍵(サーバーの中だけ), state: 覚え書き({ weeks: { 週の id: { entries, final } } })を入れておく入れ物, save(): 覚え書きが変わった知らせ(保存は、呼ぶ側がする)
 * }
 * src.price(id): いまの値段(中身から外れた銘柄も、最後に分かっている値段)。me: { id: だれ(ウォレット), name: ランキングに出す名前 }。名前は、利用者が自由に書けるものにしない
 */
function leagueApi(src, { now, L, ready }) {
  const G = src.league, st = G.state; st.weeks ||= {};
  const mac = (id, t) => createHmac("sha256", String(G.secret)).update(`try-card|${id}|${t}`).digest("hex").slice(0, 32);
  const okSign = (id, t, r) => { if (typeof r !== "string" || r.length !== 32 || !Number.isFinite(t)) return false; const a = Buffer.from(mac(id, t)), b = Buffer.from(r); return a.length === b.length && timingSafeEqual(a, b); };
  const gate = () => { if (!src.on() || !G.on()) throw new TryError("週のリーグは、いま準備中です。", 404); };
  const weekOf = (id) => (st.weeks[id] ||= { entries: {}, final: null });
  const pub = (e, me) => ({ rank: e.rank, name: e.name, score: e.score, cards: e.cards.map((c) => ({ symbol: c.symbol, k: c.k, move: c.move })), ...(me && e.who === me.id ? { me: true } : {}) });
  let memo = null; // ランキングの計算は、少しのあいだ覚えておく(見るたびに、全員ぶんを数え直さない)
  const board = (id) => { const t = now(); if (memo && memo.id === id && memo.asOf === src.asOf() && memo.n === Object.keys(weekOf(id).entries).length && t - memo.at < 30e3) return memo.list; const list = S.leagueBoard(weekOf(id).entries, src.price); memo = { id, at: t, asOf: src.asOf(), n: list.length, list }; return list; };
  /** 終わった週を、しめる(その時の値段で、順位を決めて残す)。古い週は、消す。変わったら true */
  function roll() {
    const cur = S.leagueWeek(now(), L).id; let changed = false;
    for (const id of Object.keys(st.weeks)) {
      const w = st.weeks[id]; if (id >= cur || w.final) continue;
      const list = S.leagueBoard(w.entries, src.price);
      w.final = { at: now(), n: list.length, top: list.slice(0, L.top).map((e) => pub(e)), ranks: Object.fromEntries(list.map((e) => [e.who, [e.rank, e.score]])) }; w.entries = {}; changed = true;
    }
    const done = Object.keys(st.weeks).filter((id) => id < cur).sort();
    for (const id of done.slice(0, Math.max(0, done.length - L.keepWeeks))) { delete st.weeks[id]; changed = true; }
    if (changed) { memo = null; G.save(); }
    return changed;
  }
  return {
    sign: mac, roll,
    view(me) {
      if (!src.on() || !G.on()) return { off: true };
      roll(); src.seen();
      const t = now(), wk = S.leagueWeek(t, L), list = board(wk.id), mine = me ? list.find((e) => e.who === me.id) : null;
      const lastId = Object.keys(st.weeks).filter((id) => id < wk.id && st.weeks[id].final).sort().pop(), last = lastId ? st.weeks[lastId].final : null, lr = last && me ? last.ranks[me.id] : null;
      return { week: wk, now: t, asOf: src.asOf(), size: L.size, medals: L.medals, n: list.length, full: list.length >= L.maxEntries, ready: ready(),
        top: list.slice(0, L.top).map((e) => pub(e, me)), login: !!me, name: me ? me.name : null,
        me: mine ? { rank: mine.rank, score: mine.score, t: mine.t, cards: mine.cards.map((c) => ({ id: c.id, symbol: c.symbol, k: c.k, move: c.move })) } : null,
        last: last ? { id: lastId, n: last.n, top: last.top.slice(0, L.medals).map((e) => (lr && e.rank === lr[0] ? { ...e, me: true } : e)), me: lr ? { rank: lr[0], score: lr[1] } : null } : null };
    },
    enter(me, input) {
      gate(); if (!me || !me.id) throw new TryError("週のリーグに出るには、ログインが要ります。", 401);
      roll(); const t = now(), wk = S.leagueWeek(t, L), w = weekOf(wk.id);
      if (w.entries[me.id]) return { ok: true, again: true }; // もう出ている(2度押しても、1回)
      if (!ready()) throw new TryError("株のデータを取れていないため、いまは出られません。少し待ってから、もう一度お試しください。", 503);
      if (Object.keys(w.entries).length >= L.maxEntries) throw new TryError("今週のリーグは、満員です。来週、また出られます。", 409);
      const list = Array.isArray(input) ? input : [], by = new Map(src.lineup().map((r) => [r.id, r])), ranks = S.moveRanks(src.lineup());
      if (list.length !== L.size || new Set(list.map((c) => String(c?.id))).size !== L.size) throw new TryError(`カードを、${L.size}枚えらんでください(同じ銘柄は、1枚まで)。`, 400);
      const cards = list.map((c) => {
        const id = String(c?.id || "").slice(0, 80), rt = Number(c?.rt), row = by.get(id);
        if (!okSign(id, rt, c?.r) || rt > t + 60e3 || t - rt > L.receiptDays * 86400e3) throw new TryError("えらんだカードの中に、このサイトで引いたと確かめられないものがあります。パックを引き直してから、お試しください。", 400);
        if (!row || !(row.price > 0)) throw new TryError("えらんだカードの中に、いまの中身に無い銘柄があります。えらび直してください。", 400);
        return { id, symbol: row.symbol, k: ranks.get(id) || 1, p0: row.price };
      });
      w.entries[me.id] = { name: String(me.name || "").slice(0, 24), t, cards }; memo = null; G.save();
      return { ok: true };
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
