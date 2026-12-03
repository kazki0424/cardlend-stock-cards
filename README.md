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
7. **Play the Board.** Take five of your cards onto a 20-square board against three CPUs. Buy stock squares, collect tolls, and finish ten turns with the most assets.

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

A ten-turn board game for four players (you and three CPUs in this version), played with the cards you pulled.

- The board has 20 squares: 16 stock squares and 4 corners. Land on a free stock square to buy it; land on someone else's and you pay a toll.
- **Prices and tolls come from market data.** Each square takes its stock's color of the day — its rank by 24-hour price move — so the stocks that moved most cost more and charge more.
- You bring up to five of your cards (empty slots get loaner cards). A square whose card you hold is 20% off and starts at level 2. Landing on your own square pays you half its toll and lets you upgrade it, up to level 3.
- If you cannot pay a toll, your squares are given up at half value until you can. If that is still not enough you are bankrupt, and the game ends on the spot with the bankrupt player last.
- Comebacks are built in: whoever is alone in last place rolls two dice and picks one, and tolls double in the last three turns.
- The winner is whoever has the highest total assets (coins plus square value) after ten turns, or when someone goes bankrupt.
- Coins exist only on the board. No points, tokens or rewards move, and nothing is stored: a game lives in server memory until it ends.
- On the full CARDLEND site, signed-in players can put a character they own on the board as their pawn. It is cosmetic only and changes nothing in the rules. The stand-alone server in this repository has no accounts, so it shows the plain pawn.

## The role of the CoinGecko API

Everything on screen comes from the CoinGecko API. Seven endpoints are used:

| Endpoint | Used for |
| --- | --- |
| `/rwas/issuers/{id}` | the issuer's tokens and their official Solana addresses (only these addresses are counted) |
| `/rwas/markets` | the underlying asset of each token: its name, and whether it is a stock or an ETF |
| `/onchain/networks/solana/tokens/multi/{addresses}` | Solana DEX price, liquidity, 24-hour volume and token icon |
| `/coins/markets` | price, 24-hour and 7-day change, 7-day sparkline and token icon |
| `/coins/{id}/market_chart` | the 1-day / 7-day / 30-day price chart on a stock's page, and each token's price at the moment the US market closed (the base of the night move) |
| `/onchain/networks/solana/tokens/{address}/pools` | the Solana pools where the token trades, with DEX names |
| `/onchain/networks/solana/pools/{pool}/trades` | the latest trades in the deepest pool |

How the data is handled:

- **Which stocks become cards is decided by data, once a day.** A token is in the lineup only if its issuer publishes its Solana address, its Solana DEX liquidity is at least $250,000 and its 24-hour volume is at least $100,000. Up to 16 tokens, deepest liquidity first.
- **The API key stays on the server.** The browser only talks to this app's own `/api/try…` endpoints. The key is never sent to the browser, never written to logs and never committed.
- **Calls are budgeted.** The lineup is rebuilt once a day; prices are re-read every 10 minutes and only while someone is looking; a stock's chart, pools and trades are fetched on demand and cached per stock (5 minutes to 2 hours for charts, 10 minutes for pools, 1 minute for trades); the night move costs one chart call per stock per market close. Any number of visitors opening the same stock costs one upstream call per interval.
- **Failures degrade, not break.** If one part of a stock's page can't be fetched, the rest is still shown.
- **Attribution.** Every surface that shows data carries "Data by CoinGecko API".

## How it uses Solana

- The cards are **tokenized stocks and ETFs issued on Solana**; the lineup is built from each token's official Solana mint address.
- Liquidity, volume, pools and trades are **Solana on-chain DEX data**, read through CoinGecko's on-chain endpoints for the `solana` network. Each stock's page names the DEX of every pool it lists.
- The page links out only to the token's pool page on GeckoTerminal. It has no buy button and sends no transactions, so anyone can try it without a wallet.
- **The Weekly League is tied to Solana wallets.** On the live site you sign in by signing a message with your Solana wallet, and your entry is recorded under that wallet.
- Stock Cards is part of **CARDLEND**, a game that is live on Solana mainnet (wallet login, NFT characters). This repository holds only the Stock Cards feature.

## What is new for this hackathon

CARDLEND (the game) existed before the hackathon. **Stock Cards is the new feature built for Long Tail**, and all of it is in this repository:

- the daily, data-driven lineup of tokenized stocks,
- the free pack whose colors follow each stock's 24-hour move,
- the stock page (chart, Solana pools, recent trades),
- "move since you pulled" tracking for the cards you hold,
- the Weekly League (signed pack receipts, weekly scoring, leaderboard, badges),
- the Night Move (US market calendar, off-hours price moves from on-chain data, moon marks, shaded charts),
- the Board (a four-player board game whose prices and tolls follow each stock's 24-hour move).

None of the game's other code is here.

## Run it yourself

You need Node.js 20 or later and a CoinGecko API key. There are no other dependencies.

```bash
export COINGECKO_API_KEY="paste your key here"
node scripts/try-server.mjs
```

Then open http://localhost:8787.

| Setting | Meaning |
| --- | --- |
| `COINGECKO_API_KEY` | your CoinGecko API key (required) |
| `COINGECKO_PLAN` | set to `demo` for a free Demo key; otherwise the Pro host is used, and the server switches once on its own if the key and host don't match |
| `PORT` | port to listen on (default `8787`) |
| `PUBLIC` | set to `1` to listen on all interfaces (for hosting) |
| `LEAGUE` | set to `off` to hide the Weekly League |
| `NIGHT` | set to `off` to hide the Night Move |
| `BOARD` | set to `off` to hide the Board |
| `LEAGUE_GUEST` | the standalone server has no wallet login, so when you run it locally it lets you enter the league as a guest tied to a browser cookie. With `PUBLIC=1` this is off unless you set it to `1` |

Run the tests:

```bash
npm test
```

## What is in this repository

| Path | What it is |
| --- | --- |
| `sdk/stockdata.mjs` | pure functions: shape CoinGecko responses, pick the lineup, rank by 24-hour move, draw a pack, score the Weekly League, the US market calendar and the night move |
| `sdk/boardgame.mjs` | the rules of the Board: pure functions that take a state and an action and return events |
| `scripts/coingecko.mjs` | the CoinGecko API client (the only file that calls the API), with retries, host switching, per-stock caching and the night-move base prices |
| `scripts/try-core.mjs` | the server actions: list the lineup, pull a pack, load a stock's page, view and enter the Weekly League, play the Board |
| `scripts/try-server.mjs` | a small standalone server for this page |
| `web/try.html` | the page itself: one file, no framework, no build step needed to run it |
| `web/i18n.js`, `web/i18n/` | the four-language text layer |
| `tests/` | unit tests |

## Notes

- This is not investment advice. Token prices can go up or down.
- The cards are game cards. Holding a card is not holding the stock or the token.
- Token icons are loaded at run time from CoinGecko's data, only to tell tickers apart. Nothing is bundled. CARDLEND is not affiliated with the companies whose stocks are shown.
- Comments in the source are written in Japanese, the team's working language.

Data by [CoinGecko API](https://www.coingecko.com/en/api).
