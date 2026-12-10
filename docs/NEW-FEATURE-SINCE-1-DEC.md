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
   and demo video for the Trading track. (Rebrand + README done 10 Dec
   2026; screenshots and demo video are pending retakes — out of scope
   for this build, not claimed as done.)

## What is reused from the seed (prior work, not new)

CoinGecko Pro Onchain client (token / pools / `/info`), Jupiter v2 `/order`
quote-only client with the 0.5 RPS queue, deterministic OBSERVE / ELEVATED
ATTENTION assessment, Supabase snapshots, watchlist/monitoring, bounded LLM
interpretation panel, retro terminal UI. These are the base the new feature
builds on.

## Compliance

Official Long Tail rules (Superteam listing, verified 10 Dec 2026):

> "One project, one track. A team may enter several tracks with different projects and win once per track."
>
> "An existing project may enter only with a new, clearly separate feature built from 1 Dec, which the README must describe."

FAQ: "Can I enter more than one track? Yes, with a different project in each."

This entry relies on the **new-feature clause**. Stated plainly, without
hiding the shared base:

- This repository is seeded from **EXIT PROTOCOL**, the AI Agents track
  entry built 8–9 Dec 2026 and submitted 9 Dec 2026. The seed (base
  client, Jupiter quote client, deterministic assessment, monitoring,
  interpretation panel, retro terminal UI) is prior work and is not
  claimed as new anywhere in this repo, its README, or its submission copy.
- What is new here — and only this — is the feature listed in
  "What is new in this repository" above: the isolated calculation
  engine, seven exit sizes with estimate-vs-quote comparison, liquidity
  stress test, 0–100 exit risk profile, name/symbol search, and the
  EXIT CAPACITY rebrand with Trading-track submission assets. All of it
  was built starting 10 Dec 2026, inside the hackathon window.
- The README describes the seed and the new feature separately, in the
  same terms as this file.
- The submission decision is pending an organizer check. Nothing in this
  file claims the entry is already accepted as compliant.

## Verification status

- [x] `npm run typecheck` green in this repo (10 Dec 2026, evening WIB)
- [x] `npm test` green in this repo: 142/142 (seed 107 + engine 18 +
      risk profile 8 + API contract 5 + UI render 4)
- [x] `npm run build` green in this repo (10 Dec 2026, evening WIB;
      re-run after the search-path fix below)
- [x] Live test on wSOL + one real long-tail token with real CoinGecko key
      (10 Dec 2026 ~19:2x WIB, local production server, Analyst key via
      server env only): wSOL OBSERVE, spot $60.0379, reserve $14.42M,
      risk 14 LOW; Fartcoin OBSERVE, spot $0.05848, reserve $3.65M,
      risk 20 LOW; search "Fartcoin" → 1 candidate; all 7 quotes
      available. Live fix: search first 404'd — `searchPools` passed
      `/onchain/search/pools` to a helper that already prefixes the
      `/onchain` base; fixed to `/search/pools` and the API test now
      asserts the exact path (no doubled prefix). Snapshots were
      "skipped" in the live run (no Supabase vars in the test server).
- [x] Independent reference calculations for 4 scenarios (engine vs
      hand-computed vs Jupiter quote), discrepancies explained: Fartcoin
      $1,000 model, Fartcoin $10,000 model vs Jupiter, wSOL $1,000 model
      vs Jupiter, Fartcoin $1,000 reserve −25% stress. All match the
      engine to 10 decimal places. Jupiter's Fartcoin $10,000 quote
      ($9,969.10) beats the single-pool model ($9,945.57) because the
      router aggregates all pools; its wSOL $1,000 quote ($996.92) sits
      $2.94 below the frictionless model — real routing/fees the proxy
      does not model. Both directions are expected and labelled.
