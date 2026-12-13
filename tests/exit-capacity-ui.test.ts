import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { inspection } from "./fixtures";
import type { InspectionReport } from "../lib/types";

type Rendered = { home: string; estimate: string; stress: string; risk: string; ladder: string; strip: string };
function render(report: InspectionReport): Rendered {
  const result = spawnSync(process.execPath, ["--import", "tsx", "tests/render-followup.tsx"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)), input: JSON.stringify(report), encoding: "utf8", timeout: 20_000
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return JSON.parse(result.stdout) as Rendered;
}
const rendered = render(inspection());
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("EXIT CAPACITY: estimate-vs-quote table lists all seven sizes with model and live quotes", () => {
  const { estimate } = rendered;
  const body = estimate.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? "";
  assert.equal((body.match(/<tr/g) ?? []).length, 7);
  for (const size of ["$100", "$250", "$500", "$1,000", "$2,500", "$5,000", "$10,000"]) assert.ok(estimate.includes(size), size);
  // Core sizes carry the fixture's live quotes; extra sizes are still pending.
  assert.ok(estimate.includes("Quoting…"));
  for (const text of ["MODEL OUTPUT · PROXY", "JUPITER QUOTE", "SLIPPAGE VS MODEL", "reserve-curve proxy", "not a quote"]) assert.ok(estimate.includes(text), text);
  assert.equal((estimate.match(/aria-pressed="true"/g) ?? []).length, 1);
});

test("EXIT CAPACITY: stress panel defaults to reserve −25% and capacity shows the verified size", () => {
  const { stress } = rendered;
  for (const text of ["LIQUIDITY STRESS", "Reserve −25%", "Baseline", "BASELINE · MODEL", "STRESSED · PROXY", "stressed numbers are never quotes", "EXIT CAPACITY", "$1,182", "first size known to break a cap", "$1,337"]) assert.ok(stress.includes(text), text);
});

test("EXIT CAPACITY: risk panel shows score, classification, factors and method", () => {
  const { risk } = rendered;
  assert.ok(risk.includes("<strong>38</strong>"));
  for (const text of ["MODERATE", "EXIT RISK PROFILE", "Deterministic heuristic", "How this score is calculated", "Weights: pool liquidity 20", "does not change the status above", "Pool liquidity", "Execution cost"]) assert.ok(risk.includes(text), text);
});

test("EXIT CAPACITY: exit ladder shows seven sizes with capacity marker and beyond-capacity tags", () => {
  const { ladder, strip } = rendered;
  assert.equal((ladder.match(/class="ladder-row/g) ?? []).length, 7);
  for (const size of ["$100", "$250", "$500", "$1,000", "$2,500", "$5,000", "$10,000"]) assert.ok(ladder.includes(size), size);
  // Fixture capacity is $1,182: $1,000 is the boundary rung, larger sizes are beyond.
  assert.equal((ladder.match(/class="capacity-badge"/g) ?? []).length, 1);
  assert.equal((ladder.match(/BEYOND CAPACITY/g) ?? []).length, 3);
  assert.equal((ladder.match(/aria-pressed="true"/g) ?? []).length, 1);
  for (const text of ["EXIT LADDER", "Jupiter quote (live)", "Model estimate (proxy)", "not executable depth", "Quoting…"]) assert.ok(ladder.includes(text), text);
  for (const text of ["PRIMARY POOL RESERVE · BOTH SIDES", "not executable depth"]) assert.ok(strip.includes(text), text);
});

test("EXIT CAPACITY: home is rebranded, search flow and new panels are wired", () => {
  const { home } = rendered;
  assert.ok(home.includes("EXIT CAPACITY"));
  assert.ok(!home.includes("EXIT PROTOCOL"));
  for (const text of ["SOLANA TOKEN MINT, NAME, OR SYMBOL", "Inspect a mint to request $100–$10,000 exit quotes", "The risk profile is a documented heuristic"]) assert.ok(home.includes(text), text);
  const page = read("app/page.tsx");
  for (const snippet of [
    "<EstimateVsQuoteTable report={report} extraQuotes={extraQuotes} selectedSize={selectedSize} onSelectSize={setSelectedSize}/>",
    "<CapacityPanel report={report}/>",
    "<StressPanel report={report} selectedSize={selectedSize}/>",
    "<RiskProfilePanel report={report}/>",
    "/api/search?q=${encodeURIComponent(query)}",
    "/api/quotes?mint=${report.token.address}&size=${size}",
    "Several tokens match — pick one. Nothing is inspected until you choose."
  ]) assert.ok(page.includes(snippet), snippet);
  for (const file of ["app/page.tsx", "app/layout.tsx", "app/report-evidence.tsx", "lib/analyzer.ts"]) assert.ok(!read(file).includes("EXIT PROTOCOL"), `${file} still says EXIT PROTOCOL`);
  const css = read("app/globals.css");
  for (const className of [".size-selector", ".candidate-row", ".risk-panel", ".capacity-panel", ".stress-panel", ".progress-line"]) assert.ok(css.includes(className), className);
});
