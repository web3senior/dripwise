<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Dripwise conventions

Dripwise is an AI agent that dollar-cost averages a user's USDC into HBAR (or tokens) on Hedera, sizing each buy from price, volatility and news sentiment, inside a user-granted USDC allowance. Every decision is logged to an HCS topic. This app is the dashboard at dripwise.trade; the agent service will live alongside it.

## Code
* **Indentation:** 2 spaces, never tabs. No semicolons, single quotes (match existing files).
* **Package manager:** pnpm only (`pnpm add`).
* **Next.js 16.5 with Cache Components on.** Never read `Date.now()`, `Math.random()` or request data during render of a prerendered route: move it to an effect, or wrap the reader in `<Suspense>`. Do not export `runtime` or `revalidate` from routes.

## Styling
* **SCSS Modules only** (`Component.module.scss`), **BEM** class names, **`clsx`** for combining classes.
* **Tokens:** `src/styles/_tokens.scss`. Colors are `light-dark()` pairs; never hardcode a hex in a component. Add a raw `--x-light`/`--x-dark` pair plus a semantic token instead.
* **Theme:** the system preference is the default. `ThemeToggle` only rewrites `<meta name="color-scheme">`; `:root:has(meta…)` maps it to `color-scheme`. Do not add class-based `.dark` styling.
* **Type:** the Next.js defaults only: Geist (`--font-geist-sans`) for headings and body, Geist Mono with the `.num` class for every figure. No other font families.
* **Look:** quiet and premium. Warm paper and ink, one deep green accent, hairline borders, generous space. No gradients on surfaces, no drop shadows beyond `--shadow-soft`, no emoji in UI.

## Shared primitives (ported from Hup)
* **Modals:** always `src/components/ui/NativeDialog.jsx`. Only `display` goes under `&[open]`; everything else on the base selector. A nested dialog must `stopPropagation()` in its `onClose`/`onCancel`.
* **Menus, tooltips:** `NativePopover` / `Tooltip`.
* **Spinners:** only from `src/components/Loading.jsx` (loading-dev). **Motion:** `cube-motion` (`Rise`, `Reveal`, `Morph`). **Toasts:** `toast()` from `NextToast`.
* **Buttons:** `ui/Button` (renders a Link when given `href`).

## AI
* `src/lib/ai.js` talks to AIML API through the `openai` SDK (same provider as Hup). Server-only.
* Every AI route requires `Authorization: Bearer $AGENT_API_SECRET`. Never ship an unauthenticated proxy onto a paid key.
* The model only scores news. Amounts come from plain, tested sizing rules, never from model output.

## Agent
* `agent/` is plain Node ESM (the package is `"type": "module"`), run with `node`, tested with `node --test agent/test/`.
* `agent/core` is chain-agnostic and must not import from `agent/hedera`; the loop receives Hedera functions through `ctx.chain`.
* Sizing rules (`policy.js`) and guards (`guard.js`) are pure and fully tested. Guards may only shrink or hold a buy. Any rule change needs a test and a README table update.
* Code shared by the agent and the site lives in `src/lib` with no `@/` imports and no `server-only` (`sentiment.js`, `ledgerModel.js`, `plans.js`, `funding.js`).
* Budgets are in the funding stablecoin from `src/lib/funding.js` (USDC). Every buy routes through WHBAR on SaucerSwap; HBAR itself is a `native` token in `tokens.json`, delivered with `unwrapWHBAR`.
* Every agent action is published to HCS with its reasons and costs. Never act silently.
* Every transaction the agent signs goes through the Hedera Agent Kit (`agent/hedera/kit.js`): use a core tool, or add a `BaseTransactionTool` to `agent/hedera/plugin.js`. Never build and execute a raw SDK transaction from the agent, or it skips the spend policy and the audit hook.
* `kit.run()` throws on failure (the kit itself returns failures as results). New money-moving tools go in `MONEY_TOOLS` so the policy and the audit hook cover them.
* `agent/test/kit.test.js` checks the built transactions offline in `AgentMode.RETURN_BYTES`; extend it with any new tool.

## Data
* Users never touch a terminal. Plans are messages on the open plans topic, owned by the paying wallet; `src/lib/plans.js` clamps every field, so a hand-written message can never exceed what the form allows.
* The agent creates its topics and identity on first run (`agent/core/setup.js` → `agent/data/setup.json`). Never add a setup step that makes the operator copy IDs by hand.
* The dashboard reads the HCS topics through the mirror node (`src/lib/ledger.js`, cached 15s; a wallet's own plan is read fresh). Without a setup it shows `src/lib/preview.js`, which is HCS-shaped and must be labeled "Preview".
* Charts use the validated `--chart-*` tokens; rerun the dataviz palette validator if you change them.

## Words
* **onchain / offchain**, never hyphenated.
* Use `Intl` (`src/lib/format.js`) for money, percentages and relative time.

## Git
* Conventional Commits (`feat:`, `fix:`, `chore:`, `refactor:`). Work on `main`.
