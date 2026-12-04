# Dripwise

**An AI agent that DCAs for you, and shows its reasoning.** · [dripwise.trade](https://dripwise.trade)

Dripwise buys the tokens you choose on a schedule. Each cycle it reads the pool price, recent volatility and the news, and decides how much to buy: more on calm dips, less after spikes, nothing on bad news. It spends only from an allowance you grant on Hedera, asks for your signature on large buys through scheduled transactions, and writes every decision, with its reasons, to a public HCS topic.

Built for the Hedera hackathon, **Smartest DeFi Agent** track.

## What it does onchain

| Step | Hedera feature |
|---|---|
| Owner grants a budget | `AccountAllowanceApproveTransaction` (native HBAR allowance, revocable) |
| Agent pulls one buy's worth | `TransferTransaction.addApprovedHbarTransfer` |
| Agent buys the token | SaucerSwap V2 `multicall(exactInput, refundETH)`, tokens delivered straight to the owner |
| Large buy needs the owner | `ScheduleCreateTransaction`; owner signs from the dashboard with `ScheduleSignTransaction` |
| Every decision is recorded | `TopicMessageSubmitTransaction` to the ledger topic (only the agent's key can write) |
| Owner pauses the agent | A message on the control topic (only the owner's key can write) |
| Agent identity | HCS-14 UAID, announced on the ledger topic and served at `/.well-known/agent.json` |
| Pays for its own data (optional) | x402 on Hedera via `@x402/hedera`, from the agent's own account |

## How it decides

Every cycle, for each token in the plan:

1. **Read.** The price comes from the SaucerSwap V2 pool itself (QuoterV2 over the JSON-RPC relay), quoted for a realistic size, so it is what a buy would actually pay. HBAR/USD comes from CoinGecko with the mirror node's exchange rate as a fallback. Headlines come from public RSS (or an x402 news endpoint), filtered to the token, falling back to broad market news.
2. **Judge.** A small language model scores the headlines from -1 to 1 with a one-sentence reason. It never sees the budget and never outputs an amount.
3. **Size.** Plain, tested rules ([agent/core/policy.js](agent/core/policy.js)) turn the inputs into a multiplier on the base buy:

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
4. **Guard.** [agent/core/guard.js](agent/core/guard.js) can only shrink or hold a buy: the daily cap, the allowance left, a dust minimum, the owner's pause, and the approval threshold that turns a buy into a scheduled transaction.
5. **Act and record.** Pull, swap (with a slippage floor from a fresh quote; a failed swap refunds the owner), and publish the full record to HCS: inputs, score, multiplier, every reason, transaction IDs and what the decision cost (AI spend and network fees).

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
  config.js, tokens.json the plan (tokens, weights, news keywords) and limits
  core/                  chain-agnostic brain: stats, policy, guard, news, state, loop
  hedera/                adapter: network constants, quotes, swap, schedule, HCS, mirror reads
  scripts/               probe-prices, create-topics, register-identity
  test/                  node:test suites (policy, guards, news parsing, ledger)
backtest/                replay + cached price data + results.json
src/
  app/                   landing, /dashboard, /api/sentiment, /.well-known/agent.json
  components/dashboard/  overview, decision feed, approval queue, owner panel
  components/wallet/     HashPack via @hashgraph/hedera-wallet-connect
  lib/sentiment.js       AIML scoring, shared by the agent and the site
  lib/ledgerModel.js     folds HCS records into dashboard data (same code for preview and live)
```

The brain (`agent/core`) knows nothing about Hedera. Another chain is a new folder next to `agent/hedera` implementing quotes, swaps and the log.

## Setup

```bash
pnpm install
cp .env.example .env.local
```

1. Create two testnet accounts at [portal.hedera.com](https://portal.hedera.com): one for the agent (ECDSA), one owner (your HashPack wallet). Fund both from the faucet. Fill in `DRIPWISE_AGENT_*` and `DRIPWISE_OWNER_ACCOUNT_ID`.
2. `pnpm agent:probe` checks the configured tokens have SaucerSwap pools (read-only, no account needed).
3. `pnpm agent:topics` creates the ledger and control topics; add the printed IDs.
4. `pnpm agent:identity` creates the HCS-14 UAID and announces it; add `DRIPWISE_UAID`.
5. Add `AIMLAPI_API_KEY` for sentiment and `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` for the dashboard wallet.
6. `pnpm dev`, open `/dashboard`, connect HashPack as the owner, **Associate tokens**, then **Set** an allowance.
7. `pnpm agent:dry` runs one cycle without sending anything; `pnpm agent:once` runs one real cycle; `pnpm agent` runs continuously.

Production: `pnpm build && pm2 start ecosystem.config.cjs` runs the agent and the site as two processes.

## Tests

```bash
pnpm agent:test   # policy, guards, news parsing, ledger folding
pnpm build
```

## Costs

Each record carries its own costs. Sentiment on `gpt-5-nano` via AIML costs about $0.00004 per token per cycle; Hedera fees are fractions of a cent per transfer, swap and topic message. The dashboard sums both under **Cost to run**.
