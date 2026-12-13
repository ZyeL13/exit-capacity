"use client";

import React, { useId, useRef, useState } from "react";
import { Database, Fingerprint } from "lucide-react";
import { MARKET_CAP_GROUPING_NOTE, MARKET_CAP_TIERS } from "@/lib/market-cap";
import { authorityLabel, money, short, spotDifference, time } from "@/lib/presentation";
import { applyStress, compareSize, EXIT_SIZES, STRESS_SCENARIOS, type StressScenarioId } from "@/lib/exit-math";
import type { ExitQuote, InspectionReport } from "@/lib/types";

const pct = (value: number | null, digits = 2) => value === null || !Number.isFinite(value) ? "N/A" : `${value.toFixed(digits)}%`;
const usd = (value: number | null, digits = 2) => value === null || !Number.isFinite(value)
  ? "N/A" : `$${value.toLocaleString("en-US", { maximumFractionDigits: digits })}`;

/** Compact identity strip shown right after FIND; full evidence lives at the bottom. */
export function TokenStrip({ report }: { report: InspectionReport }) {
  return <div className="token-strip">
    <div className="token-strip-top">
      <div>
        <div className="token-name">{report.token.name.slice(0, 100)}<span>{report.token.symbol.slice(0, 100)}</span></div>
        <p className="address">{report.token.address}</p>
      </div>
      <div>
        <Status value={report.assessment.status}/>
        <div className="timestamp">{report.cache.hit ? "CACHED OBSERVATION" : "NEW OBSERVATION"}<br/>{time(report.inspectedAt)}</div>
      </div>
    </div>
    <dl className="token-stats">
      <div className="stat"><dt>COINGECKO SPOT</dt><dd>{report.token.priceUsd === null ? "N/A" : `$${report.token.priceUsd.toPrecision(6)}`}</dd></div>
      <div className="stat"><dt>MARKET CAP · {report.marketCapTier}</dt><dd>{money(report.token.marketCapUsd)}</dd></div>
      <div className="stat"><dt>PRIMARY POOL RESERVE · BOTH SIDES</dt><dd>{money(report.metrics.primaryLiquidityUsd)}</dd></div>
      <div className="stat"><dt>24H PRIMARY VOLUME</dt><dd>{money(report.metrics.primaryVolume24hUsd)}</dd></div>
    </dl>
    <p className="source-note" style={{ margin: "14px 0 0" }}>Reserve is both-sides context, not executable depth. The ladder below is the exit test: live Jupiter quotes beside a reserve-curve model.</p>
  </div>;
}

/**
 * The exit-size ladder: seven hypothetical exits as dual bars.
 * Cyan = live Jupiter quote output, violet = reserve-curve model proxy.
 * Bar length is output as a share of the sell size, so a shorter bar is a
 * more expensive exit. The capacity badge marks the largest ladder size
 * inside the verified model capacity; larger sizes are tagged beyond it.
 */
export function ExitLadder({ report, extraQuotes, selectedSize, onSelectSize }: {
  report: InspectionReport;
  extraQuotes: Record<number, ExitQuote>;
  selectedSize: number;
  onSelectSize: (size: number) => void;
}) {
  const capacityUsd = report.exitCapacity.available ? report.exitCapacity.capacityUsd : null;
  const boundarySize = capacityUsd === null ? null
    : [...EXIT_SIZES].filter(size => size <= capacityUsd).at(-1) ?? null;
  const rows = [...EXIT_SIZES].map(sellUsd => {
    const quote = report.exitQuotes.find(item => item.sellUsd === sellUsd) ?? extraQuotes[sellUsd] ?? null;
    const row = compareSize({
      sellUsd,
      spotPriceUsd: report.token.priceUsd,
      reserveUsd: report.metrics.primaryLiquidityUsd,
      quote: quote && quote.status === "available"
        ? { outputUsd: quote.outputUsdc, executionPriceUsd: quote.executionPriceUsd, feeBps: quote.feeBps }
        : null
    });
    return { ...row, quoteState: quote === null ? "pending" as const : quote.status, quoteReason: quote?.reason ?? null };
  });
  const share = (output: number | null, sellUsd: number) =>
    output === null || !Number.isFinite(output) ? 0 : Math.min(100, Math.max(0, output / sellUsd * 100));

  return <div className="ladder">
    <div className="ladder-head">
      <h3>EXIT LADDER · OUTPUT PER SIZE</h3>
      <div className="ladder-legend">
        <span><i className="legend-swatch quote"/>Jupiter quote (live)</span>
        <span><i className="legend-swatch model"/>Model estimate (proxy)</span>
      </div>
    </div>
    {rows.map(row => {
      const beyond = capacityUsd !== null && row.sellUsd > capacityUsd;
      const quoteCostPct = row.executionCostUsd === null ? null : row.executionCostUsd / row.sellUsd * 100;
      return <button type="button" key={row.sellUsd}
        className={`ladder-row${beyond ? " beyond" : ""}`}
        aria-pressed={selectedSize === row.sellUsd}
        aria-label={`Select $${row.sellUsd.toLocaleString("en-US")} exit size for stress testing`}
        onClick={() => onSelectSize(row.sellUsd)}>
        <span className="ladder-size">${row.sellUsd.toLocaleString("en-US")}
          <small>HYPOTHETICAL EXIT</small>
          {row.sellUsd === boundarySize ? <span className="capacity-badge">CAPACITY</span>
            : beyond ? <span className="beyond-tag">BEYOND CAPACITY</span> : null}
        </span>
        <span className="ladder-bars" aria-hidden="true">
          <span className="bar-track">
            {row.quoteState === "available"
              ? <span className="bar-fill quote" style={{ width: `${share(row.quoteOutputUsd, row.sellUsd)}%` }}/>
              : row.quoteState === "pending" ? <span className="bar-pending"/> : null}
          </span>
          <span className="bar-track model">
            {row.model.available
              ? <span className="bar-fill model" style={{ width: `${share(row.model.modelOutputUsd, row.sellUsd)}%` }}/>
              : null}
          </span>
        </span>
        <span className="ladder-values">
          <span className="ladder-output">
            {row.quoteState === "available" ? <>{usd(row.quoteOutputUsd)}<small> USDC</small></>
              : row.quoteState === "pending" ? "Quoting…"
              : row.model.available ? <>{usd(row.model.modelOutputUsd)}<small> model</small></>
              : "Unavailable"}
          </span>
          <span className="ladder-cost">
            {row.quoteState === "available" && quoteCostPct !== null
              ? quoteCostPct >= 0
                ? <>exec cost <b>−{quoteCostPct.toFixed(2)}%</b> · model {pct(row.model.modelImpactPct)}</>
                : <>quote <b className="good">+{Math.abs(quoteCostPct).toFixed(2)}%</b> vs spot · model {pct(row.model.modelImpactPct)}</>
              : row.quoteState === "unavailable"
                ? <>quote unavailable · model impact {pct(row.model.modelImpactPct)}</>
                : <>model impact {pct(row.model.modelImpactPct)}</>}
          </span>
        </span>
      </button>;
    })}
    <p className="source-note ladder-note">Bars show output as a share of the sell size — shorter bar, more expensive exit. The model is a constant-product reserve-curve proxy (50/50 split by value at CoinGecko spot), not a quote and not executable depth. Quotes are indicative at their timestamp; fees are shown separately in the table below. Tap a size to stress it.</p>
  </div>;
}

export function ExitQuotes({ report }: { report: InspectionReport }) {
  return <><div className="quote-grid">{report.exitQuotes.map(quote => <article className="quote-panel" key={quote.sellUsd}><div className="quote-size">${quote.sellUsd.toLocaleString()}<span>HYPOTHETICAL EXIT</span></div><div className={`quote-state ${quote.status}`}>{quote.status.toUpperCase()}</div>{quote.status === "available" ? <><strong className="quote-output">{quote.outputUsdc?.toLocaleString("en-US", { maximumFractionDigits: 4 })}<small> USDC</small></strong><div className="quote-difference"><span>Difference vs CoinGecko spot</span><strong>{spotDifference(quote.priceImpactVsSpotPct)}</strong></div><p className="source-note">Implied execution: ${quote.executionPriceUsd?.toPrecision(7)} / token.<br/>Router: {quote.router ?? "N/A"} · {quote.routeLabels.join(" → ") || "route labels not supplied"}</p></> : <p className="quote-reason">{quote.reason}</p>}<p className="source-note">Sell / both-sides reserve: {quote.sellToReservePct === null ? "N/A" : `${quote.sellToReservePct.toFixed(3)}%`}<br/>Quote time: {quote.quotedAt ? new Date(quote.quotedAt).toLocaleTimeString() : "N/A"} · fee: {quote.feeBps === null ? "N/A" : `${quote.feeBps} bps`}</p><details><summary>Quote evidence</summary><p className="source-note">{quote.comparison}</p><p className="source-note">Input base units: {quote.inputAmountRaw ?? "N/A"} · decimals: {report.token.decimals ?? "N/A"}</p></details></article>)}</div><p className="source-note">Jupiter Swap API v2 /order · quote only · 1 USDC = $1 assumed. An above-spot quote can reflect fees, timing, or routing. It is not a guaranteed premium. No swap is executed.</p></>;
}

/** Seven-size estimate-vs-quote comparison. Model numbers are a reserve-curve proxy, never quotes. */
export function EstimateVsQuoteTable({ report, extraQuotes, selectedSize, onSelectSize }: {
  report: InspectionReport;
  extraQuotes: Record<number, ExitQuote>;
  selectedSize: number;
  onSelectSize: (size: number) => void;
}) {
  const rows = [...EXIT_SIZES].map(sellUsd => {
    const quote = report.exitQuotes.find(item => item.sellUsd === sellUsd) ?? extraQuotes[sellUsd] ?? null;
    const row = compareSize({
      sellUsd,
      spotPriceUsd: report.token.priceUsd,
      reserveUsd: report.metrics.primaryLiquidityUsd,
      quote: quote && quote.status === "available"
        ? { outputUsd: quote.outputUsdc, executionPriceUsd: quote.executionPriceUsd, feeBps: quote.feeBps }
        : null
    });
    return { ...row, quoteState: quote === null ? "pending" : quote.status, quoteReason: quote?.reason ?? null };
  });
  return <>
    <div className="size-selector" role="group" aria-label="Exit size">
      {[...EXIT_SIZES].map(size => <button type="button" key={size} className="secondary-button" aria-pressed={selectedSize === size} onClick={() => onSelectSize(size)}>${size.toLocaleString("en-US")}</button>)}
    </div>
    <div className="table-wrap"><table className="compare-table"><thead><tr><th scope="col">SIZE</th><th scope="col">MODEL OUTPUT · PROXY</th><th scope="col">MODEL IMPACT</th><th scope="col">JUPITER QUOTE</th><th scope="col">SLIPPAGE VS MODEL</th><th scope="col">EXEC COST</th><th scope="col">FEE</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.sellUsd} className={row.sellUsd === selectedSize ? "selected-row" : ""}>
        <td>${row.sellUsd.toLocaleString("en-US")}</td>
        <td>{row.model.available ? `$${row.model.modelOutputUsd!.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "Unavailable"}{row.model.available ? "" : <small>{row.model.reason}</small>}</td>
        <td>{pct(row.model.modelImpactPct)}</td>
        <td>{row.quoteState === "available" ? `$${row.quoteOutputUsd!.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : row.quoteState === "pending" ? "Quoting…" : "Unavailable"}{row.quoteState === "unavailable" ? <small>{row.quoteReason}</small> : null}</td>
        <td>{pct(row.slippageVsModelPct)}</td>
        <td>{row.executionCostUsd === null ? "N/A" : `$${row.executionCostUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`}</td>
        <td>{row.feeUsd === null ? "N/A" : `$${row.feeUsd.toLocaleString("en-US", { maximumFractionDigits: 4 })}`}</td>
      </tr>)}
    </tbody></table></div>
    <p className="source-note">Model output is a constant-product reserve-curve proxy (50/50 split by value at CoinGecko spot). It is not a quote and not executable depth. The Jupiter quote is indicative at its timestamp; slippage is the quote&apos;s deviation from the model estimate, and execution cost is spot value minus quoted output. Fees are shown separately.</p>
  </>;
}

/** Model-based exit capacity, verified against the 2% model execution-cost cap. The 1% slippage cap binds only when the quote is independent of the model (a live quote); with the model as its own reference, slippage is identically 0 and capacity is cost-bound. Per-size slippage vs the model is shown in the table above. */
export function CapacityPanel({ report }: { report: InspectionReport }) {
  const capacity = report.exitCapacity;
  if (!capacity.available) return <p className="source-note">EXIT CAPACITY: unavailable — {capacity.reason}</p>;
  const logPos = (value: number) => Math.min(100, Math.max(0, (Math.log10(value) - 2) / 2 * 100));
  const tickLabel = (size: number) => size >= 1_000 ? `$${size / 1_000}k` : `$${size}`;
  return <div className="capacity-panel">
    <h4>EXIT CAPACITY</h4>
    <div className="capacity-figure">
      <strong>${capacity.capacityUsd?.toLocaleString("en-US")}</strong>
      <span>Largest size verified within 2% model execution cost
        {capacity.upperBoundUsd !== null ? <> · first size known to break a cap: ${capacity.upperBoundUsd.toLocaleString("en-US")}</> : null}
        {` · binding: ${capacity.bindingConstraint} · ${capacity.probes} probes`}</span>
    </div>
    {capacity.capacityUsd !== null && <div className="capacity-scale" aria-hidden="true">
      {[...EXIT_SIZES].map(size => <span className="capacity-tick" key={size} style={{ left: `${logPos(size)}%` }}><i/><span>{tickLabel(size)}</span></span>)}
      <span className="capacity-marker" style={{ left: `${logPos(capacity.capacityUsd)}%` }}/>
    </div>}
    <p className="source-note">Model-based capacity from the reserve-curve proxy, not a live quote. The binary search verifies whole-dollar sizes; the true boundary sits between the verified size and the first violating size. Scale is logarithmic across the seven tested sizes.</p>
  </div>;
}

/** Hypothetical liquidity stress on the reserve-curve proxy, beside the live baseline. */
export function StressPanel({ report, selectedSize }: { report: InspectionReport; selectedSize: number }) {
  const [scenario, setScenario] = useState<StressScenarioId>("reserve-25");
  const args = {
    sellUsd: selectedSize,
    spotPriceUsd: report.token.priceUsd,
    reserveUsd: report.metrics.primaryLiquidityUsd,
    volatilityPct: report.ohlcv?.volatilityPct ?? null
  };
  const cards = STRESS_SCENARIOS.map(item => ({ ...item, result: applyStress({ ...args, scenario: item.id }) }));
  const { baseline, stressed } = applyStress({ ...args, scenario });
  return <div className="stress-panel">
    <h4>LIQUIDITY STRESS · ${selectedSize.toLocaleString("en-US")} EXIT</h4>
    <div className="stress-cards" role="group" aria-label="Stress scenario">
      {cards.map(card => {
        const isBaseline = card.id === "baseline";
        const output = isBaseline ? card.result.baseline.modelOutputUsd : card.result.stressed.stressedOutputUsd;
        const available = isBaseline ? card.result.baseline.available : card.result.stressed.available;
        return <button type="button" key={card.id}
          className={`stress-card${isBaseline ? " baseline" : ""}`}
          aria-pressed={scenario === card.id}
          onClick={() => setScenario(card.id)}>
          <span className="stress-card-label">{card.label}</span>
          <span className="stress-card-output">{available ? usd(output) : "Unavailable"}</span>
          <span className={`stress-card-change${isBaseline || !available ? " flat" : ""}`}>
            {isBaseline ? "Baseline · model estimate"
              : available ? `${pct(card.result.stressed.outputChangePct)} vs baseline`
              : "Scenario unavailable"}
          </span>
          <span className="stress-card-meta">
            {available
              ? isBaseline
                ? `Model impact ${pct(card.result.baseline.modelImpactPct)}`
                : `Stressed cost ${usd(card.result.stressed.stressedCostUsd)} · impact ${pct(card.result.stressed.stressedImpactPct)}`
              : card.result.stressed.reason}
          </span>
        </button>;
      })}
    </div>
    {!baseline.available ? <p className="error-line" role="alert">{baseline.reason}</p> : !stressed.available ? <p className="error-line" role="alert">{stressed.reason}</p> : <>
      <div className="table-wrap"><table className="compare-table"><thead><tr><th scope="col">METRIC</th><th scope="col">BASELINE · MODEL</th><th scope="col">STRESSED · PROXY</th><th scope="col">CHANGE</th></tr></thead><tbody>
        <tr><th scope="row">Estimated output</th><td>${baseline.modelOutputUsd!.toLocaleString("en-US", { maximumFractionDigits: 2 })}</td><td>${stressed.stressedOutputUsd!.toLocaleString("en-US", { maximumFractionDigits: 2 })}</td><td>{pct(stressed.outputChangePct)}</td></tr>
        <tr><th scope="row">Execution cost</th><td>${baseline.executionCostUsd!.toLocaleString("en-US", { maximumFractionDigits: 2 })}</td><td>${stressed.stressedCostUsd!.toLocaleString("en-US", { maximumFractionDigits: 2 })}</td><td>{pct(stressed.costChangePct)}</td></tr>
        <tr><th scope="row">Price impact</th><td>{pct(baseline.modelImpactPct)}</td><td>{pct(stressed.stressedImpactPct)}</td><td>{baseline.modelImpactPct !== null && stressed.stressedImpactPct !== null ? `${(stressed.stressedImpactPct - baseline.modelImpactPct).toFixed(2)} pp` : "N/A"}</td></tr>
      </tbody></table></div>
      <p className="source-note">{stressed.assumption}</p>
      <p className="source-note">Baseline is the unstressed model estimate for the selected size. The live Jupiter quote for this size, when available, is the unstressed executable reference in the ladder above — stressed numbers are never quotes.</p>
    </>}
  </div>;
}

/** Additive 0–100 heuristic risk profile. Never changes the assessment status. */
export function RiskProfilePanel({ report }: { report: InspectionReport }) {
  const profile = report.riskProfile;
  const band = profile.classification.toLowerCase();
  return <article className="risk-panel" aria-label="Exit risk profile">
    <div className="risk-head">
      <div><h4>EXIT RISK PROFILE</h4><p className="source-note">Deterministic heuristic, 0–100. Higher means higher exit risk. It does not change the status above.</p></div>
      <div className={`risk-score ${band}`}><strong>{profile.score}</strong><span>{profile.classification}</span></div>
    </div>
    <div className="risk-gauge" role="img" aria-label={`Exit risk score ${profile.score} of 100, ${profile.classification}`}>
      <div className="gauge-bands" aria-hidden="true">
        <span className="gauge-band low"/><span className="gauge-band moderate"/>
        <span className="gauge-band elevated"/><span className="gauge-band severe"/>
        <span className="gauge-marker" style={{ left: `${Math.min(100, Math.max(0, profile.score))}%` }}/>
      </div>
      <div className="gauge-labels" aria-hidden="true">
        <span>LOW 0–24</span><span>MODERATE 25–49</span><span>ELEVATED 50–74</span><span>SEVERE 75–100</span>
      </div>
    </div>
    <div className="factor-list">
      {profile.factors.map(factor => <div className="factor-row" key={factor.id}>
        <div>
          <div className="factor-name">{factor.label}{factor.value !== null ? <small>{factor.value}</small> : null}</div>
          <div className="factor-bar" aria-hidden="true"><i style={{ width: `${factor.maxPoints > 0 ? Math.min(100, factor.points / factor.maxPoints * 100) : 0}%` }}/></div>
        </div>
        <div className="factor-detail">{factor.detail}</div>
        <div className="factor-points">{factor.points}<small> / {factor.maxPoints}</small></div>
      </div>)}
    </div>
    <details><summary>How this score is calculated</summary><p className="source-note">{profile.method}</p><p className="source-note">{profile.explanation}</p><p className="source-note">Weights: pool liquidity 20, volume / liquidity 12, 24h volume 10, recent volatility 12, pool age 10, liquidity consistency 10, execution cost 16, data freshness 10. Classification: 0–24 LOW, 25–49 MODERATE, 50–74 ELEVATED, 75–100 SEVERE. Volatility is daily close-to-close standard deviation from pool OHLCV; consistency is the coefficient of variation of daily volumes, falling back to returned-pool count when OHLCV is unavailable.</p></details>
  </article>;
}

export function AssessmentPanel({ report }: { report: InspectionReport }) {
  return <article className={`assessment-panel ${report.assessment.status === "ELEVATED ATTENTION" ? "attention" : ""}`}>
    <Status value={report.assessment.status}/>
    <p className="source-note assessment-scope">Status uses reserve, turnover and authority rules. Read QUOTE HEALTH for each exit size.</p>
    <div className="assessment-summary">
      <h3 className="assessment-headline">{report.assessment.headline}</h3>
      <section className="quote-health" aria-label="Quote health">
        <h4>QUOTE HEALTH</h4><p className="quote-health-headline">{report.assessment.quoteHealth.headline}</p>
        <ul>{report.assessment.quoteHealth.details.map((item, i) => <li key={i}>{item}</li>)}</ul>
        <p className="source-note">Indicative quotes at this observation. A difference vs CoinGecko spot can include fees, routing, timing, or stale prices.</p>
      </section>
    </div>
    <div className="assessment-columns"><div><h4>Evidence detected</h4><ul>{report.assessment.evidenceDetected.map((item, i) => <li key={i}>{item}</li>)}</ul></div><div className="interpretation"><h4>Interpretation</h4><p>{report.assessment.interpretation}</p><small>Transparent, uncalibrated heuristics. OBSERVE is a point-in-time label, not a sellability guarantee.</small></div></div><details><summary>Assessment rules, observations & limitations</summary><p className="source-note">Attention: reserve &lt; $10,000; turnover &gt; 5× with reserve &lt; $100,000 or ≤2 returned pools; live mint/freeze authority; positive honeypot flag. No pools or missing primary reserve → INSUFFICIENT DATA.</p><ol className="numbered-observations">{report.assessment.observations.map((item, i) => <li key={i}>{item}</li>)}</ol><div className="limitations">{report.assessment.limitations.map((item, i) => <p key={i}>{item}</p>)}</div></details></article>;
}

const reportTabs = [
  { id: "overview", label: "OVERVIEW" },
  { id: "pools", label: "POOL EVIDENCE" },
  { id: "notes", label: "DATA NOTES" }
] as const;
type ReportTab = typeof reportTabs[number]["id"];

/** Supporting evidence, demoted below the trading flow. Same data, same disclosures. */
export function InspectionDossier({ report }: { report: InspectionReport }) {
  const [activeTab, setActiveTab] = useState<ReportTab>("overview");
  const tabButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const primary = report.pools.find(pool => pool.isBaseTokenPool) ?? report.pools[0];
  const overviewPools = primary ? [primary, ...report.pools.filter(pool => pool.address !== primary.address)].slice(0, 6) : [];
  // Pinning changes display order; scale every bar against the largest SHOWN reserve.
  const overviewMaxReserve = Math.max(0, ...overviewPools.map(pool => pool.liquidityUsd ?? 0));

  function panelProps(tab: ReportTab) {
    return { id: `${id}-${tab}-panel`, role: "tabpanel", "aria-labelledby": `${id}-${tab}-tab`, hidden: activeTab !== tab, tabIndex: 0 };
  }

  return <div className="report evidence-dossier">
    <div className="report-head">
      <div>
        <div className="eyebrow">SUPPORTING EVIDENCE</div>
        <h3>{report.token.name.slice(0, 100)} <span>{report.token.symbol.slice(0, 100)}</span></h3>
        <p className="address">{report.token.address}</p>
        <div className="token-category"><span>MARKET CAP <strong>{money(report.token.marketCapUsd)}</strong></span><span className="tier-tag">TIER: {report.marketCapTier}</span></div>
        <p className="source-note">{MARKET_CAP_GROUPING_NOTE}</p>
      </div>
      <span className="timestamp">{report.cache.hit ? "CACHED OBSERVATION" : "NEW OBSERVATION"}<br/>{time(report.inspectedAt)}</span>
    </div>

    <div className="report-tabs" role="tablist" aria-label="INSPECT report evidence">
      {reportTabs.map((tab, index) => <button type="button" key={tab.id} id={`${id}-${tab.id}-tab`}
        role="tab" aria-selected={activeTab === tab.id} aria-controls={`${id}-${tab.id}-panel`}
        tabIndex={activeTab === tab.id ? 0 : -1} ref={button => { tabButtons.current[index] = button; }}
        onClick={() => setActiveTab(tab.id)} onKeyDown={event => {
          const next = event.key === "ArrowRight" ? (index + 1) % reportTabs.length
            : event.key === "ArrowLeft" ? (index + reportTabs.length - 1) % reportTabs.length
              : event.key === "Home" ? 0 : event.key === "End" ? reportTabs.length - 1 : null;
          if (next === null) return;
          event.preventDefault(); setActiveTab(reportTabs[next].id); tabButtons.current[next]?.focus();
        }}>{tab.label}</button>)}
    </div>

    <div className="report-panel" {...panelProps("overview")}>
      <div className="reserve-focus">
        <div><span className="field-label">PRIMARY POOL TOTAL RESERVE · BOTH SIDES</span><strong>{money(report.metrics.primaryLiquidityUsd)}</strong><p>{primary?.name ?? "No pool returned"} · {primary?.dex ?? "N/A"}</p><small>{report.metrics.primaryIsBaseTokenPool ? "Largest returned base-token pool" : "Quote-side fallback"}. Reserve is context; a Jupiter route determines the quoted output.</small></div>
        <dl className="compact-facts"><Fact label="CoinGecko spot" value={report.token.priceUsd === null ? "N/A" : `$${report.token.priceUsd.toPrecision(6)}`}/><Fact label="24h primary volume" value={money(report.metrics.primaryVolume24hUsd)}/><Fact label="Turnover" value={report.metrics.volumeToLiquidity === null ? "N/A" : `${report.metrics.volumeToLiquidity.toFixed(2)}×`}/><Fact label="Returned pools" value={`${report.metrics.poolCount} · ${report.metrics.baseTokenPoolCount} base-token`}/></dl>
      </div>
      <div className="subheading"><Database size={14}/> LIQUIDITY BY POOL</div>
      <div className="pool-ledger">{overviewPools.length ? overviewPools.map((pool, i) => <div className="pool-row" key={pool.address || i}><div><strong>{pool.name}</strong><small>{pool.dex} · {pool.address === primary?.address ? "PRIMARY REFERENCE · " : ""}{pool.isBaseTokenPool ? "base-token" : "quote-side"}</small></div><div className="reserve-track" aria-hidden="true"><span style={{ width: `${pool.liquidityUsd !== null && overviewMaxReserve > 0 ? Math.min(100, Math.max(0, pool.liquidityUsd / overviewMaxReserve * 100)) : 0}%` }}/></div><span>{money(pool.liquidityUsd)}</span></div>) : <Empty text="Pool evidence is unavailable."/>}</div>
      <p className="source-note">Bar lengths show relative reported reserves among the shown pools. They do not combine into executable depth.</p>
      <div className="subheading"><Fingerprint size={14}/> HOLDERS & AUTHORITY</div>
      <dl className="evidence-facts"><Fact label="Holder count" value={report.tokenInfo.holderCount?.toLocaleString() ?? "N/A"}/><Fact label="Top-10 holder share" value={report.tokenInfo.top10HolderSharePct === null ? "N/A" : `${report.tokenInfo.top10HolderSharePct.toFixed(2)}%`}/><Fact label="Mint authority" value={authorityLabel(report.tokenInfo.mintAuthority)}/><Fact label="Freeze authority" value={authorityLabel(report.tokenInfo.freezeAuthority)}/><Fact label="Honeypot flag" value={report.tokenInfo.honeypot === null ? "UNKNOWN" : report.tokenInfo.honeypot ? "TRUE" : "FALSE"}/></dl>
      <p className="source-note">CoinGecko /info · {time(report.tokenInfo.fetchedAt)}{report.tokenInfo.holdersUpdatedAt ? ` · holder update ${report.tokenInfo.holdersUpdatedAt}` : ""}. Holder accounts may include pools, custodians, and programs.</p>
      <MarketCapComparison tier={report.marketCapTier}/>
    </div>

    <div className="report-panel" {...panelProps("pools")}>
      <h4 className="subheading"><Database size={14}/> FULL POOL LEDGER</h4>
      <p className="source-note">All {report.pools.length} returned pools · reserves include both sides · provider first page only.</p>
      {report.pools.length ? <>
        <div className="table-wrap pool-table"><table><thead><tr><th scope="col">POOL / DEX</th><th scope="col">RESERVE · BOTH SIDES</th><th scope="col">24H VOLUME</th></tr></thead><tbody>{report.pools.map((pool, i) => <tr key={pool.address || i}><td>{pool.name}<small>{pool.dex} · {short(pool.address)} · {pool.address === primary?.address ? "PRIMARY REFERENCE" : pool.isBaseTokenPool ? "base-token" : "quote-side"}</small></td><td>{money(pool.liquidityUsd)}</td><td>{money(pool.volume24hUsd)}</td></tr>)}</tbody></table></div>
        <div className="pool-cards">{report.pools.map((pool, i) => <article className="pool-card" key={pool.address || i}><div className="pool-card-head"><h5>{pool.name}</h5><span>{pool.address === primary?.address ? "PRIMARY REFERENCE" : pool.isBaseTokenPool ? "BASE-TOKEN" : "QUOTE-SIDE"}</span></div><p className="source-note">{pool.dex}</p><p className="address">{pool.address}</p><dl className="pool-card-facts"><Fact label="Reserve · both sides" value={money(pool.liquidityUsd)}/><Fact label="24h volume" value={money(pool.volume24hUsd)}/></dl></article>)}</div>
      </> : <Empty text="Pool evidence is unavailable."/>}
    </div>

    <div className="report-panel" {...panelProps("notes")}>
      <h4 className="subheading">PROVIDER EVIDENCE & DATA NOTES</h4>
      <dl className="evidence-facts"><Fact label="Provider GT Score" value={report.tokenInfo.gtScore === null ? "N/A" : `${report.tokenInfo.gtScore.toFixed(2)} / 100`}/><Fact label="Token-total reserve (provider)" value={money(report.token.totalReserveUsd)}/><Fact label="All-pool 24h volume" value={money(report.token.totalVolume24hUsd)}/><Fact label="/info evidence" value={report.tokenInfo.available ? "AVAILABLE" : "UNAVAILABLE"}/></dl>
      <p className="source-note">GT Score is a CoinGecko field. The EXIT CAPACITY risk profile (0–100) is a separate documented heuristic shown in ASSESSMENT; it is not a CoinGecko field.</p>
      <p className="source-note">Source: {report.source}<br/>{report.tokenInfo.source} · {time(report.tokenInfo.fetchedAt)}</p>
      <ol className="numbered-observations">{report.tokenInfo.limitations.map((note, i) => <li key={i}>{note}</li>)}</ol>
    </div>

    <p className="source-note">One point-in-time inspection. Nothing is stored between inspections; re-inspect for a fresh observation.</p>
  </div>;
}

function MarketCapComparison({ tier }: { tier: InspectionReport["marketCapTier"] }) {
  return <div className="market-cap-comparison">
    <h4 className="subheading">MARKET CAP COMPARISON</h4>
    <p className="source-note">Test-category distribution · current inspection only. Other categories have no test history shown.</p>
    <ol className="tier-strip" aria-label="Market cap test-category distribution">{MARKET_CAP_TIERS.map(category => <li key={category} aria-current={tier === category ? "true" : undefined}><span>{category}</span>{tier === category && <small>CURRENT INSPECTION</small>}</li>)}</ol>
    {tier === "unknown" && <p className="source-note">Market-cap tier unknown: no usable market cap was supplied, so no category is highlighted.</p>}
    <p className="source-note">{MARKET_CAP_GROUPING_NOTE}</p>
  </div>;
}

function Fact({ label, value }: { label: string; value: string }) { return <div><dt>{label}</dt><dd>{value}</dd></div>; }
export function Status({ value }: { value: string }) { return <span className={`status-chip ${value.toLowerCase().replaceAll(" ", "-")}`}>{value}</span>; }
export function Empty({ text }: { text: string }) { return <div className="empty-state">{text}</div>; }
