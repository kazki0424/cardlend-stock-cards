// お試しページを、それだけで動かす小さなサーバー(screen119)。本体のゲーム(scripts/web.mjs)が無くても、株カードのお試しページだけを出せる。
// English: a small standalone server for the stock-card trial page. It needs only Node.js 20+ and a CoinGecko API key.
//
//   COINGECKO_API_KEY=(あなたの鍵) node scripts/try-server.mjs      →  http://localhost:8787
//
// 設定(環境変数):
//   COINGECKO_API_KEY  CoinGecko API の鍵(必ず要る)。サーバーの中だけで使う。画面にも、記録(ログ)にも、出さない
//   COINGECKO_PLAN     "demo" にすると、無料の鍵の接続先を使う(はじめは "pro"。合わないときは、自動で1度だけ切りかえる)
//   PORT               待ち受ける番号(はじめは 8787)
//   PUBLIC             "1" にすると、外からも開ける(Render などに置くとき)。はじめは、このコンピューターの中からだけ
//   APP_URL            「ゲームへ」のボタンの行き先(はじめは https://cardlend.io/app)
//   COINGECKO_BASE     接続先の付けかえ(手元の確かめ用の見本サーバー。ふだんは使わない)
//   MINI=off           ボードのミニゲームを止める(出来事マスは、カードだけになる)
//   MINI_KINDS         出すミニゲームの種類を、しぼる(例: pop,wave。pop = 売り抜け・wave = 波のり・bid = 早押しせり)
//   MINI_RATE          ミニゲームが起きる割合の付けかえ(0〜1。手元の確かめ用。ふだんは使わない)
//   LEAGUE_GUEST       週のリーグに、ゲスト(このブラウザの印)で出られるようにする。手元で動かすときは、はじめから入(PUBLIC=1 のときは、"1" と書いたときだけ)。
//                      公開しているサイト(cardlend.io)では、ゲストは無く、ウォレットでログインした人だけが出られる
//   LEAGUE             "off" にすると、週のリーグを出さない
//   BOARD              "off" にすると、ボード(盤のゲーム)を出さない
//   NIGHT              "off" にすると、夜の値動き(米国の市場が閉まっている間の値動きと、月の印)を出さない
//
// データの取り方: 起動したときと、毎日 9:00(日本時間)に、中身(どの銘柄をカードにするか)を見直す。値段は、だれかが見ている間だけ、10分ごとに読み直す。
// 記録は、ファイルには書かない(引いたカードは、見ている人のブラウザの中にだけ残る。週のリーグの参加は、動いている間だけ覚えている)。
import http from "node:http";
import { randomBytes, createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as S from "../sdk/stockdata.mjs";
import { BOARD } from "../sdk/boardgame.mjs";
import { cgClient, stockFetchFull, stockFetchLight, nightKeeper, histKeeper } from "./coingecko.mjs";
import { tryApi, rateLimiter } from "./try-core.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
// このフォルダに .env があれば、このサーバーが使う設定だけを読む(.env.example を写して作る)。すでに入っている設定は、上書きしない。鍵は、どこにも出さない
const ENV_KEYS = ["COINGECKO_API_KEY", "COINGECKO_PLAN", "PORT", "PUBLIC", "LEAGUE", "NIGHT", "BOARD", "REPLAY", "LEAGUE_GUEST", "APP_URL", "TRUST_PROXY"];
try { for (const line of fs.readFileSync(path.join(root, ".env"), "utf8").split(/\r?\n/)) { const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line); if (m && ENV_KEYS.includes(m[1]) && process.env[m[1]] === undefined && m[2] !== "") process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2"); } } catch {}
const KEY = (process.env.COINGECKO_API_KEY || "").trim(), BASE = process.env.COINGECKO_BASE ? process.env.COINGECKO_BASE.replace(/\/+$/, "") : null;
const PORT = Number(process.env.PORT) || 8787, PUBLIC = process.env.PUBLIC === "1", APP_URL = /^https:\/\/[\w.-]+(\/[\w./-]*)?$/.test(process.env.APP_URL || "") ? process.env.APP_URL : "https://cardlend.io/app";
if (!KEY && !BASE) { console.error("COINGECKO_API_KEY が入っていません。\n  COINGECKO_API_KEY=(あなたの鍵) node scripts/try-server.mjs\nSet COINGECKO_API_KEY to your CoinGecko API key and run again."); process.exit(1); }
const scrub = (t) => (KEY.length >= 8 ? String(t).split(KEY).join("(鍵)") : String(t)); // 記録に鍵がまぎれても、消す

const cg = cgClient({ key: KEY, plan: process.env.COINGECKO_PLAN === "demo" ? "demo" : "pro", base: BASE, gapMs: BASE ? 0 : 350 });
let data = { at: 0, lightAt: 0, rows: [] }, busy = null, seenAt = 0, tryAt = 0, lineup = [];
/** CoinGecko からデータを取る。full: 中身の見直し(1日1回)、light: 値段だけ。同時には1つだけ */
function refresh(kind) {
  if (busy) return busy;
  const full = kind === "full" || !data.rows.length;
  busy = (async () => {
    const now = Date.now();
    try {
      if (full) { const r = await stockFetchFull(cg); data = { at: now, lightAt: now, rows: r.rows }; console.log(`中身を見直しました(発行元のトークン ${r.tokens}、入った銘柄 ${r.lineup.length})`); }
      else { await stockFetchLight(cg, data.rows); data.lightAt = now; }
      lineup = data.rows.filter((r) => r.ok); nightWake();
    } catch (e) { tryAt = now + (e?.status === 429 ? 10 : 3) * 60e3; console.error(scrub(`データを取れませんでした(${full ? "中身の見直し" : "値段"}): ${String(e?.message || e).slice(0, 160)}`)); }
    finally { busy = null; }
  })();
  return busy;
}
function tick() {
  if (busy) return; const now = Date.now(); if (now < tryAt) return;
  const kind = S.stockRefreshDue(now, data.at) ? "full" : now - seenAt < 15 * 60e3 && now - data.lightAt >= S.STOCK_DATA.lightMs ? "light" : null;
  if (kind) refresh(kind);
}
// 夜の値動き(screen121): 市場が閉まった時の値段は、動いている間だけ覚える(止めると、次に見られた時に取り直す)
const NIGHT_ON = process.env.NIGHT !== "off", night = nightKeeper(cg);
function nightWake() { if (NIGHT_ON && lineup.length) night.ensure(lineup).catch(() => {}); }
// 週のリーグ: 参加の記録は、動いている間だけ覚える。引いたカードの印を作る鍵は、起動のたびに作る(止めると、前に引いたカードは出せなくなる。引き直せば出せる)
const LEAGUE_ON = process.env.LEAGUE !== "off", GUEST = process.env.LEAGUE_GUEST === "1" || (!PUBLIC && process.env.LEAGUE_GUEST !== "0"), BOOT_SECRET = randomBytes(32).toString("hex");
const core = tryApi({ cg, lineup: () => lineup, asOf: () => data.lightAt, logos: () => process.env.LOGOS !== "off", on: () => true, view: new Map(), app: APP_URL,
  seen: () => { seenAt = Date.now(); if (seenAt - data.lightAt >= S.STOCK_DATA.lightMs) tick(); nightWake(); },
  night, nightOn: () => NIGHT_ON, board: { on: () => process.env.BOARD !== "off", mini: () => process.env.MINI !== "off", miniRate: () => (process.env.MINI_RATE ? Number(process.env.MINI_RATE) : null), miniKinds: () => (process.env.MINI_KINDS ? String(process.env.MINI_KINDS).split(",").map((x) => x.trim()) : null) }, hist: histKeeper(cg), histOn: () => process.env.REPLAY !== "off", // 値動きの早送り(screen124): 日ごとの値段は、動いている間だけ覚える
  rule: () => ({ minLiq: S.STOCK_DATA.minLiq, minVol: S.STOCK_DATA.minVol, hour: S.STOCK_DATA.refreshHourJst }),
  price: (id) => { const r = data.rows.find((x) => x.id === id); return r && r.price > 0 ? r.price : 0; },
  league: { on: () => LEAGUE_ON, state: { weeks: {} }, save: () => {}, secret: BOOT_SECRET } });
/** ゲストの印(このブラウザだけの、でたらめな番号)。クッキーに入れる。名前は「Guest #」と、番号の頭4文字。ゲストを使わないときは、だれでもない(null) */
function guestOf(req, res) {
  if (!GUEST) return null;
  const sig = (id) => createHmac("sha256", BOOT_SECRET).update(`guest|${id}`).digest("hex").slice(0, 16), m = /(?:^|;\s*)tg=([a-f0-9]{16})\.([a-f0-9]{16})(?:;|$)/.exec(req.headers.cookie || "");
  let id = m && sig(m[1]) === m[2] ? m[1] : null;
  if (!id) { id = randomBytes(8).toString("hex"); res.setHeader("set-cookie", `tg=${id}.${sig(id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`); }
  return { id: `guest:${id}`, name: `Guest #${id.slice(0, 4).toUpperCase()}` };
}
async function bodyOf(req, max) { let raw = ""; for await (const chunk of req) { raw += chunk; if (raw.length > max) throw new Error("too big"); } const j = JSON.parse(raw || "{}"); if (!j || typeof j !== "object") throw new Error("bad"); return j; }

// 出してよいファイル(決めたものだけ)
const FILES = { "/": "try.html", "/try": "try.html", "/try/": "try.html", "/i18n.js": "i18n.js", "/i18n/try-en.js": "i18n/try-en.js", "/i18n/try-zh.js": "i18n/try-zh.js", "/i18n/try-ko.js": "i18n/try-ko.js", "/brand/cardlend-mark.png": "brand/cardlend-mark.png" };
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".png": "image/png" };
const tooMany = rateLimiter(), json = (v) => JSON.stringify(v);
// 接続元の見分け方。中継(Render・Cloudflare)の後ろで動いているとき(RENDER が入っているか、TRUST_PROXY=1)だけ、中継が付けた値を使う:
// cf-connecting-ip、なければ X-Forwarded-For のいちばん後ろ(先頭は、利用者が自分で書き込めるので信じない)。それ以外は、接続そのものの相手
const IP_OK = /^[0-9a-fA-F:.]{3,45}$/, PROXIED = !!process.env.RENDER || process.env.TRUST_PROXY === "1";
function ipOf(req) {
  if (PROXIED) { const h = String(req.headers["cf-connecting-ip"] || "").trim(); if (IP_OK.test(h)) return h; const last = String(req.headers["x-forwarded-for"] || "").split(",").pop().trim(); if (IP_OK.test(last)) return last; }
  return req.socket.remoteAddress || "?";
}
const sameOrigin = (req) => { try { return new URL(req.headers.origin || "").host === req.headers.host; } catch { return false; } };
const BUSY = "操作が多すぎます。1分ほど待ってから、もう一度お試しください。";

const server = http.createServer(async (req, res) => {
  const reply = (code, body, type = "application/json; charset=utf-8", cache = "no-store") => { res.writeHead(code, { "content-type": type, "cache-control": cache, "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "strict-origin-when-cross-origin", "content-security-policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" }); res.end(typeof body === "string" ? scrub(body) : body); };
  try {
    const url = new URL(req.url, "http://localhost"), p = url.pathname, post = req.method === "POST", ip = ipOf(req);
    if (p === "/healthz") return reply(200, "ok", "text/plain; charset=utf-8");
    if (p.startsWith("/api/")) {
      const tick = p === "/api/try/board" && post && url.searchParams.get("tick") === "1"; // ミニゲームの様子を見に来る回(0.2秒ごと)。全体の回数には入れず、専用の上限で見る(下の窓口)
      if (!tick && tooMany(`a:${ip}`, 120)) return reply(429, json({ error: BUSY }));
      if (!post && req.method !== "GET") return reply(405, json({ error: "使えない方法です。" }));
      if (post && (!/^application\/json/.test(req.headers["content-type"] || "") || !sameOrigin(req))) return reply(403, json({ error: "この画面からの操作だけを受け付けます。" }));
      const fail = (e, text) => reply(e?.explained ? e.status : 502, json({ error: e?.explained ? e.message : text }));
      if (p === "/api/try" && !post) return reply(200, json(core.list()));
      if (p === "/api/try/pull" && post) { if (tooMany(`p:${ip}`, S.TRY.perMin)) return reply(429, json({ error: BUSY })); try { return reply(200, json(core.pull())); } catch (e) { return fail(e, "引けませんでした。少し待ってから、もう一度お試しください。"); } }
      if (p === "/api/try/stock" && !post) { if (tooMany(`k:${ip}`, S.TRY.viewPerMin)) return reply(429, json({ error: BUSY })); try { return reply(200, json(await core.detail(url.searchParams.get("id"), url.searchParams.get("days")))); } catch (e) { return fail(e, "銘柄のデータを読み込めませんでした。少し待ってから、もう一度お試しください。"); } }
      if (p === "/api/try/board" && post) { // ボード: 始める・見る・操作を1つ進める
        if (tooMany(tick ? `bt:${ip}` : `b:${ip}`, tick ? BOARD.mini?.tickPerMin || BOARD.perMin : BOARD.perMin)) return reply(429, json({ error: BUSY }));
        let body; try { body = await bodyOf(req, 2000); } catch { return reply(400, json({ error: "読み取れない内容です。" })); }
        if (tick && !(body.a === "mini" && body.m === "tick")) return reply(400, json({ error: "読み取れない内容です。" })); // 「?tick=1」で来てよいのは、様子を見に来る回だけ
        try { return reply(200, json(body.do === "start" ? await core.board.start(body.cards, body.mode) : body.do === "view" ? core.board.view(body.id) : core.board.act(body.id, body))); } catch (e) { return fail(e, "進められませんでした。少し待ってから、もう一度お試しください。"); }
      }
      if (p === "/api/try/league" && !post) return reply(200, json(core.league.view(guestOf(req, res))));
      if (p === "/api/try/league/enter" && post) {
        const me = guestOf(req, res); if (!me) return reply(401, json({ error: "週のリーグに出るには、ログインが要ります。", login: true }));
        if (tooMany(`l:${ip}`, S.LEAGUE.perMin)) return reply(429, json({ error: BUSY }));
        let body; try { body = await bodyOf(req, 4000); } catch { return reply(400, json({ error: "読み取れない内容です。" })); }
        try { return reply(200, json(core.league.enter(me, body.cards))); } catch (e) { return fail(e, "出られませんでした。少し待ってから、もう一度お試しください。"); }
      }
      return reply(404, json({ error: "見つかりません。" }));
    }
    if (req.method !== "GET" && req.method !== "HEAD") return reply(405, "使えない方法です", "text/plain; charset=utf-8");
    if (p === "/app" || p === "/app/") { res.writeHead(302, { location: APP_URL, "cache-control": "no-store" }); return res.end(); } // 「ゲームへ」は、本体のゲームへ送る
    const rel = FILES[p]; if (!rel) return reply(404, "見つかりません", "text/plain; charset=utf-8");
    const file = path.join(root, "web", rel); if (!fs.existsSync(file)) return reply(404, "見つかりません", "text/plain; charset=utf-8");
    return reply(200, fs.readFileSync(file), TYPES[path.extname(file)], path.extname(file) === ".png" ? "public, max-age=3600" : "no-store");
  } catch (e) { reply(500, json({ error: "読み取りに失敗しました。" })); console.error(scrub(String(e?.message || e).slice(0, 200))); }
});
server.on("error", (e) => { console.error(e.code === "EADDRINUSE" ? `ポート${PORT}は使用中です。PORT=8788 のように、別の番号を付けて、もう一度実行してください。` : `起動に失敗しました: ${e.message}`); process.exit(1); });
process.on("unhandledRejection", (e) => { console.error(scrub(`思わぬまちがい: ${String(e?.message || e).slice(0, 200)}`)); });
await refresh("full");
setInterval(() => { tick(); try { core.league.roll(); } catch {} }, 60e3).unref?.();
server.listen(PORT, PUBLIC ? "0.0.0.0" : "127.0.0.1", () => console.log(PUBLIC ? `株カードのお試しページを起動しました: ポート ${PORT}` : `株カードのお試しページを開きました: http://localhost:${PORT}\n止めるときは Control + C を押します。`));
