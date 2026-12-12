// 株カード ボード(盤のゲーム)の決まり(screen122・作り直しは screen123・値動きの早送りは screen124・建物とエリアは screen125・8の字の盤と取引所は screen126)。通信はしない。サーバーと、テストで、同じものを使う。
// English: rules of the "Stock Cards Board" game — four players travel a 32-square figure-eight board, buy stock squares, take over areas, pay tolls, trade board-only shares at four exchanges and race to a target net worth.
//          Pure functions only: the state goes in, events come out. Prices, tolls and several event cards follow each stock's 24-hour price move (CoinGecko API data).
//          Market replay: one turn is one real trading day from a hidden past period. Every turn each stock square moves by that day's real price change,
//          so square values and tolls rise and fall with the market. Players can sell a square at its current value and place one "call" (up or down) on any stock.
//
//  ・4人で、44マスの盤を回る(縦長の8の字。取引所4 + できごと4 + 株のマス36)。まん中のマス(スタート。0番と22番は、同じ場所)は、1周に2度通る。通るたびに、給料とレベル。前の 20マスの盤(BOARD_CLASSIC)も、同じ決まりで動く。
//  ・エリアは、1社の町(screen127): 道なりの6マスが、ぜんぶ同じ会社。町は6つ = 会社6社。町の中は、おくへ行くほど高い(slot)。4マス持つとパワーアップ(通行料2倍)、6マス全部で制覇(3倍 + 持っている間、総資産にボーナス)。
//  ・お金は、盤の中だけのコイン。全員が、同じ額から始める。ゲームのポイントも、トークンも、動かない。
//  ・毎ターン、サイコロを2つ振って、どちらで進むかをえらぶ(ひとりだけ最下位の人は、3つ)。
//  ・株のマスの値段と通行料は、その銘柄の「きょうの色」(24時間の値動きの大きさの順。1〜5)で決まる。よく動いた銘柄ほど、高い。
//  ・持ちこんだカード(5枚まで)と同じ銘柄のマスは、2割引きで買えて、はじめから2段になる。カードは、減らない。
//  ・同じエリアにマスを 3つ・4つ持つと、そのエリアの通行料が上がる(くわしくは、下の「エリア」)。
//  ・自分のマスに止まると、コインをもらえて、増資もできる(3段まで)。ほかの人のマスでは、通行料を払う。払ったあと、割高な値段で、そのマスを買い取れる。
//  ・通行料を払えないときは、自分のマスを、価値の半分で手放して払う。それでも足りないと倒産で、その場でおしまい(倒産した人が、最下位)。
//  ・スタートを通るたびに、レベルが上がって、給料をもらう(レベルと、持っているマスの価値で増える)。
//  ・勝ち方: 総資産(コイン + マスの価値 + 制覇のボーナス)が目標に届いて、スタートに戻った人が、その場で勝ち。だれも届かなければ、決まったターンで終わって、総資産の多い順。
//  ・角の3つは「できごと」のマス: カードを1枚引く。いくつかは、その日の本物の値動きで、中身が決まる。
//  ・値動きの早送り(screen124): 1ターンが、本物の1日。期間は、過去のどこかの、つづいた取引日(終わるまで、ひみつ)。毎ターン、株のマスの値段が、その日の本物の値動きで動く
//    (盤の上では、何倍かに大きくして効かせる)。買う値段・通行料・マスの価値・買い取りの値段は、その値段に合わせて上下する。
//    自分の番のはじめに、マスを「いまの価値」で売れる。「予想」を1つ置ける(どれかの銘柄が、上がるか下がるか。当たれば、動いた分だけコインをもらい、外れれば払う)。
//    先の日の値動きは、サーバーの中だけ(画面には、きょうまでの分しか渡さない)。データが無いときは、値動きなしで、これまでどおり遊べる。
//  ・エリア(1辺の4マス): 同じ人が3つ持つと「パワーアップ」(3マスとも通行料2倍)。2つに減ると、元にもどる。4つ全部で「制覇」(通行料3倍 + 持っている間、総資産にボーナス)。(screen125)
//  ・取引所(screen126): 8の字のまん中(スタート。1周に2度通る)と、上下の端。止まると、ニュースが1つ出て、そのあと、盤に出ている会社の株を売り買いできる(盤の中だけの株。本物の株ではない)。
//    株価は、その会社のマスの盤の値段(本物の値動きで上下)× マスの段(持ち主がつく・増資で上がる。手放されると下がる)× ニュース。ほかの人のマスの会社の株も買える(相乗り)。
//    分け前: 通行料が払われるたびに、その会社の株を持つ人に、銀行からコインが出る(1株につき、通行料の何%か。上限つき)。株は、総資産に数える。払えないときは、先に株を売る。
//  ・長さをえらべる(screen126): 30ターン(半年)・60(1年)・120(2年)・180(3年)。長さごとに、目標の総資産と、値動きの効かせ方がちがう(lengths)。
//  ・この版は、1人 対 CPU 3人。数字は、何千ゲームか回して決めた(docs/mainnet-phase1.md の screen126 の節)。

/**
 * 盤の決まり。corners: 株のマスでないマス(番号 → 種類。start・event・exchange)。areas: エリアごとの、マスの番号(無ければ、盤を4つに等分)。laps: 「スタートを通った」に数える番号(無ければ、0 だけ)。
 * town: エリアを「1社の町」にする(そのエリアのマスは、ぜんぶ同じ会社。会社は、持ちこんだカードから先にえらぶ)。slot: 町の中の、マスごとの大きさ(値段・通行料・価値・買い取りに掛ける。おくほど高い)。coins: はじめのコイン。goal: 目標の総資産。turns: いちばん長いときのターン数。
 * price・toll: 色(1〜5)ごとの、買う値段と通行料(1段め)。levelMul: 段(1〜3)ごとの通行料の倍率。upRate: 増資の値段(買う値段に掛ける)。
 * cardOff・cardLevel: カードがある銘柄の値引きと、はじめの段。areaMul: 同じエリアに持っているマスの数(1〜4)ごとの、通行料の倍率(3つでパワーアップ。2つに減ると、元にもどる)。
 * areaBonus: エリアの4マスを全部持っている(制覇している)間、総資産に足す分(エリア1つにつき。くずされると、消える)。
 * homeRate: 自分のマスに止まったときにもらうコイン(段だけで決まる通行料に掛ける)。sellRate: 払えないときに、マスを手放して入るコイン(価値に掛ける)。
 * takeMul: 買い取りの値段(マスの価値に掛ける)。takeArea: 持ち主がその町に持っているマスの数(1〜6)ごとに、買い取りの値段に掛ける倍率(そろえた町ほど、くずされにくい)。
 * stock.areaUp: 1人がその会社の町に持っているマスの数ごとに、株価に足す分。stock.off・offCap: 株主の割引(その会社のマスに止まったときの通行料。1株あたりと、上限)。pay: スタートを通るたびの給料(base + perLevel × レベル + 持っているマスの価値 × valueRate。maxLevel: 給料に効くレベルの頭打ち)。
 * dice・lastDice: 振るサイコロの数(ふつう・ひとりだけ最下位のとき)。cards: できごとカード(名前と、出やすさ)。
 * gift・collect・tide・feeRate・starMul: カードの数字。cpu: CPU の性格(keep: 手もとに残すコイン。buy: 買う割合。take: 買い取りに使う気)。
 * mkt: 値動きの早送り。amp: 盤の値段は、本物の値動きの何倍で動くか。dayMax: 1日に動く幅の上限(%)。floor・cap: 値段の下限と上限(はじめを 100 として)。
 *      bet: 予想が当たったときにもらう(外れたときに払う)コイン(本物の値動き 1% あたり)。betMax: 1日の上限。cpuCall: CPU が予想を置く割合。loop: 渡された期間がゲームより短いときに、同じ期間をくり返す
 * lengths: えらべる長さ(ターン数 → { goal: 目標の総資産, amp: 値動きを何倍で効かせるか })。無ければ、turns・goal・mkt.amp のまま。
 * stock: 取引所と株。rate: 株価(1株)は、マスの買う値段の何倍か。lvUp: マスの段(0〜3)ごとに、株価に足す割合。max: 1人が、1つの会社で持てる株の数。
 *        div・divCap: 分け前(通行料に掛ける。1株あたりと、全員ぶんを合わせた上限)。news: ニュース(名前と、出やすさ)。hot・cold: 話題・逆風のときに、株価に掛ける数。nfMin・nfMax: その積の下限と上限。
 *        gift: おまけの株の数。bonus: ボーナス(レベルに掛ける)。payout: みんなへの分け前(持っている株の価値に掛ける)。無ければ(null)、取引所なし
 * mini: 出来事マスのミニゲーム(screen130・131)。rate: 出来事マスに止まったとき、ミニゲームになる割合(残りは、カード)。kinds: 出す種類("pop" = 売り抜け。"wave" = 波のり。"bid" = 早押しせり。直前に出た種類は、つづけて出さない)。だれが止まっても、4人全員で勝負する。
 *       入口(あそぶ・カードを引く)と、ごほうびえらびは、えらぶまで進まない(サーバーは、時間で切らない)。readyMs: 「よーい」の長さ。graceMs: 押した時点の猶予(届いた時刻から、これだけ前を、押した時点にする)。
 *       pick1Ms・pick2Ms: ごほうびをえらぶ持ち時間(1位・2位。画面が数えて、切れたら「おまかせ」を送る)。tickMs: 画面が、様子を取りに来る間。tickPerMin: その回数の上限(1分。1つの接続元。同じ接続元から、4人が同時に遊べるくらい)。
 *       prize: 売り抜け・波のりのごほうび。first: 1位の株の数。second: 2位の株の数。lot: 1位は、空きマス1つもえらべる。コインは、動かさない(早押しせりだけは、買った人が、その値段を払う)。
 *       pop(売り抜け): 倍率 = 1 + a × 秒^k(max まで)。はじける時点 = t0 + span × 乱数^pow 秒(サーバーの中だけ)。tell: 本物の震えが起きる割合。lead: はじける何秒前から震えるか。
 *            fake: だましの震えが起きる割合(はじける時点が fakeMin 秒より後の回)。fakeFrom 秒〜(はじける時点 − fakeGap)秒のどこかで、fakeLen 秒。
 *            target・sell: CPU の、売る目安の倍率と、震えたときに売る割合(性格 nerve 0 慎重・1 ふつう・2 強気)。react・reactJit: 震えに反応するまでの秒と、そのゆらぎ。jit: 目安のゆらぎ。
 * ttlMs: 遊びかけのゲームを覚えておく時間。maxGames: 同時に覚えておくゲームの数。perMin: 1つの接続元が、1分に送れる操作の数。pawnPerMin: コマの絵の一覧を、1分に読める回数(本体のサーバーだけ)
 *       wave(波のり): 値段 = base + 3つの波(amp・per 秒)の足し算。len 秒。buyBy 秒までに買わなければ、その時点で買う。len 秒までに売らなければ、その時点で売る。差(売値 − 買値)の大きい順。差が 0 以下の人は、順位なし。
 *            波のずれと、途中で1回(shiftFrom〜shiftTo 秒)いちばん大きい波のずれを変える時点は、サーバーの中だけ。画面には、いまの back 秒前から ahead 秒先までの値段(dt 秒きざみ)だけを渡す。
 *            CPU は、その回の波の(いちばん高い値 − いちばん安い値)× skill(慎重・ふつう・強気)× (1 ± jit) に近い差になる、買う時点と売る時点を、先に決めておく。
 *       bid(早押しせり): 盤の株 n 株が、定価(いまの株価 × n)の from 倍から、stepMs ごとに step 倍ずつ、to 倍まで下がる。先に押した人が、その段の値段を盤のコインで払って、受け取る(コインが足りない間は、押せない)。だれも買わなければ、流れる。
 *            CPU の限度(これ以下なら買う。サーバーの中だけ)= 定価 × base(慎重・ふつう・強気)× (1 + その町のマス1つにつき town。townMax まで)× (1 ± noise)。手もとに残すコイン(keep)を引いた額まで。値段が限度以下になった段の、cpuAt(段の中の割合)の時点で買う(それより前に人が押せば、人が買える)。
 *            画面に渡すのは、買う気のゲージ = ((始まりの値段 − いまの値段) ÷ (始まりの値段 − 限度)) × gk ± gauge(段ごとにゆらぐ。0.04〜0.97)。cap: 定価の to 倍が、cap ×(目標 ÷ capGoal)をこえるときは、株数を減らす。
 */
export const BOARD = {
  squares: 44, corners: { 0: "start", 6: "event", 11: "exchange", 16: "event", 22: "start", 28: "event", 33: "exchange", 38: "event" }, laps: [0, 22],
  areas: [[1, 2, 3, 4, 5, 7], [8, 9, 10, 12, 13, 14], [15, 17, 18, 19, 20, 21], [23, 24, 25, 26, 27, 29], [30, 31, 32, 34, 35, 36], [37, 39, 40, 41, 42, 43]], town: true, slot: [0.8, 0.9, 1, 1, 1.1, 1.2], players: 4, turns: 30, hand: 5, coins: 1600, goal: 7000,
  lengths: { 30: { goal: 7000, amp: 3 }, 60: { goal: 19000, amp: 2.5 }, 120: { goal: 48000, amp: 2 }, 180: { goal: 80000, amp: 1.5 } },
  price: { 1: 100, 2: 120, 3: 150, 4: 180, 5: 220 }, toll: { 1: 70, 2: 95, 3: 130, 4: 175, 5: 230 }, levelMul: [0, 1, 2, 3.5], maxLevel: 3, upRate: 0.6,
  cardOff: 0.2, cardLevel: 2, areaMul: [1, 1, 1, 1.5, 2, 2, 3], areaBonus: 600, homeRate: 0.5, sellRate: 0.5, takeMul: 2.5, takeArea: [1, 1, 1.25, 1.5, 2, 2.5, 4],
  pay: { base: 200, perLevel: 90, valueRate: 0.1, maxLevel: 8 }, dice: 2, lastDice: 3,
  cards: [["again", 2], ["gift", 2], ["collect", 2], ["star", 3], ["tide", 2], ["sale", 1], ["fee", 1], ["nap", 1]],
  gift: 100, collect: 60, tide: 40, feeRate: 0.1, starMul: 2,
  cpu: { cpu1: { keep: 60, buy: 1, take: 1, call: 1, stock: 0.5, nerve: 2 }, cpu2: { keep: 260, buy: 1, take: 0.4, call: -1, stock: 0.3, nerve: 0 }, cpu3: { keep: 140, buy: 0.75, take: 0.7, call: 0, stock: 0.4, nerve: 1 } },
  stock: { rate: 0.2, lvUp: [0, 0.05, 0.12, 0.25], max: 999, div: 0.005, divCap: 0.3, news: [["hot", 3], ["cold", 2], ["gift", 2], ["bonus", 2], ["payout", 1]], hot: 1.15, cold: 0.9, nfMin: 0.7, nfMax: 1.6, gift: 3, bonus: 60, payout: 0.02, areaUp: [0, 0, 0.04, 0.08, 0.15, 0.22, 0.4], off: 0.03, offCap: 0.45 },
  mkt: { amp: 3, dayMax: 35, floor: 40, cap: 250, bet: 25, betMax: 200, cpuCall: 0.6, loop: true },
  mini: { rate: 0.5, kinds: ["pop", "wave", "bid"], readyMs: 1000, graceMs: 150, pick1Ms: 8000, pick2Ms: 5000, tickMs: 200, tickPerMin: 1200, prize: { first: 3, second: 1, lot: true },
    pop: { a: 0.045, k: 1.7, max: 3, t0: 2.5, span: 6.5, pow: 1.4, tell: 0.7, lead: 1.2, fake: 0.5, fakeMin: 3.4, fakeFrom: 1, fakeGap: 1.6, fakeLen: 0.5, react: 0.3, reactJit: 0.25, jit: 0.06, target: [1.3, 1.6, 2], sell: [0.8, 0.6, 0.3] },
    wave: { base: 100, amp: [26, 13, 6], per: [2.7, 1.05, 0.45], len: 10, buyBy: 5, dt: 0.06, back: 1.2, ahead: 0.3, shiftFrom: 3, shiftTo: 7, shiftLen: 0.5, skill: [0.42, 0.46, 0.5], jit: 0.4 },
    bid: { n: 3, from: 1.5, to: 0.5, step: 0.1, stepMs: 700, cpuAt: 0.5, base: [0.66, 0.76, 0.86], town: 0.05, townMax: 0.15, noise: 0.1, gk: 0.85, gauge: 0.12, cap: 400, capGoal: 7000 } },
  ttlMs: 3 * 3600e3, maxGames: 3000, perMin: 90, pawnPerMin: 30,
  // 通信対戦の部屋(screen134。本体のサーバーだけ)。codeLen: 合言葉の文字数。turnMs: 1つの番の持ち時間(過ぎたら、その番は、おまかせ)。miss: つづけて何回 時間切れになったら、るす番(CPU が代わる)にするか。
  // goneMs: 画面から、はなれたと見なすまでの時間(番が来たとき、これより長く画面が来ていなければ、すぐ るす番。持ち時間より長くして、少し目をはなしただけの人の番は、取り上げない)。max: 同時に覚えておく部屋の数。logKeep: 覚えておくできごとの数(遅れた画面は、いまの盤だけを受け取る)。
  // list: 観戦できる試合の一覧に出す数。eyeMs: 見ている人として数える時間。pollPerMin: 席の人が、1分に様子を見に来られる回数(ミニゲームの間は、0.2秒ごとに来る)。watchPerMin: 観戦の人(1つの接続元)が、1分に見に来られる回数。actPerMin: 部屋を作る・すわるなどの操作
  // ミニゲーム(通信対戦。screen136): readyMs: 「よーい」の長さ(みんなの画面に届くまでの分、ひとりのときより長い)。readyWaitMs: みんなの画面が入口まで来るのを待つ、いちばん長い時間。lagMs: 画面が来ている人と見なす間(この人たちの「用意できた」を待つ)。pickMs: もらうものを、えらばない人を待つ、いちばん長い時間(ふつうは、画面が 8秒・5秒で「おまかせ」を送る)
  room: { codeLen: 6, turnMs: 120e3, miss: 2, goneMs: 150e3, max: 300, ttlMs: 3 * 3600e3, logKeep: 600, behind: 150, list: 8, eyeMs: 15e3, eyes: 400, pollPerMin: 600, watchPerMin: 1500, actPerMin: 40, readyMs: 3000, readyWaitMs: 10e3, lagMs: 10e3, pickMs: 20e3 },
};
/** 前の盤(screen125 まで): 20マスの四角い盤。角は、スタート1 + できごと3。取引所と株は、無い。30ターンだけ。同じ決まりで動く(小さい盤として、テストでも使う) */
export const BOARD_CLASSIC = { ...BOARD, squares: 20, corners: { 0: "start", 5: "event", 10: "event", 15: "event" }, areas: null, town: false, slot: null, takeArea: null, mini: null, areaMul: [1, 1, 1, 2, 3], areaBonus: 500, coins: 1000, laps: null, lengths: null, stock: null, coins: 1000, goal: 6000, mkt: { amp: 3, dayMax: 35, floor: 40, cap: 250, bet: 25, betMax: 200, cpuCall: 0.6 }, pay: { base: 200, perLevel: 100, valueRate: 0.1 },
  cpu: { cpu1: { keep: 60, buy: 1, take: 1, call: 1 }, cpu2: { keep: 260, buy: 1, take: 0.4, call: -1 }, cpu3: { keep: 140, buy: 0.75, take: 0.7, call: 0 } } };
export class BoardError extends Error { constructor(message, status = 400) { super(message); this.status = status; this.explained = true; } }
const CPU_NAMES = ["cpu1", "cpu2", "cpu3"]; // 画面で、名前(CPU あお・みどり・もも)に直す

const shuffle = (list, rand) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const kOf = (v) => (Number.isInteger(v) && v >= 1 && v <= 5 ? v : 1);
/** 持ちこむカード: want(銘柄の ID の並び)のうち、いまの中身にあるものを hand 枚まで。足りない分は、貸しカード(中身から、でたらめに) */
function dealHand(rows, want, rand, C) {
  const by = new Map(rows.map((r) => [r.id, r])), hand = [];
  for (const id of Array.isArray(want) ? want : []) { const r = by.get(String(id)); if (r && !hand.some((h) => h.id === r.id)) hand.push({ id: r.id, symbol: r.symbol, k: kOf(r.k) }); if (hand.length >= C.hand) break; }
  for (const r of shuffle(rows, rand)) { if (hand.length >= Math.min(C.hand, rows.length)) break; if (!hand.some((h) => h.id === r.id)) hand.push({ id: r.id, symbol: r.symbol, k: kOf(r.k), loan: true }); }
  return hand;
}
/** エリアの番号: 道なりにつづく、株のマスのまとまり(44マスの盤は、areas に書いた6つの町。6マスずつ、ぜんぶ同じ会社。20マスの盤は、4つの辺)。株のマスでないところは、どのエリアでもない(-1) */
export const boardArea = (i, C = BOARD) => (C.corners[i] ? -1 : C.areas ? C.areas.findIndex((a) => a.includes(i)) : Math.floor(i / (C.squares / 4)));
/**
 * 新しいゲーム。rows: いまの中身(id・symbol・name・k(きょうの色)・ch24(24時間の値動き %)・img)。cards: 自分が持ちこむカードの、銘柄の ID(5枚まで)。rand(n): 0 以上 n 未満の整数。
 * 株のマスは36(小さい盤は16)。町の盤(town)では、1つの町が1社で、会社は、持ちこんだカードから先に、足りない分はでたらめにえらぶ(会社が6社より少ないときは、同じ会社の町が2つできる)。
 * win: 値動きの早送りに使う期間(sdk/stockdata.mjs の marketWindow の結果。{ from, to, days, ch: { ID: 日ごとの値動き % } })。無ければ、値動きなし。
 * マスの c24 は、きょうの24時間の値動き(色のもと)。ch は、盤の「きょう」の値動き(早送りの、その日の本物の値動き。値動きなしのときは c24 と同じ)。px は、盤の値段(はじめが 100)。line は、その移り変わり。
 * 返す state の intro は、はじめの日の値動きのできごと(サーバーが、始めた答えに付けて、1度だけ画面へ渡す)
 * mode: 長さ(ターン数。C.lengths にあるものだけ。無ければ、C.turns)。state の turns・goal・amp に、その長さの数字が入る
 * seats: 通信対戦(screen134)の席。席ごとに、人なら { name, cards }、CPU なら null。渡さなければ、0番が人(「you」)で、のこりは CPU。人の名前は、画面に出す名前(「@」で始める)。町になる会社は、人が持ちこんだカードから、席の順に1枚ずつ
 */
export function boardNew(rows, cards, rand, C = BOARD, win = null, mode = null, seats = null) {
  const list = (rows || []).filter((r) => r && r.id && r.symbol); if (!list.length) throw new BoardError("株のデータを取れていないため、いまは始められません。少し待ってから、もう一度お試しください。", 503);
  const hs = Array.isArray(seats) && seats.some(Boolean) ? Array.from({ length: C.players }, (_, i) => (seats[i] ? { name: String(seats[i].name || (i ? CPU_NAMES[i - 1] : "you")).slice(0, 24), cards: (Array.isArray(seats[i].cards) ? seats[i].cards : []).slice(0, 20).map(String) } : null)) : null; // 通信対戦: 人の席
  const mix = []; if (hs) for (let k = 0; k < 20; k++) for (const h of hs) if (h && h.cards[k] != null) mix.push(h.cards[k]);
  const want = hs ? mix : (Array.isArray(cards) ? cards : []).map(String), town = !!(C.town && C.areas), seats2 = new Map(); // seats2: マスの番号 → { r: 会社, m: 町の中の大きさ }
  let co = list; // 盤に出す会社
  if (town) {
    const by = new Map(list.map((r) => [r.id, r])); co = [];
    for (const id of want) { const r = by.get(id); if (r && !co.includes(r)) co.push(r); if (co.length >= C.areas.length) break; } // 持ちこんだカードの会社を、先に
    for (const r of shuffle(list, rand)) { if (co.length >= C.areas.length) break; if (!co.includes(r)) co.push(r); }
    for (const base = co.length; co.length < C.areas.length; ) co.push(co[co.length % base]); // 会社が足りないときは、同じ会社の町が2つ(順ぐりに)
    C.areas.forEach((cells, a) => cells.forEach((i, j) => seats2.set(i, { r: co[a], m: (C.slot || [])[j] ?? 1 })));
  } else {
    const n = C.squares - Object.keys(C.corners).length, pool = []; while (pool.length < n) pool.push(...shuffle(list, rand)); let si = 0;
    for (let i = 0; i < C.squares; i++) if (!C.corners[i]) seats2.set(i, { r: pool[si++], m: 1 });
  }
  const sq = Array.from({ length: C.squares }, (_, i) => { if (C.corners[i]) return { kind: C.corners[i] }; const { r, m } = seats2.get(i); const c24 = Number.isFinite(r.ch24) ? Math.round(r.ch24 * 100) / 100 : 0; return { kind: "stock", id: r.id, symbol: r.symbol, name: r.name || r.symbol, k: kOf(r.k), m, c24, ch: c24, px: 100, line: [100], img: r.img || null, area: boardArea(i, C), owner: -1, lv: 0 }; });
  const len = C.lengths && Object.hasOwn(C.lengths, String(mode)) ? C.lengths[String(mode)] : null, T = len ? Number(mode) : C.turns; // 決まりに無い長さ(おかしな文字も)は、ふつうの長さ
  const mk = (name, cpu, mine) => ({ name, cpu, coins: C.coins, pos: 0, lv: 1, hand: dealHand(co, mine, rand, C), nap: false, sale: false, reached: false, bet: null, sh: {} });
  const days = win && Array.isArray(win.days) && win.ch ? win.days.slice(0, T) : [];
  const st = { v: 4, seq: 0, turn: 1, turns: T, goal: len ? len.goal : C.goal, amp: len && len.amp ? len.amp : C.mkt.amp, mode: len ? T : null, nf: {}, cur: 0, wait: null, sq, players: hs ? hs.map((h, i) => mk(h ? h.name : i ? CPU_NAMES[i - 1] : "cpu0", !h, h ? h.cards : [])) : [mk("you", false, cards), ...CPU_NAMES.slice(0, C.players - 1).map((name) => mk(name, true, []))], star: null, over: false, bust: -1, win: -1, rank: null,
    mk: days.length ? { ...(C.mkt.loop && days.length < T ? { loop: true } : {}), days, ch: Object.fromEntries(Object.entries(win.ch).map(([id, v]) => [id, (Array.isArray(v) ? v : []).slice(0, T).map((x) => (Number.isFinite(x) ? x : 0))])) } : null, day: 0, intro: [] };
  tick(st, st.intro, C); // 1日めの値動き
  return st;
}
const pxf = (s) => (Number.isFinite(s.px) ? s.px : 100) / 100; // 盤の値段(はじめを 1 として)
const pm = (s) => (Number.isFinite(s.m) ? s.m : 1); // 町の中の、そのマスの大きさ(おくほど高い)
/**
 * 日を1つ進める(値動きの早送り): 株のマスの値段を、その日の本物の値動きで動かす(盤の上では amp 倍。1日の幅と、上下の限りつき)。同じ銘柄のマスは、同じように動く。
 * そのあと、置いてある「予想」を精算する: 向きが当たれば、動いた分 × bet のコインをもらう。外れれば、同じだけ払う(手もとのコインまで。予想では、倒産しない)
 */
function tick(st, ev, C) {
  if (!st.mk || (st.day >= st.mk.days.length && !st.mk.loop)) return;
  const d = st.day++ % st.mk.days.length, M = C.mkt; // 期間がゲームより短いとき(loop): 同じ期間を、はじめからくり返す
  for (const s of st.sq) { if (s.kind !== "stock") continue; const m = (st.mk.ch[s.id] || [])[d] || 0, step = Math.max(-M.dayMax, Math.min(M.dayMax, m * (st.amp ?? M.amp))); s.ch = m; s.px = Math.max(M.floor, Math.min(M.cap, Math.round(s.px * (1 + step / 100) * 10) / 10)); s.line.push(s.px); }
  ev.push({ t: "day", n: st.day, moves: st.sq.map((s, i) => (s.kind === "stock" ? [i, s.ch, s.px, s.owner >= 0 ? boardToll(st, i, C) : boardPrice(st, 0, i, C)] : null)).filter(Boolean) });
  st.players.forEach((p, pi) => {
    if (!p.bet || pi === st.bust) return; const s = st.sq[p.bet.sq], raw = Math.round(p.bet.dir * s.ch * M.bet), gain = Math.max(-Math.min(p.coins, M.betMax), Math.min(M.betMax, raw));
    p.coins += gain; ev.push({ t: "bet", p: pi, sq: p.bet.sq, dir: p.bet.dir, ch: s.ch, gain, coins: p.coins });
  });
}
const hasCard = (p, s) => p.hand.some((h) => h.id === s.id);
/** 買う値段(盤の値段に合わせて上下する。カードがあれば、値引き。「半額」のカードを持っていれば、さらに半分) */
export const boardPrice = (st, pi, i, C = BOARD) => { const s = st.sq[i], p = st.players[pi]; return Math.round(C.price[s.k] * pm(s) * pxf(s) * (hasCard(p, s) ? 1 - C.cardOff : 1) * (p.sale ? 0.5 : 1)); };
/** 増資の値段(1段ぶん) */
export const boardUpCost = (st, i, C = BOARD) => Math.round(C.price[st.sq[i].k] * pm(st.sq[i]) * C.upRate * pxf(st.sq[i]));
/** そのマスの持ち主が、同じエリアに持っているマスの数(持ち主がいなければ 0)。owner を渡すと、その人が持ったとして数える */
export const boardAreaCount = (st, i, owner = st.sq[i].owner) => (owner < 0 ? 0 : st.sq.filter((s, n) => s.kind === "stock" && s.area === st.sq[i].area && (n === i || s.owner === owner)).length);
/** 「きょうの主役」が効いているか */
const starOn = (st, s) => !!st.star && st.star.id === s.id && st.turn <= st.star.until;
/** 通行料(盤の値段・段・エリアに持っている数・「きょうの主役」で決まる)。lv を渡すと、その段での額。持ち主が「おやすみ」の間は 0 */
export const boardToll = (st, i, C = BOARD, lv = st.sq[i].lv) => { const s = st.sq[i]; if (s.owner >= 0 && st.players[s.owner].nap) return 0; return Math.round(C.toll[s.k] * pm(s) * pxf(s) * C.levelMul[Math.max(1, lv)] * C.areaMul[Math.max(1, boardAreaCount(st, i))] * (starOn(st, s) ? C.starMul : 1)); };
/** 自分のマスに止まったときにもらうコイン: 段だけで決まる通行料の半分 */
export const boardHome = (st, i, C = BOARD) => Math.round(C.toll[st.sq[i].k] * pm(st.sq[i]) * pxf(st.sq[i]) * C.levelMul[Math.max(1, st.sq[i].lv)] * C.homeRate);
/** マスの価値(総資産に数える分): いまの値段での、買う値段(値引き前)+ 増資した分。盤の値段が動くと、いっしょに上下する */
export const boardValue = (st, i, C = BOARD) => { const s = st.sq[i]; return s.kind === "stock" && s.owner >= 0 ? Math.round(C.price[s.k] * pm(s) * (1 + C.upRate * (s.lv - 1)) * pxf(s)) : 0; };
/** 買い取りの値段: マスの価値の何倍か。持ち主が、その町に持っているマスが多いほど高い(takeArea: 1つ・2つ・…・全部。screen129) */
export const boardTakeMul = (st, i, C = BOARD) => (C.takeArea && st.sq[i].owner >= 0 ? C.takeArea[Math.min(C.takeArea.length - 1, boardAreaCount(st, i))] || 1 : 1);
export const boardTake = (st, i, C = BOARD) => Math.round(boardValue(st, i, C) * C.takeMul * boardTakeMul(st, i, C));
const ownValue = (st, pi, C) => st.sq.reduce((a, s, i) => a + (s.kind === "stock" && s.owner === pi ? boardValue(st, i, C) : 0), 0);
/** その人が制覇しているエリア(そのエリアのマスを、全部持っているエリア)の番号 */
export const boardAreas = (st, pi) => [...new Set(st.sq.filter((s) => s.kind === "stock").map((s) => s.area))].filter((a) => st.sq.every((s) => s.kind !== "stock" || s.area !== a || s.owner === pi));
/** 制覇のボーナス: 制覇しているエリアの数 × areaBonus(持っている間だけ、総資産に数える) */
export const boardBonus = (st, pi, C = BOARD) => (C.areaBonus || 0) * boardAreas(st, pi).length;
const turnsOf = (st, C) => st.turns ?? C.turns, goalOf = (st, C) => st.goal ?? C.goal; // そのゲームの長さと目標(長さをえらべる盤では、ゲームごとにちがう)
/** 盤に出ている会社(銘柄の ID)。同じ銘柄のマスが2つあるときも、会社は1つ */
const coIds = (st) => [...new Set(st.sq.filter((s) => s.kind === "stock").map((s) => s.id))];
const coSq = (st, id) => st.sq.find((s) => s.kind === "stock" && s.id === id);
const setSh = (p, id, n) => { if (n > 0) p.sh[id] = n; else delete p.sh[id]; };
/** 株価(1株): マスの買う値段 × rate × 盤の値段(本物の値動きで上下)×(1 + そのマスの段の分 + 町をそろえた数の分)× ニュース。持ち主がつく・増資・町がそろうと上がり、手放されると下がる。盤に無い会社は 0 */
export const boardShare = (st, id, C = BOARD) => { const K = C.stock, list = K ? st.sq.filter((s) => s.kind === "stock" && s.id === id) : []; if (!list.length) return 0; const s = list[0], lv = list.reduce((a, x) => a + (K.lvUp[x.owner >= 0 ? Math.min(x.lv, K.lvUp.length - 1) : 0] || 0), 0);
  const top = K.areaUp ? list.reduce((m, x) => (x.owner < 0 ? m : Math.max(m, list.filter((y) => y.area === x.area && y.owner === x.owner).length)), 0) : 0, ar = K.areaUp ? K.areaUp[Math.min(K.areaUp.length - 1, top)] || 0 : 0; // 1人が、その会社の町に持っているマスの数(いちばん多い人)
  return Math.max(1, Math.round(C.price[s.k] * K.rate * pxf(s) * (1 + lv + ar) * ((st.nf && st.nf[id]) || 1))); };
/** 株主の割引: その会社の株を持っている人が、その会社のマス(ほかの人のもの)に止まったときの、通行料の割引(1株につき off、上限 offCap。screen129) */
export const boardOff = (st, pi, i, C = BOARD) => { const K = C.stock, s = st.sq[i]; if (!K || !K.off || s.kind !== "stock") return 0; return Math.round(Math.min(K.offCap ?? 1, (st.players[pi].sh[s.id] || 0) * K.off) * 1000) / 1000; };
/** その人が払う通行料(株主の割引のあと) */
export const boardTollFor = (st, pi, i, C = BOARD) => Math.round(boardToll(st, i, C) * (1 - boardOff(st, pi, i, C)));
/** 持っている株の価値(総資産に数える分) */
export const boardShares = (st, pi, C = BOARD) => (C.stock ? Object.entries(st.players[pi].sh || {}).reduce((a, [id, n]) => a + n * boardShare(st, id, C), 0) : 0);
/** 総資産: コイン + 持っているマスの価値 + 持っている株の価値 + 制覇のボーナス */
export const boardAssets = (st, pi, C = BOARD) => st.players[pi].coins + ownValue(st, pi, C) + boardShares(st, pi, C) + boardBonus(st, pi, C);
/** 給料や、レベルで増えるカードに使うレベル(長いゲームで、コインだけがふくらまないように、pay.maxLevel で頭打ち。無ければ、そのまま) */
const payLv = (p, C) => Math.min(p.lv, C.pay.maxLevel ?? Infinity);
/** スタートを通ったときの給料: 基本 + レベルの分(頭打ちあり)+ 持っているマスの価値の1割 */
export const boardPay = (st, pi, C = BOARD) => C.pay.base + C.pay.perLevel * payLv(st.players[pi], C) + Math.round(ownValue(st, pi, C) * C.pay.valueRate);
/** 順位: 目標に届いてスタートに戻った人が1位。あとは、総資産の多い順(同じなら、コインの多い人。それも同じなら、順番の早い人)。倒産した人は、いちばん下 */
export function boardRank(st, C = BOARD) {
  const key = (i) => (i === st.win ? -1 : i === st.bust ? 1 : 0);
  return st.players.map((p, i) => ({ p: i, assets: boardAssets(st, i, C), coins: p.coins })).sort((a, b) => key(a.p) - key(b.p) || b.assets - a.assets || b.coins - a.coins || a.p - b.p).map((x, n) => ({ ...x, rank: n + 1 }));
}
/** ひとりだけ最下位か(サイコロを3つ振れる)。1ターンめは、全員同じなので、だれも当たらない */
/** その一手で、スタートを通るか(止まるのも、通ったうち)。8の字の盤では、まん中のマスを、1周に2度通る(laps)。どちらも「スタートを通った」に数える */
const passes = (from, d, C) => { const at = C.laps || [0]; for (let k = 1; k <= d; k++) if (at.includes((from + k) % C.squares)) return true; return false; };
const isLast = (st, pi, C) => { const a = st.players.map((_, i) => boardAssets(st, i, C)), min = Math.min(...a); return a[pi] === min && a.filter((x) => x === min).length === 1; };
/** CPU が、サイコロをえらぶ: 買えるマス・自分のマス・スタート(目標に届いているとき)を好み、ほかの人のマスを避ける */
function cpuPick(st, pi, dice, C) {
  const p = st.players[pi], keep = C.cpu[p.name]?.keep ?? 120;
  const score = (d) => { const to = (p.pos + d) % C.squares, s = st.sq[to], lap = passes(p.pos, d, C); let v = lap ? (boardAssets(st, pi, C) + boardPay(st, pi, C) >= goalOf(st, C) ? 1000 : 3) : 0;
    if (s.kind !== "stock") return v + (C.stock && s.kind !== "event" ? 1.5 : 1); if (s.owner < 0) return v + (p.coins - boardPrice(st, pi, to, C) >= keep ? 3 + boardAreaCount(st, to, pi) : 0.5);
    if (s.owner === pi) return v + (s.lv < C.maxLevel ? 2 : 1) + boardHome(st, to, C) / 40;
    const toll = boardTollFor(st, pi, to, C), mine = boardAreaCount(st, to, pi), aim = mine >= 3 && p.coins - toll - boardTake(st, to, C) >= keep ? 2 * mine : 0; /* あと少しでパワーアップ・制覇のエリアは、通行料を払ってでも、買い取りに行く */ return v - toll / 30 + aim; };
  let best = 0; for (let i = 1; i < dice.length; i++) if (score(dice[i]) > score(dice[best])) best = i; return best;
}
/** 種明かし: 早送りに使った期間(遊んだ日まで)。おしまいのあとにだけ、画面へ渡す */
const reveal = (st) => (st.mk && st.day > 0 ? { from: st.mk.days[0], to: st.mk.days[Math.min(st.day, st.mk.days.length) - 1], days: st.day, ...(st.day > st.mk.days.length ? { loop: st.mk.days.length } : {}) } : null); // loop: 期間が足りなくて、くり返した(その期間の日数)
function finish(st, ev, C) { st.over = true; st.wait = null; st.rank = boardRank(st, C); ev.push({ t: "end", rank: st.rank, win: st.win, bust: st.bust, ...(st.mk ? { mkt: reveal(st) } : {}) }); }
/** 総資産が、はじめて目標に届いた人に、知らせを1回出す */
function reachCheck(st, ev, C) { st.players.forEach((p, i) => { if (!p.reached && i !== st.bust && boardAssets(st, i, C) >= goalOf(st, C)) { p.reached = true; ev.push({ t: "reach", p: i }); } }); }
/** 番を、つぎの人へ。4人が終わったら、ターンを進めて、日も1つ進める(値動きの早送り)。決まったターン数が終わったら、おしまい */
function next(st, ev, C) {
  reachCheck(st, ev, C); st.wait = null; st.cur = (st.cur + 1) % st.players.length;
  if (st.cur === 0) { st.turn++; if (st.turn > turnsOf(st, C)) { st.turn = turnsOf(st, C); return finish(st, ev, C); } ev.push({ t: "turn", n: st.turn }); tick(st, ev, C); }
}
/** そのマスと同じエリアの、持ち主がいるマスの、いまの通行料([番号, 額] の並び)。持ち主が変わると、エリアの倍率が変わるので、できごとに付けて画面に知らせる */
const areaTolls = (st, i, C) => st.sq.map((s, n) => (s.kind === "stock" && s.area === st.sq[i].area && s.owner >= 0 ? [n, boardToll(st, n, C)] : null)).filter(Boolean);
/** エリアを、ひとりで全部持ったか(持ったら、知らせを出す) */
const monoCheck = (st, pi, i, ev) => { if (boardAreaCount(st, i, pi) === st.sq.filter((s) => s.area === st.sq[i].area).length) ev.push({ t: "mono", p: pi, area: st.sq[i].area }); };
/** できごとに付ける、その会社のいまの株価(取引所のある盤だけ)。マスの持ち主や段が変わると、株価も変わる */
const spOf = (st, i, C) => (C.stock ? { sp: boardShare(st, st.sq[i].id, C) } : {});
function buy(st, pi, i, ev, C) { const p = st.players[pi], s = st.sq[i], cost = boardPrice(st, pi, i, C); p.coins -= cost; p.sale = false; s.owner = pi; s.lv = hasCard(p, s) ? C.cardLevel : 1; ev.push({ t: "buy", p: pi, sq: i, cost, lv: s.lv, n: boardAreaCount(st, i), coins: p.coins, at: areaTolls(st, i, C), ...spOf(st, i, C) }); monoCheck(st, pi, i, ev); }
function up(st, pi, i, ev, C) { const p = st.players[pi], s = st.sq[i], cost = boardUpCost(st, i, C); p.coins -= cost; s.lv++; ev.push({ t: "up", p: pi, sq: i, lv: s.lv, cost, coins: p.coins, at: areaTolls(st, i, C), ...spOf(st, i, C) }); }
function take(st, pi, i, ev, C) { const p = st.players[pi], s = st.sq[i], from = s.owner, o = st.players[from], cost = boardTake(st, i, C), was = boardAreaCount(st, i); p.coins -= cost; o.coins += cost; s.owner = pi; ev.push({ t: "take", p: pi, from, sq: i, cost, n: boardAreaCount(st, i), was, coins: p.coins, toCoins: o.coins, at: areaTolls(st, i, C), ...spOf(st, i, C) }); monoCheck(st, pi, i, ev); }
/** 足りないとき: 先に、株を売る(いまの株価で。株価の安い会社から、足りるまで) */
function sellShares(st, pi, need, ev, C) {
  if (!C.stock) return; const p = st.players[pi], mine = Object.entries(p.sh).map(([id, n]) => ({ id, n, px: boardShare(st, id, C) })).sort((a, b) => a.px - b.px || (a.id < b.id ? -1 : 1));
  for (const x of mine) { if (p.coins >= need) break; const n = Math.min(x.n, Math.ceil((need - p.coins) / x.px)), gain = n * x.px; p.coins += gain; setSh(p, x.id, x.n - n); ev.push({ t: "shsell", p: pi, id: x.id, symbol: coSq(st, x.id).symbol, n, gain, coins: p.coins }); }
}
/** 分け前: 通行料が払われたら、その会社の株を持っている人に、銀行からコインが出る(1株につき、通行料の div。全員ぶんを合わせて、通行料の divCap まで)。払った人も、持っていれば、もらえる */
function payDiv(st, i, amt, ev, C) {
  const K = C.stock; if (!K || !(amt > 0)) return; const id = st.sq[i].id, pays = [];
  const all = st.players.reduce((a, p, n) => a + (n === st.bust ? 0 : p.sh[id] || 0), 0), cut = all * K.div > K.divCap ? K.divCap / (all * K.div) : 1; // 合わせて、通行料の divCap まで(こえるときは、持っている数の割合で分ける)
  st.players.forEach((p, n) => { const k = p.sh[id] || 0; if (!k || n === st.bust) return; const gain = Math.round(amt * K.div * k * cut); if (gain > 0) { p.coins += gain; pays.push({ p: n, n: k, gain, coins: p.coins }); } });
  if (pays.length) ev.push({ t: "div", sq: i, id, amt, pays });
}
/** 取引所のニュースを1つ引いて、そのとおりにする。話題(hot)・逆風(cold): 早送りのときは、きょういちばん上がった(下がった)会社。値動きなしのときは、でたらめに1社。その会社の株価が、上がる(下がる)。
 *  おまけ(gift): 止まった人が、どれか1社の株をもらう。ボーナス(bonus): 止まった人が、コインをもらう。みんなに分け前(payout): 全員が、持っている株の価値の何%かをもらう */
function drawNews(st, pi, i, rand, ev, C) {
  const K = C.stock, p = st.players[pi], ids = coIds(st), total = K.news.reduce((a, c) => a + c[1], 0); let r = rand(total), kind = K.news[0][0]; for (const [name, w] of K.news) { if (r < w) { kind = name; break; } r -= w; }
  const e = { t: "news", p: pi, sq: i, kind }, any = () => ids[rand(ids.length)];
  if (kind === "hot" || kind === "cold") {
    const dir = kind === "hot" ? 1 : -1, first = ids.map((id) => coSq(st, id)).sort((a, b) => dir * (b.ch - a.ch) || (a.id < b.id ? -1 : 1))[0], lead = !!st.mk && dir * first.ch > 0, top = lead ? first : coSq(st, any()), was = boardShare(st, top.id, C);
    st.nf[top.id] = Math.max(K.nfMin, Math.min(K.nfMax, Math.round((st.nf[top.id] || 1) * (dir > 0 ? K.hot : K.cold) * 1000) / 1000)); Object.assign(e, { id: top.id, symbol: top.symbol, ch: top.ch, was, sp: boardShare(st, top.id, C), ...(lead ? { real: true } : {}) }); // real: その日の本物の値動きで、えらばれた
  } else if (kind === "gift") { const id = any(), have = p.sh[id] || 0, n = Math.max(0, Math.min(K.gift, K.max - have)); setSh(p, id, have + n); Object.assign(e, { id, symbol: coSq(st, id).symbol, n, sp: boardShare(st, id, C) }); }
  else if (kind === "bonus") { e.gain = K.bonus * payLv(p, C); p.coins += e.gain; }
  else if (kind === "payout") { e.pays = []; st.players.forEach((o, n) => { if (n === st.bust) return; const gain = Math.round(boardShares(st, n, C) * K.payout); if (gain > 0) { o.coins += gain; e.pays.push({ p: n, gain, coins: o.coins }); } }); }
  e.coins = p.coins; ev.push(e);
}
/** CPU が、取引所で売り買いする: 手もとが少なければ、株を売る。余っていれば、1社を買い足す(自分のマスの会社(増資の余地があるほど)・きょうの値動き(性格: 流れに乗る・逆を行く)・気まぐれで、えらぶ) */
function cpuTrade(st, pi, i, rand, ev, C) {
  const K = C.stock, p = st.players[pi], me = C.cpu[p.name] || {}, keep = me.keep ?? 120, list = []; let net = 0;
  if (p.coins < keep) { const mine = Object.entries(p.sh).map(([id, n]) => ({ id, n, px: boardShare(st, id, C) })).sort((a, b) => a.px - b.px || (a.id < b.id ? -1 : 1)); for (const x of mine) { if (p.coins >= keep) break; const n = Math.min(x.n, Math.ceil((keep - p.coins) / x.px)); p.coins += n * x.px; net += n * x.px; setSh(p, x.id, x.n - n); list.push([x.id, -n, x.px]); } }
  else {
    const budget = Math.floor((p.coins - keep) * (me.stock ?? 0.4));
    const best = coIds(st).map((id) => { const own = st.sq.filter((x) => x.kind === "stock" && x.id === id && x.owner === pi); return { id, px: boardShare(st, id, C), score: own.reduce((a, x) => a + 2 + (C.maxLevel - x.lv), 0) + ((me.call || 0) * coSq(st, id).ch) / 4 + rand(100) / 100 }; })
      .filter((x) => x.px <= budget && (p.sh[x.id] || 0) < K.max).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))[0];
    if (best) { const n = Math.min(K.max - (p.sh[best.id] || 0), Math.floor(budget / best.px)); p.coins -= n * best.px; net -= n * best.px; setSh(p, best.id, (p.sh[best.id] || 0) + n); list.push([best.id, n, best.px]); }
  }
  ev.push({ t: "trade", p: pi, sq: i, list, net, coins: p.coins });
}
/** 人が、取引所で売り買いする。orders: [[銘柄の ID, 株数(買うときはプラス・売るときはマイナス)], …]。値段は、いまの株価。読めない・足りない・持っていない株を売る、のときは、何も変えないで断る */
function trade(st, pi, i, orders, ev, C) {
  const K = C.stock, p = st.players[pi], ids = coIds(st), seen = new Set(), list = [];
  if (!Array.isArray(orders) || orders.length > ids.length) throw new BoardError("売り買いの中身を、読めません。");
  for (const o of orders) {
    const id = String(Array.isArray(o) ? o[0] : ""), n = Number(Array.isArray(o) ? o[1] : NaN), have = p.sh[id] || 0;
    if (!ids.includes(id) || seen.has(id) || !Number.isInteger(n) || n === 0) throw new BoardError("売り買いの中身を、読めません。"); seen.add(id);
    if (have + n < 0) throw new BoardError("持っている数より多くは、売れません。"); if (have + n > K.max) throw new BoardError("1つの会社で持てる株の数を、こえています。");
    list.push([id, n, boardShare(st, id, C)]);
  }
  const net = -list.reduce((a, [, n, px]) => a + n * px, 0); if (p.coins + net < 0) throw new BoardError("コインが足りません。");
  for (const [id, n] of list) setSh(p, id, (p.sh[id] || 0) + n); p.coins += net; ev.push({ t: "trade", p: pi, sq: i, list, net, coins: p.coins });
}
/** 取引所に止まった: ニュースが1つ出て、そのあと、株を売り買いできる(人は、決めるまで待つ。CPU は、その場で決める) */
function exchange(st, pi, i, rand, ev, C) {
  const p = st.players[pi]; drawNews(st, pi, i, rand, ev, C);
  if (!p.cpu) { st.wait = { type: "trade", sq: i }; return; }
  cpuTrade(st, pi, i, rand, ev, C); return next(st, ev, C);
}
/** 通行料に足りないとき: 自分のマスを、価値の小さい順に、価値の半分で手放す(足りるまで)。手放したマスは、だれのものでもなくなる */
function sellFor(st, pi, need, ev, C) {
  const p = st.players[pi], mine = st.sq.map((s, i) => ({ s, i, v: boardValue(st, i, C) })).filter((x) => x.s.kind === "stock" && x.s.owner === pi).sort((a, b) => a.v - b.v || a.i - b.i);
  for (const x of mine) { if (p.coins >= need) break; const gain = Math.floor(x.v * C.sellRate), was = boardAreaCount(st, x.i); p.coins += gain; x.s.owner = -1; x.s.lv = 0; ev.push({ t: "sell", p: pi, sq: x.i, gain, was, coins: p.coins, at: areaTolls(st, x.i, C), ...spOf(st, x.i, C) }); }
}
/** CPU が、ほかの人のマスを買い取るか: エリアの数が増える・相手の3つ以上をくずせる、で、手もとのコインが残るとき */
function cpuTake(st, pi, i, rand, C) {
  const p = st.players[pi], me = C.cpu[p.name] || { keep: 120, take: 0.5 }, cost = boardTake(st, i, C); if (p.coins - cost < me.keep) return false;
  const mine = boardAreaCount(st, i, pi), theirs = boardAreaCount(st, i); return (mine >= 3 || theirs >= 3 || (mine >= 2 && theirs >= 2)) && rand(100) < me.take * 100;
}
/** できごとカードを1枚引いて、そのとおりにする。「もう1回」のときは true を返す(つづけて、サイコロを振る) */
function drawCard(st, pi, i, rand, ev, C) {
  const p = st.players[pi], total = C.cards.reduce((a, c) => a + c[1], 0); let r = rand(total), card = C.cards[0][0]; for (const [name, w] of C.cards) { if (r < w) { card = name; break; } r -= w; }
  const e = { t: "card", p: pi, sq: i, card };
  if (card === "gift") { e.gain = C.gift * payLv(p, C); p.coins += e.gain; }
  else if (card === "collect") { e.from = []; e.gain = 0; st.players.forEach((o, n) => { if (n === pi) return; const amt = Math.min(C.collect, o.coins); o.coins -= amt; e.gain += amt; e.from.push({ p: n, amt, coins: o.coins }); }); p.coins += e.gain; }
  else if (card === "star") { const top = st.sq.filter((s) => s.kind === "stock").sort((a, b) => (st.mk ? 0 : b.k - a.k) || Math.abs(b.ch) - Math.abs(a.ch) || b.k - a.k || (a.id < b.id ? -1 : 1))[0]; /* 早送りのときは、盤の「きょう」いちばん動いた銘柄 */ st.star = { id: top.id, until: st.turn + 1 }; Object.assign(e, { id: top.id, symbol: top.symbol, ch: top.ch, mul: C.starMul, until: st.star.until }); }
  else if (card === "tide") { e.n = st.sq.filter((s) => s.kind === "stock" && s.owner === pi && s.ch > 0).length; e.gain = C.tide * Math.max(1, e.n); p.coins += e.gain; }
  else if (card === "sale") p.sale = true;
  else if (card === "fee") { e.amt = Math.round(p.coins * C.feeRate); p.coins -= e.amt; }
  else if (card === "nap") p.nap = true;
  e.coins = p.coins; ev.push(e); return card === "again";
}
/** サイコロの目だけ進んで、止まったマスのことをする。人がえらぶこと(買う・増資・買い取り)があれば、wait に入れて止まる */
function move(st, pi, d, rand, ev, C) {
  const p = st.players[pi], from = p.pos, lap = passes(from, d, C); p.pos = (from + d) % C.squares;
  ev.push({ t: "move", p: pi, from, to: p.pos, d });
  if (lap) { // スタートを通った: 給料をもらって、レベルが上がる。総資産が目標に届いていれば、その場で勝ち
    const pay = boardPay(st, pi, C); p.coins += pay; p.lv++; ev.push({ t: "lap", p: pi, pay, lv: p.lv, coins: p.coins });
    if (boardAssets(st, pi, C) >= goalOf(st, C)) { st.win = pi; p.reached = true; ev.push({ t: "goal", p: pi }); return finish(st, ev, C); }
  }
  const i = p.pos, s = st.sq[i];
  if (s.kind === "start" || s.kind === "exchange") { if (C.stock) return exchange(st, pi, i, rand, ev, C); ev.push({ t: "rest", p: pi, sq: i }); return next(st, ev, C); } // 取引所(スタートも): ニュースと、株の売り買い。取引所の無い盤では、ひと休み
  if (s.kind === "event") { if (miniStart(st, pi, rand, ev, C)) return; if (drawCard(st, pi, i, rand, ev, C)) return roll(st, pi, rand, ev, C); return next(st, ev, C); } // ミニゲームが始まったら、待ち(st.wait.type === "mini")
  if (s.owner < 0) {
    const cost = boardPrice(st, pi, i, C);
    if (p.coins < cost) { ev.push({ t: "short", p: pi, sq: i }); return next(st, ev, C); }
    if (!p.cpu) { st.wait = { type: "buy", sq: i, cost, off: hasCard(p, s), sale: p.sale, lv: hasCard(p, s) ? C.cardLevel : 1 }; return; }
    const me = C.cpu[p.name] || { keep: 120, buy: 1 };
    if (p.coins - cost >= me.keep && rand(100) < me.buy * 100) buy(st, pi, i, ev, C); else ev.push({ t: "pass", p: pi, sq: i });
    return next(st, ev, C);
  }
  if (s.owner === pi) { // 自分のマス: コインをもらう。そのうえで、増資できる
    const gain = boardHome(st, i, C); p.coins += gain; ev.push({ t: "home", p: pi, sq: i, gain, coins: p.coins });
    const cost = boardUpCost(st, i, C), can = s.lv < C.maxLevel && p.coins >= cost;
    if (can && !p.cpu) { st.wait = { type: "up", sq: i, cost, lv: s.lv + 1 }; return; }
    if (can && p.coins - cost >= (C.cpu[p.name]?.keep ?? 120)) up(st, pi, i, ev, C);
    return next(st, ev, C);
  }
  const base = boardToll(st, i, C), off = boardOff(st, pi, i, C), full = Math.round(base * (1 - off)), o = st.players[s.owner]; // 株主は、持ち株の分だけ安い
  if (full <= 0) { ev.push({ t: "free", p: pi, to: s.owner, sq: i }); } // 持ち主が「おやすみ」: 払わなくてよい
  else {
    if (p.coins < full) sellShares(st, pi, full, ev, C); if (p.coins < full) sellFor(st, pi, full, ev, C); // 足りないときは、先に株を売る。それでも足りなければ、自分のマスを手放して払う
    const amt = Math.min(p.coins, full); p.coins -= amt; o.coins += amt; // 手放しても足りないときは、あるだけ払って、倒産(コインは、0 より下にならない)
    ev.push({ t: "toll", p: pi, to: s.owner, sq: i, amt, full, ...(off > 0 ? { base, off } : {}), area: boardAreaCount(st, i), star: starOn(st, s), coins: p.coins, toCoins: o.coins });
    if (amt < full) { st.bust = pi; p.bet = null; ev.push({ t: "bust", p: pi }); return finish(st, ev, C); }
    payDiv(st, i, amt, ev, C);
  }
  const cost = boardTake(st, i, C); // 払ったあと: 割高な値段で、買い取れる
  if (p.coins >= cost) { if (!p.cpu) { st.wait = { type: "take", sq: i, cost, from: s.owner }; return; } if (cpuTake(st, pi, i, rand, C)) take(st, pi, i, ev, C); }
  return next(st, ev, C);
}
/* ---- 出来事マスのミニゲーム(screen130)。だれが止まっても、4人全員で勝負する。順位でごほうび(1位: 空きマス1つか、盤の株。2位: 盤の株)。コインは、動かさない。
 *      時計は、サーバーが持つ(boardAct に渡す now)。答えになるもの(はじける時点・震えの予定・CPU がいつ売るか)は st.mini に置き、画面に渡す形(boardView)には入れない。 ---- */
const r3 = (x) => Math.round(x * 1000) / 1000, ge = (a, b) => a + 1e-9 >= b; // ge: 「a は b 以上」(小数の、ごく小さなずれで、1つ前に倒れないように)
/** 売り抜けの倍率(始まってから t 秒)と、その倍率になる秒 */
export const popMul = (t, P = BOARD.mini.pop) => Math.min(P.max, Math.round((1 + P.a * Math.pow(Math.max(0, t), P.k)) * 100) / 100);
const popAt = (m, P) => Math.pow(Math.max(0, m - 1) / P.a, 1 / P.k);
/** 出来事マスに止まった: 決まった割合で、ミニゲームにする(入口の待ちを作る)。直前に出た種類は、出さない(ほかに種類があるとき)。早押しせりは、売り物を決められるときだけ */
function miniStart(st, pi, rand, ev, C) {
  const M = C.mini; if (!M || !C.stock || !M.kinds || !M.kinds.length || rand(1000) >= M.rate * 1000) return false;
  const other = M.kinds.filter((k) => k !== st.miniLast), list = (other.length ? other : M.kinds).slice(), human = !st.players[pi].cpu; let kind = null, item = null;
  while (list.length && !kind) { const k = list.splice(rand(list.length), 1)[0]; if (k !== "bid") kind = k; else if ((item = bidItem(st, rand, C))) kind = k; }
  if (!kind) return false; // 出せる種類が無い: カード
  st.wait = { type: "mini", kind, phase: "entry", by: pi, ...(human ? { card: true } : {}), ...(item ? { item } : {}) }; // 人が止まったときは、カードもえらべる。CPU が止まったときは、かならず遊ぶ。えらぶまで、ゲームは進まない(時計は、まだ動かない)
  ev.push({ t: "mini", ph: "in", kind, by: pi }); return true;
}
/** ミニゲームをやめて、これまでどおりカードを引く(「カードを引く」・途中でスイッチを切ったとき) */
function miniCancel(st, rand, ev, C) {
  const pi = st.wait.by, i = st.players[pi].pos; st.wait = null; st.mini = null; ev.push({ t: "mini", ph: "skip", by: pi });
  if (drawCard(st, pi, i, rand, ev, C)) return roll(st, pi, rand, ev, C); return next(st, ev, C);
}
/** 売り抜けの筋書き(始まるときに、サーバーが決める): はじける時点 T・本物の震え・だましの震え・CPU がいつ売るか(売る前にはじけるなら null) */
function popPlan(st, rand, C) {
  const P = C.mini.pop, u = () => rand(10000) / 10000, T = P.t0 + P.span * Math.pow(u(), P.pow);
  const tell = u() < P.tell ? [Math.max(0, T - P.lead), T] : null;
  const fakeOn = T > P.fakeMin && u() < P.fake, fa = P.fakeFrom + u() * Math.max(0, T - P.fakeGap - P.fakeFrom), fake = fakeOn ? [fa, fa + P.fakeLen] : null;
  const cpu = {}; st.players.forEach((p, i) => { if (!p.cpu) return; const nv = Math.min(P.target.length - 1, Math.max(0, C.cpu[p.name]?.nerve ?? 1)); let at = popAt(Math.max(1.01, P.target[nv] + (u() * 2 - 1) * P.jit), P);
    for (const w of [fake, tell].filter(Boolean).sort((a, b) => a[0] - b[0])) { const sells = u() < P.sell[nv]; const re = w[0] + P.react + u() * (P.reactJit || 0); if (sells && re < at) { at = re; break; } } // 震えたら、決まった割合で、すぐ売る
    cpu[i] = at < T ? r3(at) : null; });
  return { T: r3(T), tell: tell && tell.map(r3), fake: fake && fake.map(r3), cpu };
}
const nerveOf = (p, C, n) => Math.min(n - 1, Math.max(0, C.cpu[p.name]?.nerve ?? 1));
/** 波のりの値段(始まってから t 秒)。3つの波の足し算。途中で1回、いちばん大きい波のずれを、なめらかに変える(先を読めないように) */
const wavePx = (G, t, W) => { const k = Math.min(1, Math.max(0, (t - G.tc) / W.shiftLen)), sm = k * k * (3 - 2 * k); return Math.round(W.base + W.amp.reduce((a, A, i) => a + A * Math.sin((2 * Math.PI * t) / W.per[i] + G.phi[i] + (i ? 0 : G.dph * sm)), 0)); };
/** 押した時点の値段(画面と同じきざみに、そろえる) */
const waveAt = (G, t, W) => wavePx(G, Math.round(Math.min(W.len, Math.max(0, t)) / W.dt) * W.dt, W);
/** 波のりの筋書き(始まるときに、サーバーが決める): 波のずれ・ずれを変える時点・CPU が買う時点と売る時点 */
function wavePlan(st, rand, C) {
  const W = C.mini.wave, u = () => rand(10000) / 10000, G = { phi: [u(), u(), u()].map((x) => r3(x * 2 * Math.PI)), tc: r3(W.shiftFrom + u() * (W.shiftTo - W.shiftFrom)), dph: r3((0.4 + 0.6 * u()) * Math.PI * (u() < 0.5 ? -1 : 1)), hum: {}, cpu: {} }; // hum: 人ごとの、買った時点・売った時点(席の番号 → { b, s })
  const N = Math.round(W.len / W.dt), S = Array.from({ length: N + 1 }, (_, n) => wavePx(G, n * W.dt, W)), range = Math.max(...S) - Math.min(...S), nb = Math.floor(W.buyBy / W.dt), gap = Math.ceil(0.3 / W.dt);
  st.players.forEach((p, i) => { if (!p.cpu) { G.hum[i] = { b: null, s: null }; return; } const want = range * W.skill[nerveOf(p, C, W.skill.length)] * (1 + (u() * 2 - 1) * W.jit); let best = null;
    for (let b = gap; b <= nb; b++) for (let e = b + gap; e <= N; e++) { const d = Math.abs(S[e] - S[b] - want); if (!best || d < best.d) best = { d, b, e }; } // ねらう差に、いちばん近い買い時と売り時
    G.cpu[i] = { b: r3(best.b * W.dt), s: r3(Math.min(W.len, best.e * W.dt)) }; });
  return G;
}
/** 波のり: いま(e 秒)までに、だれが、いつ買って、いつ売ったか(まだなら null)。人は、押さなければ、buyBy 秒で買い、len 秒で売る(猶予がすぎてから、そう扱う。fin: 終わりの集計では、猶予なし) */
const waveBS = (st, e, C, fin) => { const W = C.mini.wave, G = st.mini, g = fin ? 0 : C.mini.graceMs / 1000;
  return st.players.map((p, i) => { if (G.bot[i]) { const c = G.cpu[i]; return { b: ge(e, c.b) ? c.b : null, s: ge(e, c.s) ? c.s : null }; }
    const m = G.hum[i], b = m.b ?? (ge(e, W.buyBy + g) ? W.buyBy : null); return { b, s: b == null ? null : m.s ?? (ge(e, W.len + g) ? W.len : null) }; }); };
/** 早押しせりの段の数と、その段の値段 */
const bidSteps = (B) => Math.round((B.from - B.to) / B.step) + 1, bidPx = (list, k, B) => Math.round(list * (B.from - B.step * k));
/** 早押しせりの売り物(入口を出すときに決める): 会社(だれかが、その町にマスを持つ会社から。無ければ、どれか)・株数・定価。4人とも、いちばん下の値段を払えないなら、出さない(null) */
function bidItem(st, rand, C) {
  const B = C.mini.bid, ids = coIds(st), hot = ids.filter((id) => st.sq.some((s) => s.kind === "stock" && s.id === id && s.owner >= 0)), from = hot.length ? hot : ids, id = from[rand(from.length)], sp = boardShare(st, id, C), cap = B.cap * (goalOf(st, C) / B.capGoal);
  let n = B.n; while (n > 1 && sp * n * B.to > cap) n--; const list = Math.round(sp * n); // 得の上限: 定価の to 倍が上限をこえるときは、株数を減らす
  return st.players.some((p) => p.coins >= bidPx(list, bidSteps(B) - 1, B)) ? { id, symbol: coSq(st, id).symbol, n, list } : null;
}
/** 早押しせりの筋書き(始まるときに、サーバーが決める): CPU の限度・買う CPU と、その段と時点・段ごとのゲージのゆらぎ */
function bidPlan(st, rand, C, it) {
  const B = C.mini.bid, u = () => rand(10000) / 10000, K = bidSteps(B), lim = {}; let win = null;
  st.players.forEach((p, i) => { if (!p.cpu) return; const own = st.sq.filter((s) => s.kind === "stock" && s.id === it.id && s.owner === i).length, room = (p.sh[it.id] || 0) + it.n <= C.stock.max;
    lim[i] = room ? Math.round(Math.min(it.list * B.base[nerveOf(p, C, B.base.length)] * (1 + Math.min(B.townMax, B.town * own)) * (1 + (u() * 2 - 1) * B.noise), p.coins - (C.cpu[p.name]?.keep ?? 120))) : 0;
    if (win == null || lim[i] > lim[win]) win = i; }); // 並んだら、限度の高いほう
  let kc = -1; if (win != null) for (let k = 0; k < K && kc < 0; k++) if (bidPx(it.list, k, B) <= lim[win]) kc = k;
  return { ...it, K, lim, win: kc >= 0 ? win : null, kc, tc: kc >= 0 ? r3(((kc + B.cpuAt) * B.stepMs) / 1000) : null, nz: Array.from({ length: K }, () => st.players.map(() => r3((u() * 2 - 1) * B.gauge))), me: null };
}
/** 「あそぶ」: 筋書きを決めて、「よーい」のあとに始める */
function miniGo(st, rand, ev, C) {
  const w = st.wait, M = C.mini, t0 = st.now + M.readyMs, plan = w.kind === "wave" ? wavePlan(st, rand, C) : w.kind === "bid" ? bidPlan(st, rand, C, w.item) : { ...popPlan(st, rand, C), sold: {} };
  st.mini = { kind: w.kind, by: w.by, t0, bot: st.players.map((p) => !!p.cpu), ...plan }; st.wait = { type: "mini", kind: w.kind, phase: "run", by: w.by, t0, // bot: 始まった時に CPU だった席(筋書きを持つ)。通信対戦で、途中で るす番になっても、その回は、そのまま
    ...(w.item ? { item: w.item } : {}) }; ev.push({ t: "mini", ph: "go", kind: w.kind, by: w.by, t0 });
}
/** いま(始まってから e 秒)、だれが売ったか(売った時点の秒。まだなら null) */
const popSold = (st, e) => st.players.map((p, i) => { const at = st.mini.bot[i] ? st.mini.cpu[i] : st.mini.sold[i]; return at != null && at <= e ? at : null; });
/** ごほうびを渡す。c: { sq }(空きマス。1段で、その人のものになる)か { id }(その会社の株) */
function miniGive(st, pi, place, c, ev, C) {
  const M = C.mini, p = st.players[pi];
  if (c.sq != null) { const s = st.sq[c.sq]; s.owner = pi; s.lv = 1; ev.push({ t: "prize", p: pi, place, sq: c.sq, lv: 1, n: boardAreaCount(st, c.sq), at: areaTolls(st, c.sq, C), ...spOf(st, c.sq, C) }); monoCheck(st, pi, c.sq, ev); return; }
  const have = p.sh[c.id] || 0, n = Math.max(0, Math.min(place === 1 ? M.prize.first : M.prize.second, C.stock.max - have)); setSh(p, c.id, have + n); ev.push({ t: "prize", p: pi, place, id: c.id, symbol: coSq(st, c.id).symbol, n, sp: boardShare(st, c.id, C) });
}
/** えらばなかったとき(CPU・時間切れ): 1位は、自分がマスを持つ町の空きマス(その町に多く持つ順。並べば、大きいマス)。無ければ、株(自分がマスを持つ会社。無ければ、いちばん株価の高い会社) */
export function miniAuto(st, pi, place, C = BOARD) {
  const mine = (a) => st.sq.filter((s) => s.kind === "stock" && s.area === a && s.owner === pi).length;
  if (place === 1 && C.mini.prize.lot) { const free = st.sq.map((s, i) => ({ s, i })).filter((x) => x.s.kind === "stock" && x.s.owner < 0 && mine(x.s.area) > 0).sort((a, b) => mine(b.s.area) - mine(a.s.area) || pm(b.s) - pm(a.s) || a.i - b.i); if (free.length) return { sq: free[0].i }; }
  const co = coIds(st).map((id) => ({ id, n: st.sq.filter((s) => s.kind === "stock" && s.id === id && s.owner === pi).length, px: boardShare(st, id, C) })).sort((a, b) => b.n - a.n || b.px - a.px || (a.id < b.id ? -1 : 1));
  return { id: co[0].id };
}
/** ごほうびを、順位の順に渡していく(place から)。人の番が来たら、えらぶのを待つ。全部すんだら、止まった人の番を終える */
function miniPrizes(st, place, ev, C) {
  const G = st.mini, M = C.mini;
  for (let k = place; k <= 2; k++) { const pi = G.order[k - 1]; if (pi == null) break;
    if (st.players[pi].cpu) { miniGive(st, pi, k, miniAuto(st, pi, k, C), ev, C); continue; }
    const lots = k === 1 && M.prize.lot ? st.sq.map((s, i) => (s.kind === "stock" && s.owner < 0 ? i : -1)).filter((i) => i >= 0) : [];
    st.wait = { type: "mini", kind: G.kind, phase: "pick", by: G.by, who: pi, place: k, n: k === 1 ? M.prize.first : M.prize.second, lots, ...(G.popM != null ? { pop: G.popM } : {}), res: G.res, order: G.order }; return; } // えらぶまで、進まない(時間切れは、画面が「おまかせ」を送る)
  st.miniLast = G.kind; st.mini = null; st.wait = null; next(st, ev, C);
}
/** ミニゲームが終わった。売り抜け・波のり: 順位を決めて(並んだら、止まった人 → 人 → 席の順)、ごほうびへ。早押しせり: 買った人が、その値段を払って、株を受け取る */
function miniEnd(st, ev, C) {
  const G = st.mini, M = C.mini, first = (i) => (i === G.by ? 0 : 1) * 10 + (st.players[i].cpu ? 1 : 0) * 5 + i * 0.1, rank = (score) => score.map((v, i) => ({ v, i })).filter((x) => x.v != null).sort((a, b) => b.v - a.v || first(a.i) - first(b.i)).map((x) => x.i);
  if (G.kind === "bid") { const B = M.bid, w = G.me ? { p: G.me.p, k: G.me.k } : G.win != null ? { p: G.win, k: G.kc } : null; // 人が先に押していれば、その人(G.me)。そうでなければ、買う CPU
    if (w) { const p = st.players[w.p], have = p.sh[G.id] || 0; w.px = bidPx(G.list, w.k, B); w.n = Math.max(0, Math.min(G.n, C.stock.max - have)); p.coins -= w.px; setSh(p, G.id, have + w.n); w.coins = p.coins; }
    ev.push({ t: "mini", ph: "end", kind: G.kind, by: G.by, id: G.id, symbol: G.symbol, n: G.n, list: G.list, win: w }); st.miniLast = G.kind; st.mini = null; st.wait = null; return next(st, ev, C); }
  if (G.kind === "wave") { const W = M.wave; G.res = waveBS(st, Infinity, C, true).map((x) => { const b = waveAt(G, x.b, W), e = waveAt(G, x.s, W); return { b, s: e, d: e - b }; }); G.order = rank(G.res.map((x) => (x.d > 0 ? x.d : null))); // 差が 0 以下の人は、順位なし
    ev.push({ t: "mini", ph: "end", kind: G.kind, by: G.by, res: G.res, order: G.order }); return miniPrizes(st, 1, ev, C); }
  const P = M.pop, at = popSold(st, G.T); G.res = at.map((t) => (t == null ? null : popMul(t, P))); G.popM = popMul(G.T, P); G.order = rank(at); // 売り抜け: 売った倍率の高い順。はじけた人は、順位なし
  ev.push({ t: "mini", ph: "end", kind: G.kind, by: G.by, pop: G.popM, res: G.res, order: G.order }); miniPrizes(st, 1, ev, C);
}
/**
 * ミニゲームの途中の操作。action: { a: "mini", m: "play" | "card" | "tick" | "sell" | "buy" | "lot"(sq) | "shares"(co = 会社の ID) | "auto" }。会社は co で受ける(id は、窓口でゲームの番号に使っている)。何も変わらなかったとき(様子を見に来ただけ)は、true を返す。
 * who: 押した人の席(通信対戦。screen136)。渡さなければ、ただ1人の人(ひとりで遊ぶとき)。売る・買うは、その人の分だけが変わる。もらうものをえらべるのは、その順位の人だけ
 */
function miniAct(st, action, rand, ev, C, who) {
  const w = st.wait, M = C.mini, d = action && action.m, hi = Number.isInteger(who) && st.players[who] ? who : st.players.findIndex((p) => !p.cpu);
  if (!M) { miniCancel(st, rand, ev, C); return false; } // 途中で、スイッチを切った: カードに戻す
  if (!action || action.a !== "mini") throw new BoardError("ミニゲームの途中です。");
  if (w.phase === "entry") {
    if (d === "play") { miniGo(st, rand, ev, C); return false; }
    if (d === "card" && w.card) { miniCancel(st, rand, ev, C); return false; }
    if (d === "tick") return true; throw new BoardError("ミニゲームを、はじめてください。");
  }
  if (w.phase === "run") {
    const G = st.mini, g = M.graceMs / 1000, e = (st.now - G.t0) / 1000, at = Math.max(0, e - g); let changed = false, done = false; // 押した時点(at)は、届いた時刻から、猶予の分だけ前
    if (d !== "tick" && d !== "sell" && d !== "buy") throw new BoardError("いまは、ミニゲームのボタンだけ、押せます。");
    const mine = d !== "tick" && hi >= 0 && !G.bot[hi]; // 押せるのは、始まった時に、人だった席だけ
    if (G.kind === "wave") { const W = M.wave;
      const m = mine ? G.hum[hi] : null;
      if (!m) { /* 見に来ただけ・押せない席 */ }
      else if (d === "buy") { if (e >= 0 && m.b == null) { m.b = r3(Math.min(at, W.buyBy)); changed = true; } } // 買う: buyBy 秒をすぎていたら、その時点で買ったことになる
      else if (d === "sell" && m.s == null) { const b = m.b ?? (ge(at, W.buyBy) ? W.buyBy : null); if (b != null && at > b + 1e-9) { m.b = b; m.s = r3(Math.min(at, W.len)); changed = true; } } // 売る: 買ったあとだけ
      done = ge(e, W.len + g) || waveBS(st, e, C).every((x) => x.s != null); }
    else if (G.kind === "bid") { const B = M.bid, end = G.tc ?? (G.K * B.stepMs) / 1000; // CPU が買う時点(だれも買わないなら、さいごの段の終わり)
      if (mine && !G.me && d === "buy" && e >= 0 && !ge(at, end)) { const k = Math.min(G.K - 1, Math.floor((at * 1000 + 1e-6) / B.stepMs)), p = st.players[hi]; if (p.coins >= bidPx(G.list, k, B) && (p.sh[G.id] || 0) < C.stock.max) { G.me = { p: hi, k }; changed = true; } } // コインが足りない間は、押せない。先に届いた人が、買う
      done = !!G.me || ge(e, end + g); }
    else { if (mine && d === "sell" && e >= 0 && G.sold[hi] == null && !ge(at, G.T)) { G.sold[hi] = r3(at); changed = true; } // はじけたあとなら、売れない
      done = ge(e, G.T + g) || popSold(st, e).every((t) => t != null); } // はじけた(猶予の分だけ待つ)か、全員が売った
    if (done) { miniEnd(st, ev, C); return false; }
    return !changed;
  }
  if (w.phase === "pick") {
    const sq = Number(action.sq), id = String(action.co ?? ""), pk = w.who ?? hi; let c = null; // pk: えらぶ人(その順位の人)
    if (d === "tick") return true; if (Number.isInteger(who) && who !== pk) throw new BoardError("いまは、操作できません。");
    if (d === "auto") c = miniAuto(st, pk, w.place, C); // おまかせ(時間切れ)
    else if (d === "lot" && w.place === 1 && Number.isInteger(sq) && w.lots.includes(sq) && st.sq[sq].kind === "stock" && st.sq[sq].owner < 0) c = { sq };
    else if (d === "shares" && coIds(st).includes(id)) c = { id };
    else throw new BoardError("盤のマスか、盤の株を、えらんでください。");
    const place = w.place; miniGive(st, pk, place, c, ev, C); miniPrizes(st, place + 1, ev, C); return false;
  }
  throw new BoardError("いまは、操作できません。");
}
/** 画面に渡す、ミニゲームのいまの様子(動いている間)。答えになるもの(はじける時点・この先の震え・この先の波・CPU がこの先いつ売り買いするか・CPU の限度)は、入れない */
function miniView(st, C, now) {
  const w = st.wait, G = st.mini, M = C.mini; if (!w || w.type !== "mini" || w.phase !== "run" || !G || !M) return null;
  const e = (now - G.t0) / 1000, g = M.graceMs / 1000, head = { kind: G.kind, t0: G.t0, e: r3(e) };
  if (G.kind === "wave") { const W = M.wave, n0 = Math.max(0, Math.ceil((e - W.back) / W.dt)), n1 = Math.min(Math.round(W.len / W.dt), Math.floor((e + W.ahead) / W.dt)); // 値段は、いまの少し前から、0.3秒先まで
    return { ...head, n0, px: Array.from({ length: Math.max(0, n1 - n0 + 1) }, (_, k) => wavePx(G, (n0 + k) * W.dt, W)), res: waveBS(st, e, C).map((x) => (x.b == null ? null : { b: waveAt(G, x.b, W), ...(x.s != null ? { s: waveAt(G, x.s, W) } : {}) })) }; }
  if (G.kind === "bid") { const B = M.bid, k = Math.max(0, Math.min(G.K - 1, Math.floor((e * 1000 + 1e-6) / B.stepMs))), p0 = bidPx(G.list, 0, B), pk = bidPx(G.list, k, B); // CPU が買ったことは、猶予がすぎるまで、知らせない(そのときは、もう終わっている)
    return { ...head, k, pr: pk, g: st.players.map((p, i) => (G.bot[i] ? r3(Math.max(0.04, Math.min(0.97, (G.lim[i] >= p0 ? 1 : (p0 - pk) / (p0 - G.lim[i])) * B.gk + G.nz[k][i]))) : null)) }; }
  const P = M.pop, pop = ge(e, G.T + g), sold = popSold(st, Math.min(e, G.T)); // はじけたことは、猶予の時間がすぎるまで、知らせない(知ってから押しても、間に合わないように)。本物の震えも、それまで続ける
  return { ...head, shake: !pop && ((G.tell && e >= G.tell[0]) || (G.fake && e >= G.fake[0] && e < G.fake[1])) ? true : false, pop, res: sold.map((t) => (t != null ? { m: popMul(t, P) } : pop ? { out: true } : null)) };
}
/** ミニゲームのいまの様子だけ(様子を見に来たときの、軽い返事) */
export const boardMini = (st, C = BOARD, now = st.now ?? 0) => miniView(st, C, now);
/** CPU が、予想を置く(早送りのときだけ): きょう大きく動いた銘柄から1つ。向きは、性格で決まる(流れに乗る・逆を行く・気まぐれ) */
function cpuCall(st, pi, rand, ev, C) {
  if (!st.mk || rand(100) >= C.mkt.cpuCall * 100) return;
  const p = st.players[pi], top = st.sq.map((s, i) => ({ s, i })).filter((x) => x.s.kind === "stock").sort((a, b) => Math.abs(b.s.ch) - Math.abs(a.s.ch) || a.i - b.i).slice(0, 4), x = top[rand(top.length)];
  const style = C.cpu[p.name]?.call || (rand(2) ? 1 : -1), dir = (x.s.ch >= 0 ? 1 : -1) * style;
  if (p.bet && p.bet.sq === x.i && p.bet.dir === dir) return; p.bet = { sq: x.i, dir }; ev.push({ t: "call", p: pi, sq: x.i, dir });
}
/** サイコロを振る(2つ。ひとりだけ最下位のときは3つ)。人は、どれで進むかをえらぶ。CPU は、その場でえらぶ */
function roll(st, pi, rand, ev, C) {
  const p = st.players[pi]; p.nap = false; // 「おやすみ」は、つぎの自分の番まで
  if (p.cpu) cpuCall(st, pi, rand, ev, C);
  const dice = Array.from({ length: isLast(st, pi, C) ? C.lastDice : C.dice }, () => 1 + rand(6));
  if (!p.cpu) { ev.push({ t: "roll", p: pi, dice }); st.wait = { type: "pick", dice }; return; }
  const k = cpuPick(st, pi, dice, C); ev.push({ t: "roll", p: pi, dice, pick: k }); return move(st, pi, dice[k], rand, ev, C);
}
/** CPU の番を、人の番が来るまで(か、おしまいまで)進める */
function runCpu(st, rand, ev, C) { let guard = 0; while (!st.over && !st.wait && st.players[st.cur].cpu && guard++ < 200) roll(st, st.cur, rand, ev, C); }
/**
 * できごと(events)の種類: roll(dice・CPU は pick も)・pick・move・lap(給料とレベル)・goal(目標に届いてスタートに戻った)・reach(総資産が目標に届いた)・buy・up・take(買い取り)・mono(エリアを制覇。4つめを手に入れた)・
 * pass・keep(増資・買い取りをしない)・home(自分のマス。gain をもらう)・toll・free(持ち主がおやすみ)・sell(マスを手放す)・bust(倒産)・card(できごとカード)・rest・short・turn・end。
 * 値動きの早送り: day(日が進んだ。moves: [マスの番号, その日の値動き %, 盤の値段, いまの通行料(持ち主がいないマスは、買う値段)])・bet(予想の精算)・call(予想を置いた・はずした)・sold(マスを売った)。end には mkt(使った期間)が付く。
 * 取引所と株(screen126): news(取引所のニュース。kind: hot・cold・gift・bonus・payout)・trade(株の売り買い。list: [銘柄の ID, 株数(売りはマイナス), 株価]。net: コインの増減)・div(分け前。pays: もらった人)・shsell(払えなくて、株を売った)。buy・up・take・sell・sold には、その会社のいまの株価(sp)が付く。
 * 人の操作を1つ進める。action: { a: "roll" | "pick"(i: サイコロの番号) | "buy" | "up" | "take" | "pass" | "sell"(sq: マス) | "bet"(sq: マス, dir: 1 上がる・-1 下がる・0 はずす) | "trade"(orders: [[銘柄の ID, 株数], …]。取引所で), seq }。seq は、画面が見ている番号(2度押しや、古い画面からの操作は、何もしないで stale を返す)。
 * 返すのは { events, stale }。state は、その場で書きかえる
 */
export function boardAct(st, action, rand, C = BOARD, now = Date.now(), who) {
  const ev = [], a = action && action.a; st.now = now; // いまの時刻(ミニゲームの時計。サーバーが渡す)
  if (st.over || Number(action && action.seq) !== st.seq) return { events: ev, stale: true };
  if (st.wait && st.wait.type === "mini") { // ミニゲームの途中(CPU の番で始まったものも、人が操作する)。様子を見に来ただけなら、番号(seq)は進めない
    if (miniAct(st, action, rand, ev, C, who)) return { events: ev, stale: false, quiet: true };
    runCpu(st, rand, ev, C); st.seq++; return { events: ev, stale: false };
  }
  const pi = st.cur, p = st.players[pi], w = st.wait; if (p.cpu) throw new BoardError("いまは、操作できません。");
  if (!w) {
    if (a === "sell") { // 自分の番のはじめ: 自分のマスを、いまの価値で売る(だれのものでもなくなる)
      const i = Number(action.sq), s = Number.isInteger(i) ? st.sq[i] : null; if (!s || s.kind !== "stock" || s.owner !== pi) throw new BoardError("自分のマスを、えらんでください。");
      const gain = boardValue(st, i, C), was = boardAreaCount(st, i); p.coins += gain; s.owner = -1; s.lv = 0; ev.push({ t: "sold", p: pi, sq: i, gain, was, coins: p.coins, price: boardPrice(st, pi, i, C), at: areaTolls(st, i, C), ...spOf(st, i, C) });
    } else if (a === "bet") { // 自分の番のはじめ: 予想を置く(1つだけ。置きかえ・はずすのは、いつでも)
      if (!st.mk) throw new BoardError("値動きのデータが無いので、いまは予想できません。");
      const dir = Number(action.dir), i = Number(action.sq), s = Number.isInteger(i) ? st.sq[i] : null;
      if (dir === 0) { p.bet = null; ev.push({ t: "call", p: pi, sq: -1, dir: 0 }); }
      else { if (!s || s.kind !== "stock" || (dir !== 1 && dir !== -1)) throw new BoardError("予想するマスと向きを、えらんでください。"); p.bet = { sq: i, dir }; ev.push({ t: "call", p: pi, sq: i, dir }); }
    } else if (a !== "roll") throw new BoardError("サイコロを振ってください。"); else roll(st, pi, rand, ev, C);
  }
  else if (w.type === "pick") { const i = Number(action.i); if (a !== "pick" || !Number.isInteger(i) || i < 0 || i >= w.dice.length) throw new BoardError("サイコロを、どれかえらんでください。"); st.wait = null; ev.push({ t: "pick", p: pi, d: w.dice[i], i }); move(st, pi, w.dice[i], rand, ev, C); }
  else if (w.type === "buy") { if (a === "buy") buy(st, pi, w.sq, ev, C); else if (a === "pass") ev.push({ t: "pass", p: pi, sq: w.sq }); else throw new BoardError("買うか、見送るかを、えらんでください。"); next(st, ev, C); }
  else if (w.type === "up") { if (a === "up") up(st, pi, w.sq, ev, C); else if (a === "pass") ev.push({ t: "keep", p: pi, sq: w.sq }); else throw new BoardError("増資するか、しないかを、えらんでください。"); next(st, ev, C); }
  else if (w.type === "take") { if (a === "take") take(st, pi, w.sq, ev, C); else if (a === "pass") ev.push({ t: "keep", p: pi, sq: w.sq }); else throw new BoardError("買い取るか、やめるかを、えらんでください。"); next(st, ev, C); }
  else if (w.type === "trade") { if (a === "trade") trade(st, pi, w.sq, action.orders, ev, C); else if (a === "pass") ev.push({ t: "trade", p: pi, sq: w.sq, list: [], net: 0, coins: p.coins }); else throw new BoardError("売り買いを決めるか、やめるかを、えらんでください。"); next(st, ev, C); }
  runCpu(st, rand, ev, C); st.seq++;
  return { events: ev, stale: false };
}
/**
 * 人の番を、CPU のやり方で1つ進める(通信対戦で、持ち時間が切れたとき・るす番のとき。screen134)。サイコロを振る・目をえらぶ・買う・増資・買い取り・取引所(何もしない)。
 * いまの番が CPU(るす番にした席)なら、CPU の番を進めるだけ。返すのは、boardAct と同じ形
 */
export function boardAuto(st, rand, C = BOARD, now = Date.now()) {
  if (st.over) return { events: [], stale: true }; const pi = st.cur, p = st.players[pi], w = st.wait, keep = C.cpu[p.name]?.keep ?? 120;
  if (w && w.type === "mini") return { events: [], stale: true }; // ミニゲームの途中は、ここでは進めない(通信対戦では、ミニゲームを出さない)
  if (p.cpu) { const ev = []; st.now = now; runCpu(st, rand, ev, C); st.seq++; return { events: ev, stale: false }; }
  const a = !w ? { a: "roll" } : w.type === "pick" ? { a: "pick", i: cpuPick(st, pi, w.dice, C) } : w.type === "buy" || w.type === "up" ? { a: p.coins - w.cost >= keep ? w.type : "pass" } : w.type === "take" ? { a: cpuTake(st, pi, w.sq, rand, C) ? "take" : "pass" } : { a: "pass" };
  return boardAct(st, { ...a, seq: st.seq }, rand, C, now);
}
/** 画面に渡す形。マスごとに、いまの通行料・買う値段(自分の値引きこみ)・買い取りの値段・エリア・盤の値段(px)と、きょうまでの線(line)。人ごとに、コイン・総資産・順位・レベル・持ちこんだカード・予想。取引所のある盤では、会社ごとの株価(co)と、人ごとの持ち株(sh)・その価値(shares)も入る */
export function boardView(st, C = BOARD, now = st.now ?? 0, me = 0) {
  const rank = boardRank(st, C), rk = new Map(rank.map((r) => [r.p, r])), vw = Number.isInteger(me) && me >= 0 && me < st.players.length ? me : 0; // vw: だれの目で見るか(買う値段の値引き・持っているカード・株主の割引)。通信対戦では、その人の席。観戦は、0番
  const K = C.stock, co = K ? coIds(st).map((id) => { const s = coSq(st, id); return { id, symbol: s.symbol, name: s.name, k: s.k, img: s.img, ch: s.ch, sp: boardShare(st, id, C), sq: st.sq.map((x, n) => (x.kind === "stock" && x.id === id ? n : -1)).filter((n) => n >= 0), held: st.players.map((p) => p.sh[id] || 0) }; }) : null;
  return { seq: st.seq, turn: st.turn, turns: turnsOf(st, C), mode: st.mode ?? null, laps: C.laps || [0], town: !!(C.town && C.areas), cur: st.cur, over: st.over, bust: st.bust ?? -1, win: st.win ?? -1, goal: goalOf(st, C), stock: K ? { max: K.max, div: K.div, divCap: K.divCap, lvUp: K.lvUp, areaUp: K.areaUp || null, off: K.off || 0, offCap: K.offCap ?? 1, hot: K.hot, cold: K.cold } : null, co, areaMul: C.areaMul, areaBonus: C.areaBonus || 0, levelMul: C.levelMul, takeMul: C.takeMul, takeArea: C.takeArea || null, cardOff: C.cardOff, cardLevel: C.cardLevel, maxLevel: C.maxLevel, starMul: C.starMul,
    star: st.star && st.turn <= st.star.until ? { ...st.star } : null, wait: st.wait ? { ...st.wait } : null, now, mini: miniView(st, C, now),
    miniCfg: C.mini && C.stock ? { readyMs: C.mini.readyMs, graceMs: C.mini.graceMs, pick1Ms: C.mini.pick1Ms, pick2Ms: C.mini.pick2Ms, tickMs: C.mini.tickMs, first: C.mini.prize.first, second: C.mini.prize.second, lot: !!C.mini.prize.lot, pop: { a: C.mini.pop.a, k: C.mini.pop.k, max: C.mini.pop.max }, wave: { len: C.mini.wave.len, buyBy: C.mini.wave.buyBy, dt: C.mini.wave.dt }, bid: { from: C.mini.bid.from, step: C.mini.bid.step, steps: bidSteps(C.mini.bid), stepMs: C.mini.bid.stepMs } } : null,
    day: st.day || 0, mkt: st.mk ? { amp: st.amp ?? C.mkt.amp, bet: C.mkt.bet, betMax: C.mkt.betMax, ...(st.over ? reveal(st) : {}) } : null, // 使った期間(from・to)は、おしまいのあとにだけ入る。先の日の値動きは、入れない
    sq: st.sq.map((s, i) => (s.kind !== "stock" ? { kind: s.kind } : { kind: "stock", id: s.id, symbol: s.symbol, name: s.name, k: s.k, m: pm(s), ch: s.ch, c24: s.c24 ?? s.ch, px: s.px ?? 100, line: [...(s.line || [100])], img: s.img, area: s.area, owner: s.owner, lv: s.lv, n: boardAreaCount(st, i), t1: Math.round(C.toll[s.k] * pxf(s) * 1000) / 1000, price: boardPrice(st, vw, i, C), value: boardValue(st, i, C), card: hasCard(st.players[vw], s), toll: boardToll(st, i, C, Math.max(1, s.lv)), tolls: [1, 2, 3].slice(0, C.maxLevel).map((lv) => boardToll(st, i, C, lv)), home: boardHome(st, i, C), up: boardUpCost(st, i, C), take: boardTake(st, i, C), tm: boardTakeMul(st, i, C), off: boardOff(st, vw, i, C), star: starOn(st, s) })),
    players: st.players.map((p, i) => ({ name: p.name, cpu: p.cpu, coins: p.coins, pos: p.pos, lv: p.lv, pay: boardPay(st, i, C), nap: !!p.nap, sale: !!p.sale, reached: !!p.reached, bet: p.bet ? { ...p.bet } : null, bonus: boardBonus(st, i, C), shares: boardShares(st, i, C), sh: { ...p.sh }, areas: boardAreas(st, i), assets: rk.get(i).assets, rank: rk.get(i).rank, hand: p.hand.map((h) => ({ ...h })) })),
    rank: st.over ? st.rank : null };
}

/** 同じ決まりを、別の盤(C)で使うための組(小さい盤のテストなど)。中身は、上の関数に C を渡すだけ */
export const boardWith = (C) => ({ BOARD: C, BoardError, boardAreaCount, boardAreas,
  boardArea: (i, c = C) => boardArea(i, c), boardNew: (rows, cards, rand, c = C, win = null, mode = null, seats = null) => boardNew(rows, cards, rand, c, win, mode, seats),
  boardPrice: (st, pi, i, c = C) => boardPrice(st, pi, i, c), boardUpCost: (st, i, c = C) => boardUpCost(st, i, c), boardToll: (st, i, c = C, lv) => boardToll(st, i, c, lv), boardHome: (st, i, c = C) => boardHome(st, i, c),
  boardValue: (st, i, c = C) => boardValue(st, i, c), boardTake: (st, i, c = C) => boardTake(st, i, c), boardBonus: (st, pi, c = C) => boardBonus(st, pi, c), boardShare: (st, id, c = C) => boardShare(st, id, c), boardShares: (st, pi, c = C) => boardShares(st, pi, c),
  boardAssets: (st, pi, c = C) => boardAssets(st, pi, c), boardPay: (st, pi, c = C) => boardPay(st, pi, c), boardRank: (st, c = C) => boardRank(st, c), boardAct: (st, action, rand, c = C, now, who) => boardAct(st, action, rand, c, now, who), boardAuto: (st, rand, c = C, now) => boardAuto(st, rand, c, now), boardView: (st, c = C, now, me) => boardView(st, c, now, me) });
