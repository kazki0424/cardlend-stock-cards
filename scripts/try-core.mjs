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
    room: K.room ? roomApi({ src, G, rand, now, C, ready, K, cfg, gate, hist, enough }) : null, // 通信対戦(screen134)。ミニゲームも出る(screen136。cfg: 止めるスイッチを見た、いまの決まり)
    view(id) { gate(); return out(String(id), find(id), { events: [] }); },
    /** 操作を1つ進める(サイコロ・えらぶ・買う・増資・買い取り・見送る・売る・予想)。2度押しや、古い画面からの操作は、何もしないで、いまの様子を返す */
    act(id, action) { gate(); const g = find(id), t = now(); g.at = t; const r = B.boardAct(g.st, action || {}, rand, cfg(), t); if (r.quiet) return { id: String(id), quiet: true, seq: g.st.seq, now: t, mini: B.boardMini(g.st, cfg(), t), events: [] }; // 様子を見に来ただけ: 軽い返事(盤の全部は、送らない)
      return out(String(id), g, { events: r.events, ...(r.stale ? { stale: true } : {}) }, t); },
    /** ミニゲームが、いま出せるか(止めるスイッチ) */
    mini: () => !!(cfg().mini && cfg().mini.kinds.length),
  };
}

/**
 * 通信対戦の部屋(screen134)。4人まで。合言葉で、友だちを呼ぶ。空いた席は、CPU。持ち時間を過ぎた番は、おまかせ。試合は、だれでも見られる(見るだけ)。
 * 部屋は、動いている間だけ覚える(記録は、書かない。ポイントも、動かさない)。me: { id: だれ(ウォレット), name: 画面に出す名前(ウォレットの頭と末尾) }。席にすわれるのは、me のある人(ログインした人)だけ。
 * 合言葉(code)を知っている人だけが、席にすわれる。見るための番号(w)は、合言葉とは別のもの(w からは、合言葉は分からない)。
 * 番を進めるのは、その席の人だけ。時間切れ・るす番は、だれかが様子を見に来たときに、サーバーが進める(だれも見ていなければ、止まったまま)
 */
function roomApi({ src, G, rand, now, C, ready, K, cfg, gate, hist, enough }) {
  // kk(): 部屋で使う、いまの決まり。ミニゲームは、止めるスイッチ(MINI=off・ROOM_MINI=off)を見る。「よーい」は、部屋用の長さ
  const KM = new Map(), kk = () => { const c = cfg(); if (!c.mini) return c; if (G.roomMini && !G.roomMini()) { if (!KM.has("off")) KM.set("off", { ...K, mini: null }); return KM.get("off"); } if (!KM.has(c)) KM.set(c, { ...c, mini: { ...c.mini, readyMs: K.room.readyMs } }); return KM.get(c); };
  const R = K.room, rooms = new Map(), byW = new Map(), ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", PIC = /^\/nft\/img\/[a-z0-9_-]{1,40}\.png$/i;
  const open = () => { gate(); if (G.room && !G.room()) throw new TryError("通信対戦は、いま準備中です。", 404); };
  const need = (me) => { if (!me || !me.id) throw new TryError("通信対戦で遊ぶには、ログインが要ります。", 401); };
  const codeOf = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, R.codeLen);
  const find = (q) => { const r = q && q.w != null && q.code == null ? byW.get(String(q.w).slice(0, 24)) : rooms.get(codeOf(q && q.code)); if (!r) throw new TryError("その部屋は、見つかりません。", 404); return r; };
  const drop = (r) => { rooms.delete(r.code); byW.delete(r.w); };
  const tidy = (t) => { for (const r of [...rooms.values()]) if (t - r.at > R.ttlMs) drop(r); };
  const seatOf = (r, me) => (me && me.id ? r.seats.findIndex((s) => s && s.id === me.id) : -1);
  const push = (r, ev) => { for (const e of ev) r.log.push(e); r.n += ev.length; if (r.log.length > R.logKeep) r.log.splice(0, r.log.length - R.logKeep); };
  const key = (st) => `${st.turn}:${st.cur}`;
  const away = (r, i, on) => { r.seats[i].away = on; r.g.st.players[i].cpu = on; r.rev++; };
  const auto = (r, t) => { const k = key(r.g.st); for (let n = 0; n < 12 && !r.g.st.over && key(r.g.st) === k && !r.g.st.players[r.g.st.cur].cpu; n++) push(r, B.boardAuto(r.g.st, rand, kk(), t).events); }; // いまの番(人)を、おまかせで終える
  /** 時間で進むものを、進める: 時間切れの番は、おまかせ。つづけて切れた席・画面から、はなれた席は、るす番(CPU が代わる)。人がだれもいなくなったら、止めておく */
  function settle(r, t) {
    if (r.phase !== "play") return; const st = r.g.st;
    for (let guard = 0; guard < 40 && !st.over; guard++) {
      if (r.seats.every((s) => !s || s.away)) break; // 人が、だれもいない: 止めておく(もどってきたら、つづき)
      if (st.wait && st.wait.type === "mini") { if (mini(r, t)) continue; break; } // ミニゲームの間(番の持ち時間は、止まっている)
      const i = st.cur, s = r.seats[i], p = st.players[i];
      if (p.cpu) { if (st.wait) break; push(r, B.boardAuto(st, rand, kk(), t).events); continue; } // るす番の席の番
      if (r.turn !== key(st)) { r.turn = key(st); r.due = t + R.turnMs; r.rev++; if (t - s.seen > R.goneMs) { away(r, i, true); continue; } }
      if (t < r.due) break;
      auto(r, t); if (++s.miss >= R.miss) away(r, i, true); // 時間切れ
    }
    if (st.over) { r.phase = "over"; r.rev++; }
  }
  /**
   * ミニゲームを、時間で進める(screen136)。進んだら true。
   * 入口: 止まった人(人)が「あそぶ」か「カードを引く」をえらぶ(その人の番の持ち時間まで。切れたら、あそぶ)。CPU・るす番が止まったときは、かならず遊ぶ。
   *       始めるのは、画面が来ている人みんなの画面が、入口まで来てから(「用意できた」が届く。readyWaitMs まで待つ)。前の人の動きを見ている間に、始まってしまわないように。
   * 動いている間: 時間で終わる。もらうもの: その順位の人が、えらぶ(るす番・pickMs を過ぎたら、おまかせ)
   */
  function mini(r, t) {
    const st = r.g.st, w = st.wait, by = w.by, C = kk(), send = (m, who) => { const x = B.boardAct(st, { a: "mini", m, seq: st.seq }, rand, C, t, who); if (!x.quiet) push(r, x.events); return !x.quiet; };
    if (!C.mini) return send("tick", by); // 途中で、スイッチを切った: カードにもどる
    if (w.phase === "entry") {
      const g = r.mg && r.mg.id === st.seq ? r.mg : (r.mg = { id: st.seq, go: false, at: 0, ready: new Set() }), s = r.seats[by], human = !!s && !s.away && !st.players[by].cpu;
      if (!g.go && (!human || t >= r.due)) { g.go = true; g.at = t; r.rev++; if (human && ++s.miss >= R.miss) away(r, by, true); } // CPU・るす番・時間切れ: あそぶ
      if (!g.go) return false;
      const here = r.seats.map((x, i) => (x && !x.away && t - x.seen <= R.lagMs ? i : -1)).filter((i) => i >= 0);
      return here.every((i) => g.ready.has(i)) || t - g.at >= R.readyWaitMs ? send("play", by) : false;
    }
    if (w.phase === "run") return send("tick", by);
    if (w.phase === "pick") { const who = w.who, s = r.seats[who], k = `${st.seq}:${w.place}`; if (!r.pk || r.pk.id !== k) r.pk = { id: k, due: t + R.pickMs }; return !s || s.away || st.players[who].cpu || t >= r.pk.due ? send("auto", who) : false; }
    return false;
  }
  const eyes = (r, t) => { let n = 0; for (const [id, at] of r.eyes) if (t - at > R.eyeMs) r.eyes.delete(id); else n++; return n; };
  const seats = (r) => r.seats.map((s) => (s ? { name: s.name, ...(s.pawn ? { pawn: s.pawn } : {}), ...(s.away ? { away: true } : {}) } : null));
  /** 画面に渡す形。席の人には、その人の目で見た盤。見るだけの人には、0番の席の目で見た盤(操作は、できない)。合言葉は、席の人と、合言葉で開いた人にだけ返す */
  function view(r, me, q, t) {
    const i = seatOf(r, me), st = r.g && r.g.st; const v = q && typeof q.v === "string" ? q.v.slice(0, 20) : ""; if (i >= 0) r.seats[i].seen = t; else if (v && (r.eyes.has(v) || r.eyes.size < R.eyes)) r.eyes.set(v, t);
    settle(r, t);
    const go = { go: !!(st && st.wait && st.wait.type === "mini" && st.wait.phase === "entry" && r.mg && r.mg.id === st.seq && r.mg.go) }; // go: ミニゲームを、あそぶと決まった(みんなの用意を、待っている)。いつも入れる(画面に、前の回の印が残らないように)
    const room = { w: r.w, ...(i >= 0 || (q && q.code != null) ? { code: r.code } : {}), phase: r.phase, me: i, rev: r.rev, n: r.n, mode: r.mode, seats: seats(r), eyes: eyes(r, t), ...(r.phase === "play" ? { due: r.due } : {}), ...go };
    if (!st) return { room, now: t };
    const since = Number(q && q.since), first = r.n - r.log.length;
    if (q && Number(q.rev) === r.rev && since === r.n && Number(q.seq) === st.seq) return { quiet: true, room: { phase: r.phase, me: i, rev: r.rev, n: r.n, eyes: room.eyes, ...(r.phase === "play" ? { due: r.due } : {}), ...go }, now: t, ...(st.wait && st.wait.type === "mini" && st.wait.phase === "run" ? { mini: B.boardMini(st, kk(), t) } : {}) }; // 変わりなし: 軽い返事(ミニゲームが動いている間は、そのいまの様子も)
    const ok = Number.isInteger(since) && since >= first && since <= r.n && r.n - since <= R.behind;
    return { ...B.boardView(st, kk(), t, i), room, events: ok ? r.log.slice(since - first) : [], ...(ok ? {} : { reset: true }) }; // reset: 遅れすぎた画面・はじめて開いた画面は、いまの盤だけ(できごとの演出は、なし)
  }
  const mine = (q) => ({ cards: (Array.isArray(q && q.cards) ? q.cards : []).slice(0, 20).map((x) => String(x).slice(0, 80)), pawn: q && typeof q.pawn === "string" && PIC.test(q.pawn) ? q.pawn : null });
  /** ほかの部屋の席を、空ける(ひとりが、同時にすわれる部屋は1つ)。始まる前の部屋は、席を立つ。試合中の部屋は、るす番にする */
  function quit(me, keep, t) {
    for (const r of [...rooms.values()]) { if (r === keep) continue; const i = seatOf(r, me); if (i < 0) continue;
      if (r.phase === "lobby") { if (r.busy) continue; r.seats.splice(i, 1); r.seats.push(null); r.rev++; if (!r.seats[0]) drop(r); }
      else if (r.phase === "play" && !r.seats[i].away) { if (r.g.st.cur === i) auto(r, t); away(r, i, true); settle(r, t); } }
  }
  return {
    count: () => rooms.size,
    on: () => !G.room || !!G.room(),
    /** 部屋を作る(作った人が、0番の席)。mode: 長さ(ターン数)。cards: 持ちこむカード。pawn: コマの絵(呼ぶ側で、その人のものと確かめた絵の場所) */
    create(me, q) {
      open(); need(me); src.seen(); if (!ready()) throw new TryError("株のデータを取れていないため、いまは始められません。少し待ってから、もう一度お試しください。", 503);
      const t = now(); tidy(t); quit(me, null, t); if (rooms.size >= R.max) throw new TryError("部屋が、いっぱいです。少し待ってから、もう一度お試しください。", 503);
      const lens = Object.keys(K.lengths || {}).map(Number), T = lens.includes(Number(q && q.mode)) ? Number(q.mode) : K.turns;
      let code = ""; do { code = Array.from({ length: R.codeLen }, () => ABC[rand(ABC.length)]).join(""); } while (rooms.has(code));
      const r = { code, w: randomBytes(9).toString("base64url"), phase: "lobby", mode: T, seats: [{ id: me.id, name: String(me.name || "").slice(0, 24), ...mine(q), away: false, miss: 0, seen: t }, null, null, null].slice(0, K.players), g: null, log: [], n: 0, rev: 1, due: 0, turn: "", at: t, eyes: new Map(), busy: false };
      rooms.set(code, r); byW.set(r.w, r); return view(r, me, { code }, t);
    },
    /** 席にすわる(始まる前だけ。合言葉が要る)。もう すわっていれば、カードとコマを入れかえるだけ */
    sit(me, q) {
      open(); need(me); const r = find({ code: q && q.code }), t = now(); let i = seatOf(r, me);
      if (r.phase !== "lobby" || r.busy) { if (i >= 0) return view(r, me, { code: r.code }, t); throw new TryError("この試合は、もう始まっています。見ることは、できます。", 409); }
      if (i < 0) { i = r.seats.indexOf(null); if (i < 0) throw new TryError("席が、いっぱいです。見ることは、できます。", 409); quit(me, r, t); r.seats[i] = { id: me.id, name: String(me.name || "").slice(0, 24), away: false, miss: 0, seen: t }; }
      Object.assign(r.seats[i], mine(q)); r.at = t; r.rev++; return view(r, me, { code: r.code }, t);
    },
    /** 席を立つ。始まる前: 席が空く(作った人が立ったら、つぎの人が、作った人の代わり。だれもいなくなったら、部屋は消える)。試合中: るす番(CPU が代わる。もどれる) */
    leave(me, q) {
      open(); need(me); const r = find(q), t = now(), i = seatOf(r, me); if (i < 0) return view(r, me, q, t);
      if (r.phase === "lobby") { if (r.busy) return view(r, me, q, t); r.seats.splice(i, 1); r.seats.push(null); r.rev++; if (!r.seats[0]) { drop(r); return { gone: true, now: t }; } }
      else if (r.phase === "play" && !r.seats[i].away) { if (r.g.st.cur === i) auto(r, t); away(r, i, true); }
      return view(r, me, q, t);
    },
    /** るす番から、もどる */
    back(me, q) { open(); need(me); const r = find(q), t = now(), i = seatOf(r, me); if (i >= 0 && r.phase === "play" && r.seats[i].away) { r.seats[i].miss = 0; r.seats[i].seen = t; away(r, i, false); } r.at = t; return view(r, me, q, t); },
    /** 試合を始める(作った人だけ)。空いた席は、CPU。2度押しても、始まるのは1回 */
    async start(me, q) {
      open(); need(me); const r = find(q); if (seatOf(r, me) !== 0) throw new TryError("始められるのは、部屋を作った人だけです。", 403);
      if (r.phase !== "lobby" || r.busy) return view(r, me, q, now());
      if (!ready()) throw new TryError("株のデータを取れていないため、いまは始められません。少し待ってから、もう一度お試しください。", 503);
      r.busy = true;
      try {
        src.seen(); const rows = S.tryRows(src.lineup(), src.logos(), C), h = hist(), lens = Object.keys(K.lengths || {}).map(Number).sort((a, b) => b - a), T = r.mode; let win = null;
        if (h) { if (!enough(h, src.lineup())) await Promise.race([h.ensure(src.lineup()), new Promise((res) => setTimeout(res, S.HISTORY.waitMs))]).catch(() => {}); for (const n of [T, ...lens.filter((x) => x < T)]) { win = h.window(rows.map((x) => x.id), n, rand); if (win) break; } }
        const t = now(), st = B.boardNew(rows, [], rand, kk(), win, T, r.seats.map((s) => (s ? { name: `@${s.name}`, cards: s.cards } : null)));
        r.g = { st }; r.log = []; r.n = 0; r.mg = null; r.pk = null; push(r, st.intro.splice(0)); r.phase = "play"; r.turn = ""; r.at = t; r.rev++; for (const s of r.seats) if (s) { s.away = false; s.miss = 0; }
        return view(r, me, q, t);
      } finally { r.busy = false; }
    },
    /** 操作を1つ進める(自分の番だけ)。自分の番でないとき・古い画面からの操作は、何もしないで、いまの様子を返す */
    act(me, q) {
      open(); need(me); const r = find(q), t = now(), i = seatOf(r, me); if (i < 0) throw new TryError("この部屋の席に、すわっていません。", 403);
      r.at = t; r.seats[i].seen = t; settle(r, t); const st = r.g && r.g.st, w = st && st.wait, stale = () => ({ ...view(r, me, q, t), stale: true });
      if (r.phase === "play" && w && w.type === "mini") { // ミニゲームの間(screen136): 番号(seq)では見分けない(みんなが、同時に押す)。場面と、押した人で、見分ける
        const m = String((q && q.m) || ""), g = r.mg && r.mg.id === st.seq ? r.mg : null; if (!q || q.a !== "mini" || r.seats[i].away) return stale();
        if (w.phase === "entry") { if (!g) return stale();
          if (m === "ready") g.ready.add(i); // この人の画面が、入口まで来た
          else if (i === w.by && !g.go && m === "play") { g.go = true; g.at = t; g.ready.add(i); r.seats[i].miss = 0; r.rev++; }
          else if (i === w.by && !g.go && m === "card" && w.card) { push(r, B.boardAct(st, { a: "mini", m: "card", seq: st.seq }, rand, kk(), t, i).events); r.seats[i].miss = 0; }
          else return stale(); }
        else if (w.phase === "run") { if (m !== "sell" && m !== "buy") return stale(); const x = B.boardAct(st, { a: "mini", m, seq: st.seq }, rand, kk(), t, i); if (!x.quiet) push(r, x.events); }
        else if (w.phase === "pick") { if (i !== w.who || !["lot", "shares", "auto"].includes(m)) return stale(); push(r, B.boardAct(st, { a: "mini", m, sq: q.sq, co: q.co, seq: st.seq }, rand, kk(), t, i).events); }
        else return stale();
        return view(r, me, q, t);
      }
      if (r.phase !== "play" || st.cur !== i || st.players[i].cpu) return stale();
      const res = B.boardAct(st, q || {}, rand, kk(), t); if (res.stale) return stale();
      push(r, res.events); r.seats[i].miss = 0; return view(r, me, q, t);
    },
    /** もう一度(作った人だけ。おしまいのあと)。同じ部屋・同じ席で、始める前にもどる */
    again(me, q) { open(); need(me); const r = find(q), t = now(); if (seatOf(r, me) !== 0) throw new TryError("始められるのは、部屋を作った人だけです。", 403); if (r.phase === "over") { r.phase = "lobby"; r.g = null; r.log = []; r.n = 0; r.mg = null; r.pk = null; r.turn = ""; r.rev++; r.at = t; r.seats[0].away = false; const keep = r.seats.filter((s) => s && !s.away); /* るす番のままの人の席は、空ける */ for (const s of keep) s.miss = 0; r.seats = [...keep, null, null, null, null].slice(0, K.players); } return view(r, me, q, t); },
    /** 様子を見る(だれでも)。q: { code か w, since: 受け取ったできごとの数, seq・rev: 手元の番号, v: 見ている人の印(でたらめな文字) } */
    view(me, q) { open(); const r = find(q), t = now(); if (seatOf(r, me) >= 0) r.at = t; return view(r, me, q, t); },
    /** 観戦できる試合の一覧(試合中の部屋。新しい順)。合言葉は、入れない */
    list() { open(); if (G.roomList && !G.roomList()) return { rooms: [] }; const t = now(); tidy(t);
      return { rooms: [...rooms.values()].filter((r) => r.phase === "play").sort((a, b) => b.at - a.at).slice(0, R.list).map((r) => ({ w: r.w, turn: r.g.st.turn, turns: r.g.st.turns, eyes: eyes(r, t), seats: r.g.st.players.map((p, i) => ({ name: p.name, cpu: !r.seats[i], ...(r.seats[i] && r.seats[i].pawn ? { pawn: r.seats[i].pawn } : {}) })) })), now: t }; },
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
