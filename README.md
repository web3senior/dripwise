# Dripwise

**An AI agent that DCAs for you, and shows its reasoning.** · [dripwise.trade](https://dripwise.trade)

Dripwise turns dollars into HBAR on a schedule. You approve a budget in USDC; each cycle the agent reads the pool price, recent volatility and the news, and decides how much to buy: more on calm dips, less after spikes, nothing on bad news. It spends only from the allowance you grant on Hedera, asks for your signature on large buys through scheduled transactions, and writes every decision, with its reasons, to a public HCS topic. 

Anyone with a Hedera wallet can use it: connect, pick what to buy, how much and how often, approve a budget, and the hosted agent does the rest. No terminal, no account to create, no keys to hand over.

## How it works for you

1. **Connect** a Hedera wallet, such as HashPack.
2. **Approve a budget in USDC.** It stays in your wallet as a permission; nothing moves yet.
3. **Pick** what to buy (HBAR, or a token such as SAUCE), how much each time and how often.
4. **On schedule**, the agent takes one buy's worth of USDC, swaps it on SaucerSwap, and the HBAR or tokens land in your wallet.

Want more right now? **Buy now** asks the agent for a one-off buy from the same budget, on top of the schedule; it lands within a minute. A buy over your "ask me above" limit waits for you to tap **Review → Approve**. **Pause** stops new buys; **Stop** cancels the budget. Everything bought stays in your wallet. Your money is never deposited anywhere: the agent holds a buy's USDC only for the seconds between taking it and swapping it, and if the swap fails it goes straight back.

Built for the Hedera hackathon, **Smartest DeFi Agent** track.

## What is DCA?

Dollar-cost averaging means buying a fixed amount on a regular schedule, whatever the price, instead of buying everything at once. A fixed amount buys more tokens when the price is low and fewer when it is high, so you never have to guess the bottom.

Say you put $400 into HBAR, $100 a week (illustrative prices):

| Week | You spend | HBAR price | You get |
|---|---|---|---|
| 1 | $100 | $0.40 | 250 HBAR |
| 2 | $100 | $0.20 | 500 HBAR |
| 3 | $100 | $0.25 | 400 HBAR |
| 4 | $100 | $0.50 | 200 HBAR |
| **Total** | **$400** | | **1,350 HBAR** |

The average price over the four weeks was $0.34, but you paid about **$0.30** per HBAR ($400 ÷ 1,350), because the week-2 dip bought twice as many tokens. DCA manages timing risk; it does not remove market risk. If the price keeps falling you still lose, and in a steady climb buying everything up front would have done better.

Plain DCA spends the same amount every time. Dripwise varies each buy: more on calm dips, less after spikes or in high volatility, nothing on bad news, always inside your allowance. See [How it decides](#how-it-decides).

## What it does onchain

Every transaction the agent signs goes through the **Hedera Agent Kit** (`@hashgraph/hedera-agent-kit`): the core consensus, account and token tools, plus a custom Dripwise plugin for the SaucerSwap buy. The agent calls the tools straight from its rules, with no chat loop. Two kit features guard every money-moving call:

- **Dripwise Spend Policy** (a kit `AbstractPolicy`) refuses, before any transaction is built: a movement worth more than `DRIPWISE_MAX_ACTION_USD`, any token other than the funding USDC, any budget pull that pays someone other than the agent, and any allowance to anyone but SaucerSwap's router.
- **`HcsAuditTrailHook`** writes each money-moving tool call to a public audit topic, linked from the dashboard.

| Step | Hedera feature | Agent Kit tool |
|---|---|---|
| User saves a plan | A message on the open plans topic; the wallet that paid for it (`payer_account_id`) is the plan's owner, so there is no login | (user's wallet) |
| User grants a budget | `AccountAllowanceApproveTransaction.approveTokenAllowance` (USDC allowance to the agent, revocable) | (user's wallet) |
| User enables a token | `TokenAssociateTransaction`, once per token (not needed for HBAR) | (user's wallet) |
| Agent pulls one buy's worth | `TransferTransaction.addApprovedTokenTransfer` (USDC) | `transfer_fungible_token_with_allowance_tool` |
| Agent buys HBAR | SaucerSwap V2 `multicall(exactInput(USDC → WHBAR), unwrapWHBAR)`: native HBAR delivered straight to the user | `dripwise_saucerswap_buy_tool` (custom plugin) |
| Agent buys a token | SaucerSwap V2 `multicall(exactInput(USDC → WHBAR → token))`, delivered straight to the user | `dripwise_saucerswap_buy_tool` (custom plugin) |
| Large buy needs the user | `ScheduleCreateTransaction` of a USDC transfer; the user signs from the dashboard with `ScheduleSignTransaction` | `transfer_fungible_token_tool` with `schedulingParams` |
| Every decision is recorded | `TopicMessageSubmitTransaction` to the ledger topic (only the agent's key can write) | `submit_topic_message_tool` |
| User pauses or edits | A new plan message from the same wallet; the newest one wins | (user's wallet) |
| User taps Buy now | A `buy` message on the plans topic from the same wallet. The agent checks every 20 seconds (`DRIPWISE_MANUAL_SECONDS`), runs each request once (requests older than 30 minutes are ignored), trims it to the budget left and the daily limit, and buys without a second signature, since the request is one | (user's wallet), then the pull and buy tools above |
| Failed swap refund | `TransferTransaction` of the USDC back to the user | `transfer_fungible_token_tool` |
| First-run topics | `TopicCreateTransaction` (ledger, plans, audit) | `create_topic_tool` |
| First-run router access | The agent associates USDC and lets SaucerSwap's router spend it (`AccountAllowanceApproveTransaction`) | `associate_token_tool`, `approve_token_allowance_tool` |
| Audit trail | Every money-moving tool call, on its own topic | `HcsAuditTrailHook` |
| Agent identity | HCS-14 UAID, announced on the ledger topic and served at `/.well-known/agent.json` | `submit_topic_message_tool` |
| Pays for its own data (optional) | x402 on Hedera via `@x402/hedera`, from the agent's own account | |

## How it decides

Every cycle the agent reads every active plan. For each user whose buy is due, and each token in their plan (news is scored once per token and shared, so AI cost does not grow with users):

1. **Read.** The price is what $10 of USDC actually buys along the token's SaucerSwap V2 route (QuoterV2 over the JSON-RPC relay): USDC → WHBAR for HBAR, USDC → WHBAR → token otherwise. So it is what a buy would really pay, with no price API in between. HBAR/USD (CoinGecko, with the mirror node's exchange rate as a fallback) only prices the network fees. Headlines come from the RSS feeds of Cointelegraph, CoinDesk and Decrypt (or an x402 news endpoint), from the last 48 hours, filtered to the token's keywords and falling back to broad market news when nothing names it.
2. **Judge.** A small language model scores the headlines from -1 to 1 with a one-sentence reason. It never sees the budget and never outputs an amount.
3. **Size.** Plain, tested rules ([agent/core/policy.js](agent/core/policy.js)) turn the inputs into a multiplier on the user's amount:

   | Signal | Effect |
   |---|---|
   | Price ≥ 10% under its rolling mean | ×2 |
   | Price 5–10% under | ×1.5 |
   | Price 5–10% over | ×0.75 |
   | Price ≥ 10% over | ×0.5 |
   | High volatility | holds the dip boost at ×1.5, no boost into a rise |
   | News ≤ -0.5 | **skip** the buy, whatever the price |
   | News ≤ -0.2 | ×0.5 |
   | News ≥ 0.5 | ×1.25 |
   | Fewer than 6 price samples | price is ignored (stated in the reasons) |

   Capped at ×3, rounded to 0.25.
4. **Guard.** [agent/core/guard.js](agent/core/guard.js) can only shrink or hold a buy: the user's daily limit, the budget left, a dust minimum, and the user's ask-first limit that turns a buy into a scheduled transaction.
5. **Act and record.** Pull the USDC, swap (with a slippage floor from a fresh quote; a failed swap sends the USDC back), and publish the full record to HCS: inputs, score, multiplier, every reason, transaction IDs and what the decision cost (AI spend and network fees). The news itself goes out once per token per cycle as a `news` record (the model's one-line summary and up to five headlines with links, kept under one 1,024-byte HCS chunk), and each decision cites it by ID. The dashboard shows it under **What it read** on every activity row and in the approval review.

## Backtest

The same rules replayed on a year of daily closes (2025-12-05 to 2026-12-04, CoinGecko) against plain DCA at $10 a day. `pnpm backtest` reproduces it.

| | Plain DCA avg cost | Dripwise avg cost | Dripwise paid | Plain return | Dripwise return |
|---|---|---|---|---|---|
| HBAR | $0.08341 | $0.08198 | **1.8% less per token** | -43.5% | -42.6% |
| SAUCE | $0.01612 | $0.01550 | **4.0% less per token** | -54.8% | -52.9% |

Limits, stated plainly: price rules only (there is no archive of what the agent would have read, so news is held neutral); fees and slippage excluded for both; Dripwise spent more than plain DCA ($4,112 vs $3,660 on HBAR) because a falling year is mostly dips. It was a losing year for both strategies.

## Architecture

```
agent/
  run.js                 entry: loop forever, --once, --dry-run
  config.js, tokens.json operator settings and the tokens users can pick
  core/                  brain: stats, policy, guard, news, state, multi-user loop, first-run setup
  hedera/                adapter: Agent Kit setup (kit.js), the Dripwise kit plugin (plugin.js), quotes, swap, schedule, HCS, mirror reads
  scripts/               probe-prices
  data/                  setup.json (topic IDs, UAID) and state.json, written by the agent
  test/                  node:test suites (policy, guards, news parsing, ledger, Agent Kit transactions offline)
backtest/                replay + cached price data + results.json
src/
  app/                   landing, /dashboard, /api/account, /api/sentiment, /.well-known/agent.json
  components/dashboard/  connect, setup wizard, wallet checklist, home, activity with what it read, approvals
  components/wallet/     HashPack via @hashgraph/hedera-wallet-connect
  lib/sentiment.js       AIML scoring, shared by the agent and the site
  lib/plans.js           the plan format, clamped, shared by the agent and the site
  lib/funding.js         the stablecoin budgets are in (USDC per network), shared by the agent and the site
  lib/ledgerModel.js     folds HCS records into dashboard data (same code for preview and live)
```

The brain (`agent/core`) knows nothing about Hedera. Another chain is a new folder next to `agent/hedera` implementing quotes, swaps and the log.

## Using it

Open `/dashboard`, connect HashPack, and answer three short screens: how much each buy, what to buy and how often, and the budget in USDC (safety limits are folded away with sensible defaults). **Start** walks you through up to three wallet approvals: the USDC budget, turning a token on in your wallet (not needed for HBAR), and saving the plan. Afterwards the same page shows what you own, buys waiting for your OK, your activity with what the agent read, and buttons to buy now, pause, edit or stop (which cancels the budget). You need USDC in your wallet; buys past your balance are skipped until you top up.

Without a live agent on the server, the dashboard runs a preview with a sample wallet, so the whole flow can be tried without sending anything.

## Running the agent (operator, once)

```bash
pnpm install
cp .env.example .env.local
```

1. Create one testnet account at [portal.hedera.com](https://portal.hedera.com) (ECDSA) and put its ID and key in `DRIPWISE_AGENT_ACCOUNT_ID` and `DRIPWISE_AGENT_PRIVATE_KEY`. It pays the network fees for every user's buys and never holds their money.
2. Add `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` (cloud.reown.com) and `AIMLAPI_API_KEY`.
3. `pnpm agent`. On its first run it creates the ledger, plans and audit topics (through the Agent Kit) and the HCS-14 identity by itself, associates USDC and lets SaucerSwap's router spend it, and saves all of it to `agent/data/setup.json`, which the site reads.

**Stopping:** Ctrl+C lets a buy in progress finish first (a second Ctrl+C forces). If the agent is cut off anyway between taking a user's USDC and swapping it, the next start refunds it, but only if the USDC is still in the agent's account, so a buy that did swap is never refunded twice. Each one is recorded on HCS.

`pnpm agent:dry` runs one cycle on a sample plan without sending anything; `pnpm agent:probe` checks every token has a SaucerSwap route from USDC and prints what it costs.

**Mainnet:** the public relay (`mainnet.hashio.io`) refuses calls to SaucerSwap's quoter ("contract is blacklisted"), so no price can be read through it. Set `HEDERA_JSON_RPC` to another Hedera JSON-RPC relay, such as `https://295.rpc.thirdweb.com`, before running on mainnet, and check it with `pnpm agent:probe`.

**Behind a firewall:** if Hedera's node ports (50211/50212) are blocked or the mirror node answers 403, set `grpc_proxy` and `HTTPS_PROXY` in `.env.local` to an HTTP proxy. The agent scripts (`--use-env-proxy`) and the site (`src/instrumentation.js`) pick it up; leave both unset on a normal server. Testnet works on the public relay. Production: `pnpm build && pm2 start ecosystem.config.cjs` runs the agent and the site as two processes from the same folder.

## Tests

```bash
pnpm agent:test   # policy, guards, plans, buy-now, news parsing, ledger folding, Agent Kit transactions
pnpm build
```

## Costs

Each record carries its own costs. Sentiment on `gpt-5-nano` via AIML costs about $0.00004 per token per cycle; Hedera fees are fractions of a cent per transfer, swap and topic message. The operator's account pays the Hedera fees; every decision record carries what it cost. `DRIPWISE_MAX_USERS` caps how many plans run per cycle.
