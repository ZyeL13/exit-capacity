"use client";

import React, { useEffect, useState } from "react";
import { Activity, AlertTriangle, ArrowUpRight, Crosshair, ScanSearch, ShieldCheck, Terminal } from "lucide-react";
import { money, short } from "@/lib/presentation";
import { validMint } from "@/lib/input";
import { EXTRA_SIZES } from "@/lib/exit-math";
import type { ExitQuote, InspectionReport, SearchCandidate } from "@/lib/types";
import { AssessmentPanel, CapacityPanel, Empty, EstimateVsQuoteTable, ExitQuotes, InspectionDossier, RiskProfilePanel, StressPanel } from "./report-evidence";
import { MintPresets } from "./mint-presets";

const steps = [
  { id: "find", label: "FIND" },
  { id: "size-exit", label: "SIZE THE EXIT" },
  { id: "stress", label: "STRESS" },
  { id: "risk", label: "RISK" }
];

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
          // That size stays model-only in the comparison table; never invent a quote.
        }
      }
      if (!cancelled) setExtraProgress(null);
    })();
    return () => { cancelled = true; };
  }, [report]);

  return <main className="shell">
    <header className="topbar">
      <a className="brand" href="#find"><div className="brand-mark"><Crosshair size={20}/></div><div><div className="brand-name">EXIT CAPACITY</div><div className="brand-sub">EXIT SIZING TERMINAL / SOLANA</div></div></a>
      <div className="top-status">READ ONLY <span>/</span> POINT-IN-TIME</div>
    </header>
    <section className="hero">
      <div className="eyebrow"><Terminal size={14}/> FIELD CONSOLE BUILD 0.1.0</div>
      <h1>KNOW YOUR EXIT<br/><em>BEFORE YOU ENTER.</em></h1>
      <p className="hero-copy">Find a token. Size the exit. Stress the liquidity. Read the risk.<br/>One inspection, seven exit sizes, no execution — the decision stays yours.</p>
    </section>
    <nav className="flow-nav" aria-label="Trader flow">{steps.map((step, i) => <a key={step.id} href={`#${step.id}`}><span>0{i + 1}</span>{step.label}</a>)}</nav>

    <section id="find" className="investigation-section">
      <Step number="01" title="FIND" detail="PICK THE TOKEN" icon={<ScanSearch size={17}/>}/>
      <div className="inspect-panel">
        <form onSubmit={event => { event.preventDefault(); void submitSearch(); }}>
          <label htmlFor="mint">SOLANA TOKEN MINT, NAME, OR SYMBOL</label>
          <div className="input-row"><input id="mint" value={address} onChange={event => setAddress(event.target.value)} placeholder="Paste a mint address, or search a name / symbol…" spellCheck={false} maxLength={100} required/><button disabled={loading || searching}>{loading ? "INSPECTING…" : searching ? "SEARCHING…" : "INSPECT TOKEN"}<ArrowUpRight size={15}/></button></div>
        </form>
        <div className="input-foot"><span>POOLS · HOLDERS · AUTHORITY · MARKET CONDITION</span><MintPresets onSelect={setAddress}/></div>
        {error && <p className="error-line" role="alert"><AlertTriangle size={14}/>{error}</p>}
        {candidates && <div className="search-results" role="listbox" aria-label="Matching tokens">
          <p className="source-note">Several tokens match — pick one. Nothing is inspected until you choose.</p>
          {candidates.map(candidate => <button type="button" key={candidate.mint} className="candidate-row" role="option" aria-selected={false} onClick={() => void inspect(candidate.mint)}>
            <strong>{candidate.symbol} · {candidate.name}</strong>
            <span className="address">{candidate.mint}</span>
            <span>{candidate.poolCount} pool{candidate.poolCount === 1 ? "" : "s"} · top pool {short(candidate.topPoolAddress)} · {money(candidate.reserveUsd)} reserve · {money(candidate.priceUsd)} spot</span>
          </button>)}
        </div>}
        {loading && <div className="loading-panel" role="status"><Activity size={16}/><span>GATHERING EVIDENCE AND QUOTES · UP TO 9 SECONDS</span></div>}
      </div>
      {report && <InspectionDossier key={report.inspectedAt} report={report}/>}
    </section>

    <section id="size-exit" className="investigation-section">
      <Step number="02" title="SIZE THE EXIT" detail="WHAT DOES EACH SIZE COST?" icon={<ArrowUpRight size={17}/>}/>
      <p className="section-intro">Seven hypothetical exits. Live Jupiter quotes into USDC, sized from CoinGecko spot, beside model estimates from the reserve curve — and the largest size that still fits the cost caps.</p>
      {report ? <>
        <ExitQuotes report={report}/>
        {extraProgress && <p className="progress-line" role="status">{extraProgress}</p>}
        <h3 className="sub-heading">ESTIMATE VS QUOTE</h3>
        <EstimateVsQuoteTable report={report} extraQuotes={extraQuotes} selectedSize={selectedSize} onSelectSize={setSelectedSize}/>
        <CapacityPanel report={report}/>
      </> : <Empty text="Inspect a mint to request $100–$10,000 exit quotes, model estimates, and stress scenarios."/>}
    </section>

    <section id="stress" className="investigation-section">
      <Step number="03" title="STRESS" detail="WHAT IF LIQUIDITY THINS?" icon={<Activity size={17}/>}/>
      <p className="section-intro">The same exit under thinner liquidity. Stressed numbers are a labelled reserve-curve proxy, never quotes and never market events; the live Jupiter quote stays the unstressed baseline.</p>
      {report ? <StressPanel report={report} selectedSize={selectedSize}/> : <Empty text="Stress scenarios appear with the inspection. Pick an exit size above to stress it."/>}
    </section>

    <section id="risk" className="investigation-section">
      <Step number="04" title="RISK" detail="READ THE PROFILE" icon={<ShieldCheck size={17}/>}/>
      {report ? <>
        <AssessmentPanel report={report}/>
        <RiskProfilePanel report={report}/>
      </> : <Empty text="A status appears with its reasons after inspection. The risk profile is a documented heuristic, shown beside the status."/>}
    </section>

    <footer><div>EXIT CAPACITY · READ-ONLY, POINT-IN-TIME<br/>Data by CoinGecko · quotes by Jupiter</div><div>10 request units / minute / IP · inspect 1, search 1, quote 1<br/>Rate limit, cold-request guard &amp; mint cache are per instance; resets and extra instances weaken them. Nothing is stored between inspections.</div></footer>
  </main>;
}

function Step({ number, title, detail, icon }: { number: string; title: string; detail: string; icon: React.ReactNode }) {
  return <div className="step-heading"><div><span className="step-number">{number}</span>{icon}<h2>{title}</h2></div><span>{detail}</span></div>;
}
