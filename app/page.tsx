"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, ArrowUpRight, LoaderCircle } from "lucide-react";
import { money, short } from "@/lib/presentation";
import { validMint } from "@/lib/input";
import { EXTRA_SIZES } from "@/lib/exit-math";
import type { ExitQuote, InspectionReport, SearchCandidate } from "@/lib/types";
import { AssessmentPanel, CapacityPanel, Empty, EstimateVsQuoteTable, ExitLadder, ExitQuotes, InspectionDossier, RiskProfilePanel, StressPanel, TokenStrip } from "./report-evidence";
import { MintPresets } from "./mint-presets";

const steps = [
  { id: "find", label: "FIND" },
  { id: "size-exit", label: "SIZE THE EXIT" },
  { id: "stress", label: "STRESS" },
  { id: "risk", label: "RISK" },
  { id: "evidence", label: "EVIDENCE" }
];

/** Decorative size motif: bar length is the tested size on a log scale, never market data. */
const heroRungs = [
  { label: "$100", width: 18 }, { label: "$250", width: 32 }, { label: "$500", width: 44 },
  { label: "$1,000", width: 56 }, { label: "$2,500", width: 70 }, { label: "$5,000", width: 83 },
  { label: "$10,000", width: 100 }
] as const;

async function api<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed. Retry shortly.");
  return data as T;
}

export default function Home() {
  const [address, setAddress] = useState("");
  const [report, setReport] = useState<InspectionReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [candidates, setCandidates] = useState<SearchCandidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [extraQuotes, setExtraQuotes] = useState<Record<number, ExitQuote>>({});
  const [extraProgress, setExtraProgress] = useState<string | null>(null);
  const [selectedSize, setSelectedSize] = useState(1_000);

  async function inspect(mint: string) {
    if (loading) return;
    setError("");
    setCandidates(null);
    setLoading(true);
    setReport(null);
    try {
      setReport(await api<InspectionReport>("/api/inspect", { address: mint.trim() }));
    } catch (error) { setError(error instanceof Error ? error.message : "Inspection failed."); }
    finally { setLoading(false); }
  }
  async function submitSearch() {
    if (loading || searching) return;
    setError("");
    const query = address.trim();
    if (!query) { setError("Enter a Solana token mint address, name, or symbol."); return; }
    // Mint addresses go straight to inspect; anything else is a name/symbol search.
    if (validMint(query)) { void inspect(query); return; }
    setSearching(true);
    setCandidates(null);
    try {
      const result = await api<{ candidates: SearchCandidate[]; totalMatches: number }>(`/api/search?q=${encodeURIComponent(query)}`);
      if (result.candidates.length === 0) { setError(`No pools found for “${query}”. Try a mint address or another name.`); return; }
      if (result.candidates.length === 1) { void inspect(result.candidates[0].mint); return; }
      setCandidates(result.candidates);
    } catch (error) { setError(error instanceof Error ? error.message : "Search failed."); }
    finally { setSearching(false); }
  }
  // The four extra exit sizes arrive one at a time (keyless Jupiter pace
  // is 0.5 RPS); the report and its three core quotes render first.
  useEffect(() => {
    if (!report) { setExtraQuotes({}); setExtraProgress(null); return; }
    let cancelled = false;
    setExtraQuotes({});
    setExtraProgress("Fetching extra exit quotes…");
    void (async () => {
      const collected: Record<number, ExitQuote> = {};
      for (const size of EXTRA_SIZES) {
        if (cancelled) return;
        setExtraProgress(`Quoting $${size.toLocaleString("en-US")} exit…`);
        try {
          const quote = await api<ExitQuote>(`/api/quotes?mint=${report.token.address}&size=${size}`);
          if (cancelled) return;
          collected[size] = quote;
          setExtraQuotes({ ...collected });
        } catch {
          if (cancelled) return;
          // That size stays model-only in the ladder; never invent a quote.
        }
      }
      if (!cancelled) setExtraProgress(null);
    })();
    return () => { cancelled = true; };
  }, [report]);

  return <main className="shell">
    <header className="topbar">
      <a className="brand" href="#find" aria-label="EXIT CAPACITY home">
        <span className="brand-mark"><BrandMark/></span>
        <span><span className="brand-name">EXIT <em>CAPACITY</em></span><span className="brand-sub" style={{ display: "block" }}>SOLANA EXIT SIZING</span></span>
      </a>
      <div className="top-status"><span className="live-dot" aria-hidden="true"/>READ-ONLY · QUOTE ONLY · NO EXECUTION</div>
    </header>

    <section className="hero">
      <div>
        <div className="eyebrow">SEVEN EXIT SIZES · LIVE JUPITER QUOTES · COINGECKO DATA</div>
        <h1>How much can you<br/><em>actually sell?</em></h1>
        <p className="hero-copy">Buying is easy. <strong>Exiting is the trade.</strong> EXIT CAPACITY prices seven hypothetical exits — $100 to $10,000 — with live Jupiter quotes beside a reserve-curve model, stress-tests them against thinner liquidity, and scores the exit risk. Read-only: nothing is executed, the decision stays yours.</p>
        <div className="hero-points">
          <span><b>7</b> EXIT SIZES</span>
          <span><b>LIVE</b> QUOTES, NOT ESTIMATES</span>
          <span><b>STRESS</b> BEFORE YOU ENTER</span>
          <span><b>0–100</b> RISK PROFILE</span>
        </div>
      </div>
      <div className="hero-ladder" aria-hidden="true">
        <div className="hero-ladder-title"><span>EXIT LADDER</span><span>SIZE →</span></div>
        {heroRungs.map(rung => <div className="hero-rung" key={rung.label}><span>{rung.label}</span><i style={{ width: `${rung.width}%` }}/></div>)}
        <p className="hero-ladder-note">The seven exit sizes tested on every token. Bar length is size on a log scale — a motif, not market data.</p>
      </div>
    </section>

    <nav className="flow-nav" aria-label="Trader flow">{steps.map((step, i) => <a key={step.id} href={`#${step.id}`}><span>0{i + 1}</span>{step.label}</a>)}</nav>

    <section id="find" className="flow-section">
      <SectionHead index="01" title="FIND" detail="PICK THE TOKEN"/>
      <div className="card">
        <form onSubmit={event => { event.preventDefault(); void submitSearch(); }}>
          <label htmlFor="mint">SOLANA TOKEN MINT, NAME, OR SYMBOL</label>
          <div className="input-row"><input id="mint" value={address} onChange={event => setAddress(event.target.value)} placeholder="Paste a mint address, or search a name / symbol…" spellCheck={false} maxLength={100} required/><button disabled={loading || searching}>{loading ? "SIZING…" : searching ? "SEARCHING…" : "SIZE MY EXIT"}<ArrowUpRight size={16}/></button></div>
        </form>
        <div className="input-foot"><span>POOLS · HOLDERS · AUTHORITY · MARKET CONDITION</span><MintPresets onSelect={setAddress}/></div>
        {error && <p className="error-line" role="alert"><AlertTriangle size={15}/>{error}</p>}
        {candidates && <div className="search-results" role="listbox" aria-label="Matching tokens">
          <p className="source-note">Several tokens match — pick one. Nothing is inspected until you choose.</p>
          {candidates.map(candidate => <button type="button" key={candidate.mint} className="candidate-row" role="option" aria-selected={false} onClick={() => void inspect(candidate.mint)}>
            <strong>{candidate.symbol} · {candidate.name}</strong>
            <span className="address">{candidate.mint}</span>
            <span>{candidate.poolCount} pool{candidate.poolCount === 1 ? "" : "s"} · top pool {short(candidate.topPoolAddress)} · {money(candidate.reserveUsd)} reserve · {money(candidate.priceUsd)} spot</span>
          </button>)}
        </div>}
        {loading && <div className="loading-panel" role="status"><LoaderCircle size={16}/><span>PRICING SEVEN EXITS · UP TO 9 SECONDS</span></div>}
      </div>
      {report && <TokenStrip key={report.inspectedAt} report={report}/>}
    </section>

    <section id="size-exit" className="flow-section">
      <SectionHead index="02" title="SIZE THE EXIT" detail="WHAT DOES EACH SIZE COST?"/>
      <p className="section-intro">Seven hypothetical exits on one ladder. Live Jupiter quotes into USDC, sized from CoinGecko spot, beside model estimates from the reserve curve — and the largest size that still fits the cost caps.</p>
      {report ? <>
        <ExitLadder report={report} extraQuotes={extraQuotes} selectedSize={selectedSize} onSelectSize={setSelectedSize}/>
        {extraProgress && <p className="progress-line" role="status">{extraProgress}</p>}
        <CapacityPanel report={report}/>
        <h3 className="sub-heading">CORE QUOTES · $100 / $1,000 / $10,000</h3>
        <ExitQuotes report={report}/>
        <h3 className="sub-heading">ESTIMATE VS QUOTE · FULL TABLE</h3>
        <EstimateVsQuoteTable report={report} extraQuotes={extraQuotes} selectedSize={selectedSize} onSelectSize={setSelectedSize}/>
      </> : <Empty text="Inspect a mint to request $100–$10,000 exit quotes, model estimates, and stress scenarios."/>}
    </section>

    <section id="stress" className="flow-section">
      <SectionHead index="03" title="STRESS" detail="WHAT IF LIQUIDITY THINS?"/>
      <p className="section-intro">The same exit under thinner liquidity. Stressed numbers are a labelled reserve-curve proxy, never quotes and never market events; the live Jupiter quote stays the unstressed baseline.</p>
      {report ? <div className="card"><StressPanel report={report} selectedSize={selectedSize}/></div>
        : <Empty text="Stress scenarios appear with the inspection. Pick an exit size above to stress it."/>}
    </section>

    <section id="risk" className="flow-section">
      <SectionHead index="04" title="RISK" detail="READ THE PROFILE"/>
      {report ? <>
        <AssessmentPanel report={report}/>
        <RiskProfilePanel report={report}/>
      </> : <Empty text="A status appears with its reasons after inspection. The risk profile is a documented heuristic, shown beside the status."/>}
    </section>

    <section id="evidence" className="flow-section">
      <SectionHead index="05" title="EVIDENCE" detail="POOLS · HOLDERS · AUTHORITY"/>
      <p className="section-intro">Supporting evidence behind the sizing: pool reserves, holders, mint/freeze authority, and provider notes. Context for the exit test above — reserve is never presented as executable depth.</p>
      {report ? <InspectionDossier key={report.inspectedAt} report={report}/>
        : <Empty text="Pool, holder, and authority evidence appears here after an inspection."/>}
    </section>

    <footer>
      <div><strong>EXIT CAPACITY</strong> · READ-ONLY, POINT-IN-TIME<br/>Data by CoinGecko · quotes by Jupiter</div>
      <div>10 request units / minute / IP · inspect 1, search 1, quote 1<br/>Rate limit, cold-request guard &amp; mint cache are per instance; resets and extra instances weaken them. Nothing is stored between inspections.</div>
    </footer>
  </main>;
}

function SectionHead({ index, title, detail }: { index: string; title: string; detail: string }) {
  return <div className="section-head"><span className="section-index">{index}</span><h2>{title}</h2><span className="section-detail">{detail}</span></div>;
}

/** Ladder steps with an exit arrow — the product in one mark. */
function BrandMark() {
  return <svg width="25" height="25" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="2.5" y="15" width="4" height="6.5" rx="1.2" fill="#8b9cf9"/>
    <rect x="8.5" y="11.5" width="4" height="10" rx="1.2" fill="#2dd4ee" opacity="0.55"/>
    <rect x="14.5" y="8" width="4" height="13.5" rx="1.2" fill="#2dd4ee"/>
    <path d="M13.5 6.5 20 2.8" stroke="#e9effc" strokeWidth="2" strokeLinecap="round"/>
    <path d="M15.6 2.6H20v4.4" stroke="#e9effc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}
