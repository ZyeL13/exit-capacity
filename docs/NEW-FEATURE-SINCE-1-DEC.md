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
ATTENTION assessment, retro terminal UI. These are the base the new feature
builds on.

## What was removed (differentiation pass, 10 Dec 2026)

The seed was a monitoring agent: it watched mints over time and alerted on
deterioration. This entry is a trading decision tool: one inspection, seven
exit sizes, stress, risk — then the decision is the trader's. The
monitoring-agent identity was removed so a judge opening this repo sees a
Trading-track tool, not the AI Agents entry with extras:

- **Watchlist / monitoring / alerts** — removed entirely: `/api/watch`,
  `/api/watch/check`, `/api/watch/cron`, `lib/monitor.ts`, `lib/watch.ts`,
  `lib/watch-store.ts`, the MONITOR and ALERT page sections, the daily
  Vercel Cron (`vercel.json`), and the watch tables in `supabase/schema.sql`.
- **Agent interpretation panel** — removed entirely: `/api/interpret`,
  `lib/interpret.ts`, `lib/interpretation.ts`, and the AGENT INTERPRETATION
  panel (including its DeepSeek synthesis). The deterministic
  point-in-time interpretation text inside the assessment stays: it is
  fixed wording from the evidence, not an agent.
- **Snapshot storage** — removed entirely: `lib/snapshot.ts`,
  `lib/supabase.ts`, the `token_snapshots` table, and the
  `snapshotStorage` field on the report. The engine never used stored
  history; inspections are point-in-time and the only persistence left is
  the 60-second in-memory mint cache that `/api/quotes` needs to size
  extra exit sizes.
- **Homepage re-framed** around the trader's flow — FIND → SIZE THE EXIT →
  STRESS → RISK — with the exit simulator as the hero instead of the
  forensic dossier. The deterministic status, quote health, evidence, and
  risk profile stay; they are what the trader reads before entering.
- The monitoring-agent tests went with the code: the suite went from
  142 to 89 tests, and every removed test covered watch / monitor / alert /
  snapshot / interpretation behavior. No trading test was removed; the
  remaining 89 cover limits, budget, assessment, quotes, failure kinds,
  cache, market-cap tiers, the engine, the risk profile, and rendering.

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
  client, Jupiter quote client, deterministic assessment, retro terminal
  UI) is prior work and is not claimed as new anywhere in this repo, its
  README, or its submission copy. The seed's monitoring agent and
  interpretation panel were removed in the differentiation pass (see
  "What was removed" above) and are not claimed as new either.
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

- [x] `npm run typecheck` green in this repo (10 Dec 2026, evening WIB;
      re-run green after the differentiation pass below)
- [x] `npm test` green in this repo: 106/106 (11 Dec 2026, after the
      round-2 audit bounds fixes below — was 142/142 before the
      differentiation pass; the 53 removed tests all covered watch /
      monitor / alert / snapshot / interpretation behavior, listed in
      "What was removed" above; 3 more tests added by the round-2 audit
      fixes (89 → 92), 14 more by the bounds fixes (92 → 106))
- [x] `npm run build` green in this repo (10 Dec 2026, evening WIB;
      re-run after the search-path fix below; re-run again after the
      differentiation pass — routes are now only `/`, `/api/inspect`,
      `/api/quotes`, `/api/search`)
- [x] Live test on wSOL + one real long-tail token with real CoinGecko key
      (10 Dec 2026 ~19:2x WIB, local production server, Analyst key via
      server env only): wSOL OBSERVE, spot $60.0379, reserve $14.42M,
      risk 14 LOW; Fartcoin OBSERVE, spot $0.05848, reserve $3.65M,
      risk 20 LOW; search "Fartcoin" → 1 candidate; all 7 quotes
      available. Live fix: search first 404'd — `searchPools` passed
      `/onchain/search/pools` to a helper that already prefixes the
      `/onchain` base; fixed to `/search/pools` and the API test now
      asserts the exact path (no doubled prefix). (That run predates the
      differentiation pass, when snapshot storage still existed; the
      live run after the pass is recorded in the next bullet.)
- [x] Independent reference calculations for 4 scenarios (engine vs
      hand-computed vs Jupiter quote), discrepancies explained: Fartcoin
      $1,000 model, Fartcoin $10,000 model vs Jupiter, wSOL $1,000 model
      vs Jupiter, Fartcoin $1,000 reserve −25% stress. All match the
      engine to 10 decimal places. Jupiter's Fartcoin $10,000 quote
      ($9,969.10) beats the single-pool model ($9,945.57) because the
      router aggregates all pools; its wSOL $1,000 quote ($996.92) sits
      $2.94 below the frictionless model — real routing/fees the proxy
      does not model. Both directions are expected and labelled.
- [x] Live re-test after the differentiation pass (10 Dec 2026 ~19:5x WIB,
      local production server, Analyst key via server env only):
      removed routes all 404 (`GET /api/watch`, `POST /api/watch/check`,
      `GET /api/watch/cron`, `POST /api/interpret`); homepage carries the
      trader flow (FIND / SIZE THE EXIT / STRESS / RISK) with no watchlist
      or alert copy; report has no `snapshotStorage` field. wSOL 6.52s
      OBSERVE, spot $60.0379, reserve $14.46M, 20 pools, OHLCV 14 bars
      (vol 5.68%), risk 14 LOW, capacity $10,000, quotes $100 → $99.94,
      $1,000 → $999.14, $10,000 → $9,992.08. Fartcoin 6.22s OBSERVE, spot
      $0.05833, reserve $3.66M, 20 pools, OHLCV 14 bars (vol 8.95%),
      risk 20 LOW, capacity $10,000, quotes $100 → $100.29, $1,000 →
      $1,003.02, $10,000 → $10,025.06 (above-spot indicative quotes, as
      in the Phase 2 run). Extra-size quote via mint cache: Fartcoin
      $500 → $501.41 available. Search "Fartcoin" → 1 candidate.

## Round-2 audit fixes (10 Dec 2026, ~21:00 WIB)

Independent audit `exit-capacity-v0.1.0-audit-2026-12-10-round2_1_b38n.md`
(verdict REJECT) was right about its headline, and wrong about nothing
material. What it found, verified independently before fixing:

- **The remote tree did not match the local tree.** The differentiation
  pass deleted the monitoring files locally, but the GitHub snapshot
  push is ADDITIVE — it writes the paths in the manifest and never
  deletes paths absent from it. So the remote at `604e010` still held
  all 21 deleted files (watch/interpret routes, supabase stack,
  `vercel.json`, schema, deleted tests) and did not compile, while this
  repo's local tree was green. Fixed by deleting the 21 orphaned paths
  from the remote tree directly via the Git Data API (commit
  `e7e4fba`): remote tree now 47 blobs, 0 orphans, matching the local
  tree. Lesson recorded: every snapshot push must be followed by a
  remote-tree check (`remote-tree.py list`); a matching head SHA alone
  does not prove the tree matches.
- **H2 (interpret cache key) dies with the route deletion:**
  `/api/interpret` and `lib/interpret.ts` no longer exist anywhere.
- **M-NEW-1 (slippage tautology):** the capacity claim is corrected
  everywhere it appeared — model-based capacity is verified against
  the 2% model execution-cost cap only; the 1% slippage cap binds only
  with an independent live quote. Pinned by a test asserting
  model-vs-model capacity never binds on slippage.
- **M-NEW-2 (unknown execution cost scored as safest):**
  `lib/inspection.ts` now passes `largestImpactPct: null` when no size
  could be quoted or modelled, so the risk profile scores its 10-point
  unknown branch (all-missing token: 54 ELEVATED, not 44 MODERATE).
- **L-NEW-1:** volatility stress output is clamped at zero, so a >100%
  daily volatility cannot produce a negative stressed output.
- **Live re-test by yè, independent of the builder** (10 Dec ~21:01 WIB,
  local production server, Analyst key via server env only): wSOL
  OBSERVE, spot $59.98, reserve $14.53M, risk 11 LOW, capacity $10,000;
  Fartcoin OBSERVE, spot $0.05838, reserve $3.66M, risk 20 LOW,
  capacity $10,000, Jupiter quotes $100 → 100.12 USDC, $1,000 →
  1,001.57 USDC; search "Fartcoin" → 1 candidate; removed routes all
  404 live (`GET /api/watch`, `GET /api/watch/cron`,
  `POST /api/interpret`).
- Still open from round 1 (recorded, not blocking): F1 spoofable
  rate-limit IP, F8 no security headers, F6 pool page-size bound, F11
  base-URL override disclosure, L1 negative provider values.

## Round-2 audit fixes, part 2 (bounds) (11 Dec 2026, ~01:00 WIB)

Zyel: "Terapin batasan dulu" — apply the limits before the Vercel
deploy. Each finding below was verified against the current tree before
fixing. The watch/interpret/supabase findings (F2/F3/F5/F10, M2, R4)
are not in scope here: that code is already deleted everywhere.

- **F1 — spoofable rate-limit IP** (`lib/limits.ts:15`): `clientIp`
  now trusts `x-vercel-forwarded-for` only when `VERCEL=1` is set
  (Vercel sets it and overwrites the header itself). Anywhere else it
  never reads a forwarding header — an attacker can no longer forge
  `x-forwarded-for` to mint fresh buckets. Next.js route handlers
  expose no direct socket address, so non-Vercel requests share one
  fail-closed `direct` bucket (10 units/min across all clients — an
  intentional tradeoff, documented here). Pinned by
  `tests/limits.test.ts` (3 tests: Vercel header trusted + generic
  header ignored, off-Vercel headers ignored, spoofed headers cannot
  mint buckets). The 10 units/IP/min behavior is unchanged.
- **F6 — pool page-size bound** (`lib/coingecko.ts`): pool reads and
  search now send `per_page=20`; `fetchPoolOhlcv` processes at most
  100 rows (14 are requested); `cg()` reads upstream bodies through a
  stream capped at 1 MiB, with a content-length fast path — anything
  larger is rejected, never parsed. (The `per_page` parameter is
  best-effort — a provider that ignored it would just return its
  default page; the hard bounds are the row cap and the body cap.)
  Pinned by `tests/bounds.test.ts` (oversized body → 502 "too large",
  250-row OHLCV payload → exactly 100 bars).
- **F7 — unbounded body reads** (`lib/http.ts:14`): `readMint` now
  reads the body through a stream capped at 4 KiB; an oversized body
  is cancelled mid-read and answered 413. Normal bodies are unaffected
  (still 400 for invalid JSON/mint). Charge-before-validation is
  UNCHANGED: the route charges 1 unit before the body is read, so an
  oversized body still costs 1 unit — that is pre-existing behavior,
  kept deliberately so a flood of huge bodies cannot bypass the limiter
  by failing validation first.
- **F8 — security headers / Origin check** (`next.config.ts`,
  `lib/http.ts`, `app/api/inspect/route.ts`): `headers()` now emits
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: strict-origin-when-cross-origin`, and a
  conservative CSP (`default-src 'self'`, inline scripts/styles allowed
  because Next.js hydrates with them, no eval, no external hosts, no
  framing). `checkOrigin` runs on the POST route before charging: a
  present-but-foreign Origin is refused 403; a missing Origin (curl,
  server-to-server) stays allowed. Pinned by `tests/bounds.test.ts`
  (config header set asserted, foreign Origin → 403, matching Origin
  → reaches validation).
- **F11 — COINGECKO_BASE_URL override** (`lib/coingecko.ts:12`):
  no test used the override, so it is removed — the Pro base
  (`https://pro-api.coingecko.com/api/v3/onchain`) is hardcoded and the
  key header is always `x-cg-pro-api-key`. `.env.example` and the README
  updated to match. `tokenInfo.endpoint` disclosure is unchanged.
  Pinned by `tests/bounds.test.ts` (an evil `COINGECKO_BASE_URL` env
  value is ignored; the request still goes to the Pro base).
- **L1 — negative provider values** (`lib/coingecko.ts:23`):
  `numberOrNull` now returns null for negatives, so a negative price,
  reserve, volume, or market cap is missing data, never a value.
  `lib/token-info.ts` already rejected negatives (`numeric()` requires
  `n >= 0`), so the two parsers now agree. As a second line of
  defence, `buildRiskProfile` treats a negative `volumeToLiquidity`
  as unknown (6-point penalty) instead of the safest branch
  (`lib/risk-profile.ts`). Pinned by `tests/bounds.test.ts` (negative
  search values → null) and `tests/risk-profile.test.ts` (negative
  ratio → 6 points).
- **S2 — /api/quotes cold-slot bypass** (`app/api/quotes/route.ts`):
  the quotes route now acquires the cold slot like `inspect()` does, so
  concurrent quote requests cannot pile into the shared Jupiter queue
  and starve inspect quotes. A busy slot fails fast with 429; the UI
  already leaves that size model-only instead of inventing a quote.
  Pinned by `tests/bounds.test.ts` (held slot → 429, released → 200).
- **S3 — pool address in the OHLCV path** (`lib/coingecko.ts`):
  `fetchPoolOhlcv` validates the pool address with the same base58
  rules as mint validation (`lib/input.ts`) before interpolating it
  into the request path. An invalid address throws and the caller fails
  soft, since OHLCV is optional evidence. Pinned by
  `tests/bounds.test.ts` (invalid address never reaches the network).
- **S4 — search name caps** (`lib/coingecko.ts`): search candidate
  `name` and `topPoolName` now go through the same 100-char `tokenText`
  bound as `symbol`. Pinned by `tests/bounds.test.ts` (200-char
  provider names → at most 100 chars).
- Deliberately left open: nothing in this scope. The remaining
  round-1/round-2 notes that are still true but out of scope for this
  pass: the audit's INFO items (capacity probe imprecision, disclosed;
  `effectivePriceRatio` unused in production; search reads only page 1
  and counts distinct mints) and the L-NEW-1-adjacent `dailyVolatilityPct`
  chronological-bars assumption (safe on the live path, which sorts
  ascending in `fetchPoolOhlcv`).

## Visual identity redesign (13 Dec 2026)

The first EXIT CAPACITY build inherited EXIT PROTOCOL's visual identity
unchanged (same palette hex values, topbar/brand shell, hero tagline,
"FIELD CONSOLE" eyebrow) — the differentiation pass had removed the
monitoring features and changed copy, but never redesigned the look.
On 13 Dec 2026 the identity and layout were redesigned to be visibly a
different product:

- New identity: ink-navy base with electric-cyan accent and violet model
  proxy (EXIT PROTOCOL is sage-green on near-black), sans display type
  with mono numerals, rounded cards, a ladder-steps brand mark, and a
  new headline ("How much can you actually sell?"). The shared tagline
  and field-console eyebrow are gone; a test now guards against their
  return.
- Layout reorganized around the trading flow FIND → SIZE → STRESS →
  RISK → EVIDENCE. The seven-size exit ladder (live Jupiter quote vs
  reserve-curve model bars, capacity marker, beyond-capacity tags) is
  the centerpiece; stress scenarios are cards; the risk profile is a
  banded 0–100 gauge with factor bars; pool/holder/authority evidence
  is demoted to a compact strip plus a supporting-evidence section at
  the bottom.
- No API, engine, or disclosure changed: same routes, same calculations,
  same honesty labels (reserve is not executable depth, stress is a
  labelled proxy, risk score is a documented heuristic, model capacity
  verified against the 2% model cost cap only).
