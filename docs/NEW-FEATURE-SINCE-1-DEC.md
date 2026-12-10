# New feature built for EXIT CAPACITY (since 1 December 2026)

EXIT CAPACITY is a separate entry in the Trading & Financial Markets track of
the CoinGecko x Superteam Long Tail hackathon (1–15 Dec 2026). It is seeded
from the EXIT PROTOCOL tree (local freeze `2a35a50`, Phases 1–6.2, built 8–9 Dec
2026 for the AI Agents track, submitted 9 Dec 2026). The seed is the base
only. The work below is the new feature built for this entry, starting
10 Dec 2026. Everything in this file is new in this repository; the seed
itself is prior work and is not claimed as new.

## What is new in this repository

1. **Isolated calculation engine** (`lib/exit-math.ts`, new): effective
   execution price, execution cost in USD, price impact vs a defined
   reference price, slippage vs the quoted execution price — each computed
   separately, with unit tests for zero/missing/stale inputs and token
   decimals. No business logic in React components.
2. **Seven exit sizes** ($100 / $250 / $500 / $1,000 / $2,500 / $5,000 /
   $10,000) via Jupiter Swap API v2 `/order` (quote-only), up from the
   seed's three ($100 / $1,000 / $10,000). Estimate-vs-quote comparison
   table per size.
3. **Liquidity stress test** (new, real scenarios): reserve −10% / −25% /
   −50%, volume deterioration, and volatility stress from pool OHLCV.
   Stress outputs are a clearly-labelled reserve-curve proxy; the live
   Jupiter quote stays the unstressed baseline beside them. Hypothetical
   scenarios are never presented as market events or as quotes.
4. **Exit risk profile 0–100** (new, deterministic heuristic, labelled as
   such): factors are pool liquidity, 24h volume, volume-to-liquidity ratio,
   recent volatility (from OHLCV), pool age, liquidity consistency,
   execution cost relative to position size, and data freshness. Score,
   classification, contributing factors, and calculation explanation are
   shown. The seed deliberately calculated no risk score; this score is the
   new, explicitly documented heuristic for this entry and is not a
   statistically validated model.
5. **Token search by name/symbol** via CoinGecko `/onchain/search/pools`,
   in addition to the seed's mint-address search, with disambiguation when
   one symbol matches many mints.
6. **Rebrand + submission assets**: EXIT CAPACITY name, README sections
   "How CoinGecko API is used" / "How Solana is used", fresh screenshots
   and demo video for the Trading track.

## What is reused from the seed (prior work, not new)

CoinGecko Pro Onchain client (token / pools / `/info`), Jupiter v2 `/order`
quote-only client with the 0.5 RPS queue, deterministic OBSERVE / ELEVATED
ATTENTION assessment, Supabase snapshots, watchlist/monitoring, bounded LLM
interpretation panel, retro terminal UI. These are the base the new feature
builds on.

## Verification status

- [ ] `npm run typecheck` green in this repo
- [ ] `npm test` green in this repo (seed suite: 107 tests)
- [ ] `npm run build` green in this repo
- [ ] Live test on wSOL + one real long-tail token with real CoinGecko key
- [ ] Independent reference calculations for ≥3 scenarios (engine vs
      hand-computed vs Jupiter quote), discrepancies explained
