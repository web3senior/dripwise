# Dripwise

**An AI agent that DCAs for you, and shows its reasoning.** · [dripwise.trade](https://dripwise.trade)

Dripwise buys the tokens you choose on a schedule. Each cycle it reads price, volatility and the news, and decides how much to buy: more on calm dips, less after spikes, nothing on bad news. It spends only from an allowance you grant on Hedera, asks for your signature on large buys through scheduled transactions, and writes every decision to a public HCS topic.

> Status: dashboard and design system are in place, running on preview data. The agent service (Hedera adapter, SaucerSwap swaps, HCS logging) is next.

## Stack

- Next.js 16.5 (App Router, Cache Components), React 19
- SCSS Modules with BEM, `light-dark()` design tokens, system-first light/dark theme
- Shared primitives ported from Hup: `NativeDialog`, `NativePopover`, `Tooltip`, `Loading`, `NextToast`, `ToggleSwitch`, `ProgressBar`, and more
- AIML API through the `openai` SDK for news sentiment

## Setup

```bash
pnpm install
cp .env.example .env.local   # fill in AIMLAPI_API_KEY and AGENT_API_SECRET
pnpm dev
```

## Layout

```
src/app/               landing (/), dashboard (/dashboard), api/sentiment
src/components/ui/     shared primitives
src/components/site/   header, footer, wordmark
src/components/dashboard/
src/lib/               ai.js (model client), format.js (Intl), preview.js (sample data)
src/styles/            tokens and reset
```

## Sentiment API

`POST /api/sentiment` with `Authorization: Bearer $AGENT_API_SECRET`

```json
{ "token": "HBAR", "headlines": ["..."] }
```

Returns `{ score, reason, model, creditsUsed }`, where `score` is in -1..1. The score is advice to the sizing rules; it never sets an amount.
