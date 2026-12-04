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

Dripwise is an AI agent that dollar-cost averages into tokens on Hedera, sizing each buy from price, volatility and news sentiment, inside a user-granted allowance. Every decision is logged to an HCS topic. This app is the dashboard at dripwise.trade; the agent service will live alongside it.

## Code
* **Indentation:** 2 spaces, never tabs. No semicolons, single quotes (match existing files).
* **Package manager:** pnpm only (`pnpm add`).
* **Next.js 16.5 with Cache Components on.** Never read `Date.now()`, `Math.random()` or request data during render of a prerendered route: move it to an effect, or wrap the reader in `<Suspense>`. Do not export `runtime` or `revalidate` from routes.

## Styling
* **SCSS Modules only** (`Component.module.scss`), **BEM** class names, **`clsx`** for combining classes.
* **Tokens:** `src/styles/_tokens.scss`. Colors are `light-dark()` pairs; never hardcode a hex in a component. Add a raw `--x-light`/`--x-dark` pair plus a semantic token instead.
* **Theme:** the system preference is the default. `ThemeToggle` only rewrites `<meta name="color-scheme">`; `:root:has(meta…)` maps it to `color-scheme`. Do not add class-based `.dark` styling.
* **Type:** Instrument Serif for display (`h1`–`h3`), Geist for body, Geist Mono with the `.num` class for every figure.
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

## Data
* `src/lib/preview.js` is sample data. Any surface that renders it must say "Preview". Replace with HCS and Mirror Node reads as the agent lands.

## Words
* **onchain / offchain**, never hyphenated.
* Use `Intl` (`src/lib/format.js`) for money, percentages and relative time.

## Git
* Conventional Commits (`feat:`, `fix:`, `chore:`, `refactor:`). Work on `main`.
