# EXIT CAPACITY

Know your exit before you enter. A read-only exit-sizing terminal for Solana tokens. Find a token, size the exit across seven amounts, compare model estimates against live Jupiter quotes, stress the exit against thinner liquidity, and read a documented 0–100 exit risk profile beside the deterministic status. No swaps, no signing, no wallet connection, no execution. Nothing is stored between inspections.

## Compliance — what this entry is

This repository is seeded from **EXIT PROTOCOL**, the AI Agents track entry built 8–9 Dec 2026 and submitted 9 Dec 2026. The seed (base client, Jupiter quote client, deterministic assessment, retro terminal UI) is prior work and is not claimed as new here.

This entry relies on the Long Tail new-feature clause: *"An existing project may enter only with a new, clearly separate feature built from 1 Dec, which the README must describe."* The new feature — built from 10 Dec 2026 — is exactly what `docs/NEW-FEATURE-SINCE-1-DEC.md` lists: the isolated exit calculation engine, seven exit sizes with estimate-vs-quote comparison, the liquidity stress test, the 0–100 exit risk profile, name/symbol search, and this rebrand. The delta is documented in `docs/NEW-FEATURE-SINCE-1-DEC.md` and disclosed in the submission description.

## Trader flow

1. **FIND** — paste a mint, or search by token name/symbol. A search that matches several mints shows a disambiguation list and never silently picks one. Inspection gathers CoinGecko token, pool, holder, authority, and market evidence, plus daily pool OHLCV for volatility and consistency. Relative reserve bars keep pool context visible with the **both sides** qualifier beside the number.
2. **SIZE THE EXIT** — seven hypothetical exits: $100 / $250 / $500 / $1,000 / $2,500 / $5,000 / $10,000. Live Jupiter quote-only requests into USDC, sized from CoinGecko spot, beside model estimates from the reserve curve. The three core sizes ($100 / $1,000 / $10,000) arrive with the inspection; the four extra sizes are quoted one at a time afterwards with progress shown. Each size shows availability, output, route evidence, and **Difference vs CoinGecko spot**, with absolute **above/below** wording. The **estimate-vs-quote table** separates model impact, slippage vs the model, execution cost, and fees. **EXIT CAPACITY** is the largest size verified within 2% model execution cost (model-based, binary search). The 1% slippage cap binds only when a live quote is compared against the model; per-size slippage vs the model is shown in the table.
3. **STRESS** — the liquidity stress selector applies reserve −10% / −25% / −50%, volume deterioration, and 1σ volatility scenarios to the clearly-labelled reserve-curve proxy, with the live Jupiter quote kept as the unstressed baseline beside it. Stressed numbers are never quotes and never market events.
4. **RISK** — OBSERVE / ELEVATED ATTENTION / INSUFFICIENT DATA, headline, prominent **QUOTE HEALTH** for each exit size, **Evidence detected**, and plain-language **Interpretation**. Expand the observations for sources and limitations. Below it, the **EXIT RISK PROFILE** (0–100, LOW / MODERATE / ELEVATED / SEVERE) shows its contributing factors and calculation. It is a deterministic heuristic, explicitly labelled as not validated, and it is additive only: it never changes the status above.

The EVIDENCE section (below RISK) holds the dossier with sticky **OVERVIEW / POOL EVIDENCE / DATA NOTES** tabs. They organize inspection evidence; the four trader steps remain visible in order above it. Use Left/Right or Home/End when a tab has focus. Below 700px, the full pool ledger uses cards with the same pool, DEX, reserve, and volume evidence; primary metrics and holder/authority facts use two columns. Assessment observations are numbered. Jupiter exit quotes, comparisons, stress, and the risk profile retain their own sections.

The overview pins the primary pool first, followed by up to five other pools; its bars scale against the largest shown reserve. The full ledger retains all returned pools in their original order. **LOAD wSOL / BLESS / POPCAT** fill the mint input without bundled market figures.

## Demo video and screenshots

Recorded against the live app on 14 Dec 2026 (~06:28–06:32 WIB), after the 13 Dec visual-identity redesign (ink-navy/cyan identity, "How much can you actually sell?" hero, exit-ladder centerpiece, stress scenario cards, risk gauge). Figures below are that recording-time observation; live figures drift, so re-inspect for current numbers. The demo walks FIND → SIZE THE EXIT (seven sizes on the exit ladder, estimate vs quote) → STRESS (reserve −25%) → RISK for BLESS, then contrasts POPCAT in the same market-cap tier: BLESS ($24,691,499.95 market cap, $4,622.02 primary reserve) quoted 716.930243 USDC for a $1,000 exit (28.3070% below spot) and 1,908.947968 USDC at $10,000 (80.9105% below spot), risk profile 52/100, ELEVATED ATTENTION, with model exit capacity unavailable (even the $100 size exceeds the cost caps); POPCAT ($23,972,333.22 market cap, $1,956,712.27 primary reserve) quoted 9,936.09074 USDC at $10,000 (0.6391% below spot), risk profile 26/100, OBSERVE, capacity $10,000. Captions in the video are written from the recorded frames. Quotes are indicative at their timestamps and are not guaranteed execution; stressed numbers are a labelled proxy, never quotes.

- [Demo video (2:01, MP4)](docs/exit-capacity-demo.mp4)
- [Landing](docs/screenshots/01-landing.png) · [BLESS token strip (FIND)](docs/screenshots/02-bless-find.png) · [BLESS exit ladder, seven sizes](docs/screenshots/03-bless-size-exit.png) · [BLESS stress, reserve −25%](docs/screenshots/04-bless-stress-reserve-25.png) · [BLESS risk profile](docs/screenshots/05-bless-risk.png) · [POPCAT seven exit sizes](docs/screenshots/06-popcat-size-exit.png)
- Mobile 390px: [landing](docs/screenshots/07-mobile-390-landing.png) · [BLESS size the exit](docs/screenshots/08-mobile-390-bless-size.png)

## Market-cap test categories

**Market cap is a grouping only, never a direct liquidity indicator. Categories do not rank tokens or assign a score.** Every new inspection includes `marketCapTier`, computed only from the already-returned CoinGecko `token.marketCapUsd`. The API report carries the tag; no extra request or storage is required. Assessment rules keep using their existing evidence.

| Market-cap tier | Exact USD interval |
| --- | --- |
| `<$100K` | 0 ≤ market cap < 100,000 |
| `$100K–$500K` | 100,000 ≤ market cap < 500,000 |
| `$500K–$1M` | 500,000 ≤ market cap < 1,000,000 |
| `$1M–$5M` | 1,000,000 ≤ market cap < 5,000,000 |
| `$5M–$10M` | 5,000,000 ≤ market cap < 10,000,000 |
| `$10M–$50M` | 10,000,000 ≤ market cap ≤ 50,000,000 |
| `>$50M` | market cap > 50,000,000 |
| `unknown` | Missing/null, non-finite, or negative market cap; never inferred from price, reserves, volume, or fully diluted valuation. |

The **MARKET CAP COMPARISON** strip is labelled **test-category distribution** and highlights only the current inspection's tier. Other categories have no test history shown; an unknown tier highlights none. It reads the report already on the page and performs no fetch or history read. It does not claim completion of the coordinator's multi-token demo matrix.

## Setup

Use Node.js 22 or 24, `npm install`, and the placeholders in [`.env.example`](.env.example). Configure the existing **server-only** variable `COINGECKO_API_KEY` in the runtime environment. Never use browser/public variables for service credentials. `npm run dev` starts the console; `npm run build && npm run start` serves production locally.

For a clean checkout and offline verification:

```bash
git clone https://github.com/ZyeL13/exit-capacity.git
cd exit-capacity
npm install
npm run typecheck
COINGECKO_API_KEY=placeholder npm run build
npm test
```

The placeholder value above is sufficient for compilation and offline tests. Running an inspection requires a working provider configuration. Supply runtime values through the server environment or an ignored `.env.local` based on `.env.example`.

This app stores nothing. Inspections are point-in-time; the only persistence is a **60-second in-memory mint cache** (max 64 entries) so `/api/quotes` can size extra exit sizes from the inspected spot price and decimals. Restarting the server clears it. There is no watchlist, no monitoring, no alerts, and no database — the seed's monitoring agent was removed in the differentiation pass (see `docs/NEW-FEATURE-SINCE-1-DEC.md`).

## APIs and reliability

| Endpoint | Behavior |
| --- | --- |
| `POST /api/inspect` | JSON `{ "address": "<Solana mint>" }`; full evidence, three core quote sizes, seven model estimates, exit capacity, risk profile, and OHLCV. |
| `GET /api/search?q=<name or symbol>` | CoinGecko pool search grouped by mint (max 8 mints, best reserve first); 400 for queries outside 2–100 characters. Never picks a mint silently. |
| `GET /api/quotes?mint=<mint>&size=<100–10000>` | One extra-size Jupiter quote for an already-inspected mint; 404 when no cached inspection exists. |

All endpoints use `no-store` responses. Invalid/non-JSON POST bodies and invalid base58 input return HTTP 400. Typed not-found errors map to 404. Inspection timeout returns JSON HTTP 408 with **"Inspection timed out, retry shortly."** instead of waiting for a platform 504.

An inspect has **one 9,000 ms response budget**, including queue waits and upstream reads. All three CoinGecko reads start together and each uses at most 8,000 ms. Jupiter quotes start as soon as the token response supplies spot price and decimals, while pools and optional `/info` continue concurrently. Only missing token decimals require waiting for the `/info` fallback. Each Jupiter request uses at most **3,000 ms**, with starts paced **2,100 ms** apart through the shared queue. The OHLCV fetch runs concurrently with the quotes and fails soft. Complete pool evidence is attached to the quotes before assessment. `maxDuration` remains **10 seconds**.

H1 defenses require no paid service:

- Shared per-IP limit of **10 request units per minute**: inspect, search, and each quote cost 1. HTTP 429 includes Retry-After for this limit.
- **60-second per-mint in-memory cache**, max 64 entries. A cache hit returns the same observation; it is not a new inspection.
- One cold inspection per process rejects competing cold work with HTTP 429 instead of growing a quote backlog.

IP limits, the cold-work guard, Jupiter pacing, and the mint cache are **per serverless instance** and reset on restart; multiple instances can weaken their protection. Vercel controls its forwarded-IP header; other deployments must use trusted forwarding. No distributed inspect limiter is claimed.

## Limitations

- **Per-instance admission limits.** The [fixed-window limiter](lib/limits.ts) allows 10 request units per IP per 60-second window, with a 2,000-IP map. Traffic can spend 10 units just before a window resets and another 10 just after; a full map rejects new IPs until entries expire. One cold inspection occupies the instance's slot; competing cold work immediately returns HTTP 429. The IP-limit 429 includes `Retry-After`; the cold-slot busy response has no retry header. Cache and pacing state also reset on restart.
- **Nothing is stored.** There is no history to compare against. A later inspection is a fresh point in time; the app cannot tell you what changed since the last one unless you compare the two reports yourself.
- **Cold requests have limited time margin.** The [response budget](lib/budget.ts) is 9,000 ms against a 10-second function duration. Coordinator Phase 4 cold runs took about **5.5–6.1 seconds** (wSOL 5.52 s, BLESS 5.64 s, POPCAT 6.13 s); these are prior observations, not a latency guarantee.
- **Pool and authority evidence has bounded coverage.** The [provider query](lib/coingecko.ts) reads only the first page of up to 20 pools. Absence from that page does not prove pool closure. Pool reserves include both sides; the token-total reserve is a separate provider field, not an app-computed pool sum or executable depth. Holders and mint/freeze authorities come from provider `/info`; the app does not independently inspect Solana mint accounts or Token-2022 extensions.
- **Quotes have explicit failure categories.** [Jupiter](lib/jupiter.ts) records `no-route`, `timeout-or-unreachable`, `rate-limited`, `missing-sizing-data`, `invalid-sizing`, `invalid-response`, `service-rejected`, or `not-applicable`. HTTP 400/404 can mean no route or an invalid request; invalid JSON is classified as timeout/unreachable. An unavailable quote does not establish that selling is impossible. Quotes are time-sensitive, and the spot comparison can include fees, routing, timing, and stale prices.
- **Model estimates, capacity, and stress are proxies, not quotes.** The reserve-curve model assumes a constant-product pool split 50/50 by value at CoinGecko spot; real pools use other curves, concentrated ranges, and multiple routes, so the model can differ from the live quote by a wide margin. Exit capacity is model-based and verified only at whole-dollar sizes. Stress scenarios model reserve and volume changes as a reserve haircut and an adverse 1σ move — stated assumptions, not measured relationships — and stressed numbers are never quotes. The risk profile is a deterministic heuristic with unvalidated weights; missing data scores partial penalties (unknown is treated as risk, never safety).
- **The assessment rules are transparent, uncalibrated heuristics**; market-cap categories never determine liquidity health.

## Deterministic assessment rules

No pools or a null primary reserve → **INSUFFICIENT DATA**, even when volume is present. Otherwise attention is triggered by reserve **< $10,000**, provider-reported live mint/freeze authority, a positive honeypot flag, or **turnover >5× AND (primary reserve <$100,000 OR ≤2 returned pools)**. Exactly 5× does not trigger. System Program and the recognized incinerator authority are treated as unusable/revoked; missing authority remains unknown. OBSERVE means no configured attention threshold fired; it does not guarantee sellability. These heuristics are transparent and uncalibrated.

Quote health is a separate conclusion and does not change that status. Each missing size retains `failureKind` and its human-readable reason: no route (HTTP 400/404, provider route error, or no positive output), timeout/unreachable (including invalid JSON), rate limit, missing sizing data, invalid sizing, invalid response, service rejection, or same-mint route not applicable. Timeout/rate-limit failures are transient: retry shortly; they are not proof selling is impossible.

Pool evidence is only the first page of up to 20 records, not a census. A pool absent from this query may have moved down the rankings. Reserve means **total of both sides**, not executable token-side liquidity.

## Data sources and quote math

CoinGecko Analyst/Pro defaults to `https://pro-api.coingecko.com/api/v3/onchain` with the server-side `x-cg-pro-api-key` header. Relative paths on `solana`:

- `/networks/solana/tokens/{mint}`: spot price, decimals, name/symbol, market cap, reserves/volume.
- `/networks/solana/tokens/{mint}/pools?page=1&include=dex`: reserves, volume, DEX names from included data, and base/quote relationships. The primary is the largest returned base-token pool, falling back explicitly to the largest overall pool.
- `/networks/solana/tokens/{mint}/info`: holders, top-10 share, authorities, GT Score, honeypot, and fallback decimals. Optional evidence fails soft; unknown stays unknown. GT Score is a labelled provider field, not an EXIT CAPACITY score. Holder accounts may include pools, programs, and custodians.
- `/networks/solana/pools/{pool}/ohlcv/day?aggregate=1&limit=14`: daily open/high/low/close/volume bars for the primary pool. Feeds the volatility (close-to-close standard deviation, ≥3 bars) and volume-consistency (coefficient of variation, ≥2 bars) factors of the risk profile, and the 1σ volatility stress scenario. Optional evidence fails soft.
- `/onchain/search/pools?query=&page=1`: name/symbol search. Pool rows are grouped by base-token mint so one symbol matching many mints shows disambiguation instead of a silent pick.

The CoinGecko Pro base URL is hardcoded in `lib/coingecko.ts` (`https://pro-api.coingecko.com/api/v3/onchain`); there is no base-URL override, so the API key header can only go to CoinGecko (round-2 audit F11).

Jupiter calls only `GET https://api.jup.ag/swap/v2/order` with `inputMint`, USDC `outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, and integer `amount`. Omitting `taker` is quote-only per the [Jupiter v2 docs](https://developers.jup.ag/docs/swap). There is no signing, wallet connection, or execution path.

Input units = floor(`sell USD / spot USD × 10^decimals`), computed with integer arithmetic and checked against Solana's u64 limit. Output = `outAmount / 10^6` USDC; implied execution price = output / actual rounded input tokens. **Difference vs CoinGecko spot** stores `(spot − execution price) / spot × 100` internally, displaying absolute above/below wording. An above-spot result is not a guaranteed premium; timing, routing, fees, market movement, and the 1 USDC = $1 assumption affect the comparison. Each unavailable size keeps its reason.

Data by CoinGecko. Assessments, comparisons, model estimates, exit capacity, stress scenarios, and the risk profile are computed by EXIT CAPACITY.

## How CoinGecko API is used

CoinGecko Onchain (GeckoTerminal) data is the core of every inspection — the
app has no other market-data source. One inspect starts three concurrent
CoinGecko reads (`/tokens/{mint}`, `/tokens/{mint}/pools`, `/tokens/{mint}/info`
on `solana`, via `pro-api.coingecko.com` with the server-side Analyst key):
spot price and decimals size the exit simulations; pool reserves and volumes
pick the primary pool and feed turnover; market cap assigns the test-category
tier; holders, top-10 share, mint/freeze authority, GT Score, and the
honeypot flag feed the deterministic assessment. A fourth read, daily OHLCV
for the primary pool, feeds the risk profile's volatility and consistency
factors and the volatility stress scenario. Search (`/onchain/search/pools`)
resolves a name or symbol to a mint with disambiguation. Labels, tiers,
model estimates, capacity, stress scenarios, and the risk profile are
EXIT CAPACITY's own computation — GT Score is the only scored provider field
and is labelled as such. Attribution "Data by CoinGecko" appears in the UI
and in this README.

## How Solana is used

Solana is the chain being inspected. Every input is a Solana mint address
(or a name/symbol resolved to one); every pool is a Solana DEX pool
(Raydium, Orca, Meteora, PumpSwap, and others returned by CoinGecko); exit
capacity is tested with read-only Jupiter Swap API v2 `/order` quotes into
USDC (no taker, no signing, no execution, no wallet connection). Input
sizing uses the token's Solana decimals with integer arithmetic checked
against the u64 limit; mint/freeze authority evidence comes from the
provider's Solana token info. The app never sends a Solana transaction —
it inspects exit evidence before a human decides to enter.

## Verification and coordinator-only runners

```bash
npm run typecheck
npm run build
npm test
```

Tests use placeholders, fake fetch responses, and injected controlled observations. They cover H1/H2, typed errors, input handling, text bounds, M3/M4/L1, pool comparability, and quote failure kinds and boundaries. Phase 3 fix tests additionally exercise token-first overlap, `/info` decimals fallback, real quote pacing and timeouts, and immediate slot release and ownership after timeout. Follow-up coverage checks just below, at, and just above every market-cap boundary, explicit unknowns, report/cache round trips, and market-cap independence from assessment. Offline React rendering covers the seven-category strip, hidden tab panels retaining all provider/pool evidence, all three core exit sizes, numbered assessment observations, and the four-step trader page. Phase 2 coverage adds the isolated calculation engine (18 unit tests), the 0–100 risk profile (8 tests), the search/quotes API contract (5 tests), and offline rendering of the seven-size estimate-vs-quote table, stress panel, capacity panel, and risk panel (4 tests). These checks do not establish browser layout at 390px or deployed timing; those remain coordinator checks.

Phase 5 coverage adds fixed-window expiry and map capacity, an eleven-request offline HTTP limit check, complete cache replay and 60-second expiry, cancellation during quote pacing, provider-reserve wording, and distinct status/quote-health/evidence/limitations/action blocks across all three verdicts.

Live read-only provider probes and real HTTP inspections (no real keys in app env; credentials come only from the coordinator's own authorized mechanism):

```bash
python3 tests/live-inspect.py
```

The runner starts/terminates only its own loopback dev server (port 3102), performs timed cold wSOL/Fartcoin inspects (expected OBSERVE; actual evidence may change), and records `logs/live-results.json`. The HTTP wall-time target is **<9,800 ms**, with a **9,000 ms** application deadline against a 10,000 ms platform budget.
