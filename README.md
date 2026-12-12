# CARDLEND Stock Cards

**Tokenized stocks on Solana, as collectible cards. Pull a free pack — no login, no wallet — and the pack's colors show which stocks moved the most in the last 24 hours.**

Built for **Long Tail: a CoinGecko API Hackathon on Solana** (CoinGecko API × Superteam), **Consumer Apps** track.

- Try it: **https://cardlend.io/try** (opens in your browser's language: English, 日本語, 中文, 한국어)
- X: [@CARDLEND_io](https://x.com/CARDLEND_io)

## What you can do in 30 seconds

1. **Open the page.** You see today's lineup of tokenized stocks on Solana, sorted by how much each one moved in the last 24 hours.
2. **Pull a free pack.** Five cards drop out of a pack. The pack climbs through the colors — white, blue, green, red, rainbow — up to the best card inside. Red and rainbow black the screen out first, so you can't tell which one is coming.
3. **Tap a card.** You get the stock's page: price, 1-day / 7-day / 30-day chart, the Solana pools where it trades, liquidity, 24-hour volume and the latest trades.
4. **Come back later.** Your cards remember the price at the moment you pulled them and show the move since then.
5. **Enter the Weekly League.** Pick five of the cards you pulled and enter them. Your score is how far those five stocks move, in percent, from the moment you enter until the week ends. Anyone can watch the leaderboard; entering takes a Solana wallet login.
6. **Watch the night.** When the US market is closed, a strip shows the night hours, and the three stocks that moved most since the close wear a moon. Pull one then and your card keeps the moon.
7. **Play the Board.** Take five of your cards onto a full-screen, figure-eight map of 44 squares against three CPUs. Pick a game length (30, 60, 120 or 180 turns). Each turn you roll two dice and choose one, buy stock squares, collect tolls, trade board-only shares at the exchanges, and race to the target in total assets. The map is six company towns of six squares each; squares start as empty lots, buying one puts up that company's building, and holding three or more squares of a town powers them up. **Every turn is one real trading day**: the squares and share prices re-price by each stock's real daily move from a hidden past period, you can sell or call a stock up or down, and the dates are revealed at the end.

There are no payments and nothing to buy, and nothing of value is ever handed out. The cards are game cards; the numbers on them are real market data.

## How colors work

A card's color is **its stock's rank by 24-hour price move among today's lineup**. Only the size of the move counts — up or down makes no difference.

| Color | Which stocks |
| --- | --- |
| Rainbow | the single biggest 24-hour mover |
| Red | the next 8% of the lineup (at least 1) |
| Green | the next 17% (at least 1) |
| Blue | the next 25% (at least 1) |
| White | everything else, and any stock that moved less than 0.05% |

Every stock has the same chance of being in a pack, and a pack never holds the same stock twice. So the opening animation is not decoration: it is a picture of today's market.

## The Weekly League

- A week runs from Monday 00:00 to the end of Sunday, Japan time.
- You enter once a week with five different stocks from the cards you have pulled, and you can't change them afterwards.
- **Score = the sum of the five stocks' price moves in percent**, measured from the price at the moment you entered. Up adds, down subtracts. Ties go to whoever entered first.
- The leaderboard is public. Entering needs a Solana wallet login on the live site; names on the board are shortened wallet addresses, never free text.
- Cards are verified: every card from a pack carries a server-signed receipt, and an entry is accepted only if all five receipts check out.
- The only reward is a badge for last week's top three. No points, tokens or money move.

## The Night Move

The US stock market is open about 19% of the week. Tokenized stocks on Solana trade the other 81% too — and that is data you can only get on-chain.

- A strip at the top of the page shows whether the US market is in its **day hours** (open) or **night hours** (closed), and how long until that changes.
- While the market is closed, every stock shows its **night move**: the change from the token's price at the moment the market closed to its price now.
- The three stocks that moved most overnight get a **moon**. A card pulled while its stock wears the moon keeps it. The moon is cosmetic; it carries no reward.
- On a stock's page, the 1-day and 7-day charts shade the hours when the market was closed, so you can see how much of the move happened off-hours.
- Market hours are New York regular trading hours (9:30–16:00, Monday to Friday), with daylight saving time, holidays and early closes taken from the NYSE calendar for 2026–2028.

## The Board

A board game for four players (you and three CPUs in this version), played on a full-screen map with the cards you pulled.

- **The map is a tall figure eight of 44 squares**: 36 stock squares, 4 exchange stops and 4 Event squares. Start is the middle of the eight, so you pass it twice per lap, and each pass counts (salary, level-up, and the win check).
- **Each company town is its own island.** The six towns are six islands joined by wooden bridges, laid out as a tall figure eight around the Start plaza in the middle. An island's look follows the company's industry: a chip island, a rocket island, a vault mountain, a test-track island, a campus, a warehouse port and so on (13 kinds), with a landmark in the middle and the town's squares around it. A sign on each island shows the token icon, the ticker and the island's name. Owning most or all of a town tints the island's shoreline in the owner's colour. All island art is original and drawn in the page itself: no company logos, no real buildings, no copies of other maps.
- **Play online with up to four players, and let anyone watch.** A signed-in player creates a room and invites friends with a six-character room code (or a link). Empty seats are filled by CPU players. Each turn has a two-minute limit kept by the server; when it runs out the turn is played automatically, and after two timeouts in a row a CPU takes over the seat until the player comes back. Every match also has a separate watch link that does not contain the room code, and the Board's entry page lists live matches, so anyone can watch without signing in. Spectators cannot act (the server refuses). The three mini-games run in rooms too: everyone at the table presses at the same time, the round starts only after every connected screen has reached the entry (then a three-second countdown), the server decides each press, and spectators see the round without a button. Rooms live only in server memory; nothing is stored, no points move, and there are no prizes.
- **The Exchange opens over the map.** Share trading now opens as a sheet at the bottom, with the map still visible behind it. Tap a company and the camera flies to that company's island, its six squares light up and a name tag stands above it, so you can see where the company is. Tapping a square on the map opens that company's row.
- **You can always tell who gained and who lost.** Every change in coins or total assets pops up under that player's card at the top, in that player's own colour: a gain is the player's colour with dark text and a plus sign, a loss is dark with the player's colour and a minus sign. A toll shows both sides at once, the payer and the receiver.
- **Six company towns.** The 36 stock squares form six towns of six squares in a row, and every square of a town is the same company. The companies you bring cards for become the towns, and the rest are drawn at random. Within a town the price, toll and value rise as you go deeper (x0.8 to x1.2); the last square is the head office. Own 3 squares of a town and its tolls become x1.5, 4 or 5 makes them x2, and all 6 completes the town: x3 tolls, plus 600 added to your total assets while you hold it.
- **Every stock square starts as an empty grey lot.** Buy it and that company's building goes up on it: a car factory, a chip plant, a tech campus, a warehouse, a vault tower and so on. The buildings are original drawings by industry, with no company logos. The ground takes the owner's color, and each upgrade makes the building bigger.
- **Every turn you roll two dice and choose which one to move by.** Tap a die to preview where it lands. Whoever is alone in last place rolls three.
- Land on a free stock square to buy it; land on someone else's and you pay a toll. After paying, you may take the square over at 2.5 times its value, times a town factor: the more squares the owner holds in that town, the higher the price (x1.25 with two, x1.5 with three, x2 with four, x2.5 with five, x4 for a completed town).
- **Prices and tolls come from market data.** Each square takes its stock's color of the day — its rank by 24-hour price move — so the stocks that moved most cost more and charge more.
- **Areas.** Own 3 squares in one area and they power up: their tolls double. Drop back to 2, through a takeover or a sale, and the power-up is gone at once. Own all 4 and the area is complete: tolls triple, and 500 is added to your total assets for as long as you hold it.
- You bring up to five of your cards (empty slots get loaner cards). A square whose card you hold is 20% off and starts at level 2. Landing on your own square pays you coins and lets you upgrade it, up to level 3.
- Passing Start raises your level and pays a salary. The level that counts toward the salary stops growing at 8, so long games do not drown in coins.
- Each player's badge at the top of the board shows total assets, with coins underneath, so a share price moving changes the number you are racing with, not just the portfolio screen.
- **Exchanges and shares.** Land on an exchange (Start in the middle, or the top or bottom end of the eight) and one news item appears; then you may buy or sell shares of any company on the board at the current share price. These shares exist only on the board: they are not real stock, and no points or tokens move. A share price is the square's buy price times 0.2, times the square's board price (which follows the real daily moves), times a level factor summed over that company's town (+5% per square once it has an owner, +12% at level 2, +25% at level 3), times a news factor. So a share goes up when that company's square is bought or upgraded and goes down when the square is given up, and you can ride on a square someone else owns. Shares count toward total assets.
- **News.** Five kinds: "In the spotlight" (share price x1.15) and "Under pressure" (x0.9) — in a market replay these go to the stock that really rose or fell most that day, from CoinGecko's data — plus bonus shares, a coin bonus, and a shareholder bonus for everyone (2% of the value of the shares each player holds).
- **Shareholder bonus.** Every time a toll is paid, the bank pays coins to everyone holding shares of that square's company: 0.5% of the toll per share, capped at 30% of the toll in total and split by holdings above that.
- **Shareholder discount.** If you hold shares of a company and land on one of its squares owned by someone else, your toll is lower: 3% per share, up to 45%.
- **Towns lift the share price.** Besides square levels, a share price rises with how many squares of the company's town one player holds (up to +40% for a completed town).
- **Mini-games on Event squares.** About half the time, an Event square starts a mini-game instead of a card, and all four players play no matter who landed. There are three, picked at random and never the same one twice in a row. *Sell at the Top*: a balloon grows and its multiplier climbs (1 + 0.045 x seconds^1.7, up to x3); sell before it pops, and the highest sale ranks first. *Ride the Wave*: a price line swings around 100 for ten seconds; buy low, sell high, and the biggest gap (sell minus buy) ranks first. In both, first place takes one empty square on the board or 3 board shares, second place takes 1 board share, and no coins move. *Quick-Press Auction*: 3 board shares start at 150% of their list price and drop 10% every 0.7 s down to 50%; the first to press buys at that step and pays in board coins, and nobody else pays anything. The clock is the server's: the browser only sends "pressed", the pop time, the wave's phases, the CPUs' plans and their price limits are never sent to it, wave prices arrive at most 0.3 s ahead, and a press is judged 0.15 s before it arrives to allow for the network. `MINI=off` turns the mini-games off, and `MINI_KINDS` limits which ones appear.
- **Each turn is one real trading day (market replay).** When a game starts, the server picks a hidden run of consecutive past trading days, one per turn (30, 60, 120 or 180), from CoinGecko's daily price history. After every round, each stock square's board price (it starts at 100) moves by that stock's real move on that day. On the board the move is multiplied so that it matters (by 3 in a 30-turn game, 2.5 at 60, 2 at 120 and 1.5 at 180), capped at 35% a day and kept between 40 and 250. Buy prices, upgrade costs, tolls, square values and takeover prices all follow the board price. A banner shows the day's biggest riser and faller, and every square shows its move.
- **You can act on the moves.** At the start of your turn, before rolling, you can sell one of your squares at its current value, and you can place one call, up or down, on any stock square. When the next day is revealed, a right call pays 25 coins for each 1% the stock really moved and a wrong call costs the same, up to 200 coins a day. A call can never take you below zero coins. The CPUs place calls too: one follows the trend, one goes against it, one picks at random.
- **The period is revealed at the end.** The result screen shows the dates the moves came from. Until the game ends, the server sends the browser neither the period nor any future day.
- If the daily history can't be fetched, the game starts without the replay and plays as before, with fixed prices. Up to a year of daily prices is kept (`days=365`); a missing day for one stock (up to 10% of the period) is bridged with the previous day's price, and if the history is shorter than the chosen game, a shorter period is picked and repeated (the result screen says so).
- **Event cards use the day's data too.** "Star of the day" doubles the toll on the stock with the biggest move of the day, and "Tailwind" pays for each of your squares whose stock is up that day (the board's current day in a replay, otherwise the last 24 hours). Six more cards (roll again, pocket money, pay up, half-price ticket, fee, nap time) keep the turns varied.
- **To win, reach the target in total assets (coins plus square value plus shares plus any area bonus) and get back to Start.** The target depends on the length you pick: 7,000 for 30 turns, 19,000 for 60, 48,000 for 120 and 80,000 for 180. If nobody gets there within the chosen number of turns, the highest total assets wins. At normal speed a turn takes about 20 seconds, so a 30-turn game is roughly 10 minutes and a 180-turn game about an hour (less with the fast-forward button); a game you leave can be resumed from the same browser for three hours.
- If you cannot pay a toll, your shares are sold first at the current price, then your squares are given up at half value until you can. If that is still not enough you are bankrupt, and the game ends on the spot with the bankrupt player last.
- The camera follows the pawns around the map, and you can drag it yourself. Tap a square or a player for details. Dice roll in 3D, and buying, tolls, takeovers, level-ups and the ending each get a short cut-in. With "reduce motion" set, all of that is skipped and only results are shown.
- Coins and shares exist only on the board, and that includes calls and shareholder bonuses: nothing of value is won or lost. No points, tokens or rewards move, and nothing is stored: a game lives in server memory until it ends.
- On the full CARDLEND site, signed-in players can put a character they own on the board as their pawn. It is cosmetic only and changes nothing in the rules. The stand-alone server in this repository has no accounts, so it shows the plain pawns.

## How CoinGecko API is used

Everything on screen comes from the CoinGecko API. Seven endpoints are used:

| Endpoint | Used for |
| --- | --- |
| `/rwas/issuers/{id}` | the issuer's tokens and their official Solana addresses (only these addresses are counted) |
| `/rwas/markets` | the underlying asset of each token: its name, and whether it is a stock or an ETF |
| `/onchain/networks/solana/tokens/multi/{addresses}` | Solana DEX price, liquidity, 24-hour volume and token icon |
| `/coins/markets` | price, 24-hour and 7-day change, 7-day sparkline and token icon |
| `/coins/{id}/market_chart` | the 1-day / 7-day / 30-day price chart on a stock's page, each token's price at the moment the US market closed (the base of the night move), and each token's daily closes over the last 365 days (the Board's market replay) |
| `/onchain/networks/solana/tokens/{address}/pools` | the Solana pools where the token trades, with DEX names |
| `/onchain/networks/solana/pools/{pool}/trades` | the latest trades in the deepest pool |

How the data is handled:

- **Which stocks become cards is decided by data, once a day.** A token is in the lineup only if its issuer publishes its Solana address, its Solana DEX liquidity is at least $250,000 and its 24-hour volume is at least $100,000. Up to 16 tokens, deepest liquidity first.
- **The API key stays on the server.** The browser only talks to this app's own `/api/try…` endpoints. The key is never sent to the browser, never written to logs and never committed.
- **Calls are budgeted.** The lineup is rebuilt once a day; prices are re-read every 10 minutes and only while someone is looking; a stock's chart, pools and trades are fetched on demand and cached per stock (5 minutes to 2 hours for charts, 10 minutes for pools, 1 minute for trades); the night move costs one chart call per stock per market close; the Board's daily history costs one call per stock every 12 hours and is kept in memory. Any number of visitors opening the same stock costs one upstream call per interval.
- **Failures degrade, not break.** If one part of a stock's page can't be fetched, the rest is still shown.
- **Attribution.** Every surface that shows data carries "Data by CoinGecko API".

## How Solana is used

- The cards are **tokenized stocks and ETFs issued on Solana**; the lineup is built from each token's official Solana mint address.
- Liquidity, volume, pools and trades are **Solana on-chain DEX data**, read through CoinGecko's on-chain endpoints for the `solana` network. Each stock's page names the DEX of every pool it lists.
- The page links out only to the token's pool page on GeckoTerminal. It has no buy button and sends no transactions, so anyone can try it without a wallet.
- **The Weekly League is tied to Solana wallets.** On the live site you sign in by signing a message with your Solana wallet, and your entry is recorded under that wallet.
- **Your Solana NFT can be your pawn.** On the live site, a signed-in player who owns a CARDLEND character NFT (minted on Solana) can put it on the Board as their pawn. Ownership is read from the chain; it is cosmetic only. The pawn shows the character's whole body, small, in a capsule in the player's colour that fits inside the square.
- Stock Cards is part of **CARDLEND**, a game that is live on Solana mainnet (wallet login, NFT characters). This repository holds only the Stock Cards feature.

## What was built from December 1

CARDLEND (the game) existed before the hackathon. **Stock Cards is a new, separate feature built for Long Tail, from December 1, 2026 onward.** All of it is in this repository:

- the daily, data-driven lineup of tokenized stocks,
- the free pack whose colors follow each stock's 24-hour move,
- the stock page (chart, Solana pools, recent trades),
- "move since you pulled" tracking for the cards you hold,
- the Weekly League (signed pack receipts, weekly scoring, leaderboard, badges),
- the Night Move (US market calendar, off-hours price moves from on-chain data, moon marks, shaded charts),
- the Board (a four-player board game on a full-screen map, whose prices, tolls and event cards follow each stock's 24-hour move),
- the Board's market replay (every turn is one real trading day from a hidden past period; squares re-price by the real daily moves, and you can sell or call a stock up or down),
- buildings and areas on the Board (empty lots turn into company buildings that grow with upgrades; three squares in an area power up, four complete it for a bonus), and a longer 30-turn game,
- three real-time mini-games on the Board's Event squares (Sell at the Top, Ride the Wave, Quick-Press Auction), with a server-held clock and board-only prizes,
- the island map (each company town is an island themed by its industry; original art drawn in the page),
- online rooms for up to four players with a server-kept turn clock, CPU stand-ins and public spectating (rooms run on the live site, where players sign in with a Solana wallet),
- the Exchange sheet that opens over the map and shows where each company is.

None of the game's other code is here.

## Run it yourself

You need Node.js 20 or later and a CoinGecko API key. There are no other dependencies and nothing to install.

```bash
cp .env.example .env      # then open .env and paste your CoinGecko API key
npm start
```

Then open http://localhost:8787. (Or skip the file: `COINGECKO_API_KEY="your key" node scripts/try-server.mjs`.)

`.env` is listed in `.gitignore`. Never commit a real key.

| Setting | Meaning |
| --- | --- |
| `COINGECKO_API_KEY` | your CoinGecko API key (required) |
| `COINGECKO_PLAN` | set to `demo` for a free Demo key; otherwise the Pro host is used, and the server switches once on its own if the key and host don't match |
| `PORT` | port to listen on (default `8787`) |
| `PUBLIC` | set to `1` to listen on all interfaces (for hosting) |
| `LEAGUE` | set to `off` to hide the Weekly League |
| `NIGHT` | set to `off` to hide the Night Move |
| `BOARD` | set to `off` to hide the Board |
| `REPLAY` | set to `off` to play the Board without the market replay (fixed prices) |
| `MINI` | set to `off` to turn off the Board's Event-square mini-games (Event squares then always draw a card) |
| `MINI_KINDS` | limit which mini-games appear, as a comma-separated list of `pop` (Sell at the Top), `wave` (Ride the Wave) and `bid` (Quick-Press Auction); leave unset for all three |
| `LEAGUE_GUEST` | the standalone server has no wallet login, so when you run it locally it lets you enter the league as a guest tied to a browser cookie. With `PUBLIC=1` this is off unless you set it to `1` |

Run the tests:

```bash
npm test
```

## What is in this repository

| Path | What it is |
| --- | --- |
| `sdk/stockdata.mjs` | pure functions: shape CoinGecko responses, pick the lineup, rank by 24-hour move, draw a pack, score the Weekly League, the US market calendar and the night move, and pick the Board's market-replay period from daily closes |
| `sdk/boardgame.mjs` | the rules of the Board, including the market replay, selling and calls: pure functions that take a state and an action and return events |
| `scripts/coingecko.mjs` | the CoinGecko API client (the only file that calls the API), with retries, host switching, per-stock caching, the night-move base prices and the daily history for the Board |
| `scripts/try-core.mjs` | the server actions: list the lineup, pull a pack, load a stock's page, view and enter the Weekly League, play the Board |
| `scripts/try-server.mjs` | a small standalone server for this page |
| `.env.example` | the settings file to copy to `.env` (no real keys) |
| `web/try.html` | the page itself: one file, no framework, no build step needed to run it |
| `web/i18n.js`, `web/i18n/` | the four-language text layer |
| `tests/` | unit tests |

## Notes

- This is not investment advice. Token prices can go up or down.
- The cards are game cards. Holding a card is not holding the stock or the token.
- The Board's market replay shows past prices. Past moves say nothing about future ones, and calls on the board use board-only coins.
- Token icons are loaded at run time from CoinGecko's data, only to tell tickers apart. Nothing is bundled. CARDLEND is not affiliated with the companies whose stocks are shown.
- Comments in the source are written in Japanese, the team's working language.

Data by [CoinGecko API](https://www.coingecko.com/en/api).
