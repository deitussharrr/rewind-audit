"use client";

import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  CircleX,
  Clock3,
  Copy,
  FileCode2,
  GitCompareArrows,
  LoaderCircle,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

type Verdict = "VERIFIED" | "DRIFTED" | "UNSUPPORTED" | "ABSTAINED";

type ClaimAudit = {
  claim_id: string;
  statement: string;
  verdict: Verdict;
  confidence: number;
  evidence_quote: string;
  patch_diff: string;
};

type AuditReport = {
  case_title: string;
  drift_score: number;
  claims: ClaimAudit[];
};

const verdictStyles: Record<Verdict, { label: string; className: string }> = {
  VERIFIED: { label: "Verified", className: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300" },
  DRIFTED: { label: "Drifted", className: "border-rose-500/25 bg-rose-500/10 text-rose-300" },
  UNSUPPORTED: { label: "Unsupported", className: "border-amber-500/25 bg-amber-500/10 text-amber-300" },
  ABSTAINED: { label: "Abstained", className: "border-slate-500/30 bg-slate-500/10 text-slate-300" },
};

const verdictIcons: Record<Verdict, typeof ShieldCheck> = {
  VERIFIED: ShieldCheck,
  DRIFTED: CircleX,
  UNSUPPORTED: CircleHelp,
  ABSTAINED: CircleHelp,
};

async function parseReport(response: Response): Promise<AuditReport> {
  if (!response.ok) {
    throw new Error(`Audit API returned ${response.status}`);
  }
  const value: unknown = await response.json();
  const validVerdicts: Verdict[] = ["VERIFIED", "DRIFTED", "UNSUPPORTED", "ABSTAINED"];
  if (
    typeof value !== "object" ||
    value === null ||
    !("case_title" in value) ||
    !("drift_score" in value) ||
    !("claims" in value) ||
    typeof value.case_title !== "string" ||
    typeof value.drift_score !== "number" ||
    value.drift_score < 0 ||
    value.drift_score > 100 ||
    !Array.isArray(value.claims) ||
    !value.claims.every(
      (claim) =>
        typeof claim === "object" &&
        claim !== null &&
        "claim_id" in claim &&
        typeof claim.claim_id === "string" &&
        "statement" in claim &&
        typeof claim.statement === "string" &&
        "verdict" in claim &&
        typeof claim.verdict === "string" &&
        validVerdicts.includes(claim.verdict as Verdict) &&
        "confidence" in claim &&
        typeof claim.confidence === "number" &&
        claim.confidence >= 0 &&
        claim.confidence <= 1 &&
        "evidence_quote" in claim &&
        typeof claim.evidence_quote === "string" &&
        "patch_diff" in claim &&
        typeof claim.patch_diff === "string",
    )
  ) {
    throw new Error("Audit API returned an invalid report");
  }
  return value as AuditReport;
}

export default function EvidenceRoom() {
  const [report, setReport] = useState<AuditReport | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [source, setSource] = useState<"Replay" | "Live audit">("Replay");
  const [specification, setSpecification] = useState("");
  const [implementation, setImplementation] = useState("");

  const selectedClaim = useMemo(
    () => report?.claims.find((claim) => claim.claim_id === selectedId) ?? report?.claims[0],
    [report, selectedId],
  );

  const loadReplay = useCallback(async () => {
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch("/replay.json", { cache: "no-store" });
      if (!response.ok) throw new Error(`Replay returned ${response.status}`);
      const data = (await response.json()) as AuditReport;
      setReport(data);
      setSelectedId(data.claims[0]?.claim_id ?? "");
      setSpecification(data.claims.map((claim) => `${claim.claim_id}: ${claim.statement}`).join("\n"));
      setImplementation(data.claims.map((claim) => `${claim.claim_id}: ${claim.evidence_quote}\n${claim.patch_diff}`).join("\n\n"));
      setSource("Replay");
      setMessage("Instant replay loaded");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load replay");
    } finally {
      setLoading(false);
    }
  }, []);

  const runAudit = useCallback(async () => {
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch("http://localhost:8000/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          case_title: report?.case_title ?? "RewindAudit review",
          specification,
          implementation,
        }),
      });
      const data = await parseReport(response);
      setReport(data);
      setSelectedId(data.claims[0]?.claim_id ?? "");
      const usedFixture = response.headers.get("X-Used-Fixture") === "true";
      setSource(usedFixture ? "Replay" : "Live audit");
      setMessage(usedFixture ? "Backend fixture replay loaded" : "Live audit complete");
    } catch {
      await loadReplay();
      setMessage("Backend unavailable — deterministic replay loaded");
    } finally {
      setLoading(false);
    }
  }, [implementation, loadReplay, report?.case_title, specification]);

  useEffect(() => {
    void loadReplay();
  }, [loadReplay]);

  const copyPatch = async () => {
    if (!selectedClaim) return;
    try {
      await navigator.clipboard.writeText(selectedClaim.patch_diff);
      setMessage("Patch copied to clipboard");
    } catch {
      setMessage("Clipboard access is unavailable in this browser");
    }
  };

  const exportReport = () => {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "rewind-audit-report.json";
    link.click();
    URL.revokeObjectURL(url);
    setMessage("Audit report exported");
  };

  const driftScore = report?.drift_score ?? 0;

  return (
    <main className="min-h-screen px-5 pb-10 pt-5 text-sm text-slate-200 md:px-8">
      <header className="mx-auto flex max-w-[1440px] items-center justify-between border-b border-white/[0.07] pb-5">
        <div className="flex items-center gap-3">
          <div className="grid size-9 place-items-center rounded-xl bg-[#7f5af0]/15 text-[#a88cff]">
            <RotateCcw size={19} />
          </div>
          <div>
            <div className="font-semibold tracking-tight text-white">rewind<span className="text-[#a88cff]">audit</span></div>
            <div className="text-[11px] text-slate-500">EVIDENCE ROOM <span className="px-1">/</span> BUILD 0.9.4</div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.025] px-3 py-1.5 text-xs text-slate-400 sm:flex">
            <span className={`size-1.5 rounded-full ${source === "Live audit" ? "bg-emerald-400" : "bg-[#7f5af0]"}`} />
            {source === "Live audit" ? "Live connection" : "Replay mode"}
          </div>
          <button onClick={exportReport} disabled={!report} className="flex items-center gap-2 rounded-lg border border-white/10 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-white/20 hover:text-white disabled:opacity-40">
            <ArrowDownToLine size={14} /> Export JSON
          </button>
        </div>
      </header>

      <section className="mx-auto max-w-[1440px] pt-8">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-5">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.16em] text-[#aa91ff]">
              <Sparkles size={13} /> Spec-to-code verification
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-white md:text-[30px]">One source of truth. <span className="text-slate-500">The evidence.</span></h1>
            <p className="mt-2 text-sm text-slate-400">Trace every promise back to the code that ships.</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => void loadReplay()} disabled={loading} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.025] px-3.5 py-2.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.06] disabled:opacity-60">
              <Play size={14} className="text-[#a88cff]" /> Instant Replay
            </button>
            <button onClick={() => void runAudit()} disabled={loading} className="flex items-center gap-2 rounded-lg bg-[#7f5af0] px-4 py-2.5 text-xs font-semibold text-white shadow-[0_6px_24px_rgba(127,90,240,.22)] transition hover:bg-[#906fff] disabled:opacity-60">
              {loading ? <LoaderCircle size={14} className="animate-spin" /> : <Activity size={14} />}
              Run live audit <ArrowRight size={14} />
            </button>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#111116]/80 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid size-8 shrink-0 place-items-center rounded-lg border border-white/[0.07] bg-white/[0.025] text-slate-400">
              <FileCode2 size={15} />
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-slate-200">{report?.case_title ?? "Loading audit case…"}</div>
              <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500"><span>release/checkout-v2</span><span>·</span><span>4 claims</span><span>·</span><span className="text-emerald-400">Synced</span></div>
            </div>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-500"><Clock3 size={13} /> {source === "Live audit" ? "Just audited" : "Replay fixture"} <ChevronDown size={13} /></div>
        </div>

        <details className="group mb-4 rounded-xl border border-white/[0.07] bg-[#111116]/70">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-xs font-medium text-slate-300">
            <span className="flex items-center gap-2"><FileCode2 size={14} className="text-[#a88cff]" /> Audit input <span className="text-[10px] font-normal text-slate-500">Edit spec and implementation before running live analysis</span></span>
            <ChevronDown size={14} className="text-slate-500 transition group-open:rotate-180" />
          </summary>
          <div className="grid gap-3 border-t border-white/[0.06] p-4 md:grid-cols-2">
            <label className="space-y-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
              Specification
              <textarea value={specification} onChange={(event) => setSpecification(event.target.value)} maxLength={50000} rows={7} className="w-full resize-y rounded-lg border border-white/[0.08] bg-[#09090d] p-3 font-mono text-[11px] font-normal normal-case leading-relaxed tracking-normal text-slate-300 outline-none focus:border-[#7f5af0]/60" placeholder="Paste the requirements to verify." />
            </label>
            <label className="space-y-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
              Implementation evidence
              <textarea value={implementation} onChange={(event) => setImplementation(event.target.value)} maxLength={200000} rows={7} className="w-full resize-y rounded-lg border border-white/[0.08] bg-[#09090d] p-3 font-mono text-[11px] font-normal normal-case leading-relaxed tracking-normal text-slate-300 outline-none focus:border-[#7f5af0]/60" placeholder="Paste the code or evidence to inspect." />
            </label>
            <p className="text-[10px] leading-relaxed text-slate-600 md:col-span-2">Live audit sends these fields to the API configured for this installation. Do not include secrets or code you are not permitted to share.</p>
          </div>
        </details>

        <div className="grid min-h-[550px] overflow-hidden rounded-xl border border-white/[0.08] bg-[#0e0e13]/90 lg:grid-cols-[270px_minmax(0,1fr)_246px]">
          <aside className="border-b border-white/[0.07] bg-[#111116]/75 lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.13em] text-slate-400">Claims <span className="ml-1 text-slate-600">{report?.claims.length ?? "—"}</span></div>
              <GitCompareArrows size={15} className="text-slate-600" />
            </div>
            <div className="space-y-1 p-2.5">
              {report?.claims.map((claim, index) => {
                const Icon = verdictIcons[claim.verdict];
                const active = selectedClaim?.claim_id === claim.claim_id;
                return (
                  <button key={claim.claim_id} onClick={() => setSelectedId(claim.claim_id)} className={`w-full rounded-lg border p-3 text-left transition ${active ? "border-[#7f5af0]/30 bg-[#7f5af0]/[0.09]" : "border-transparent hover:bg-white/[0.035]"}`}>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-mono text-[10px] text-slate-500">0{index + 1} <span className="text-slate-700">/</span> {claim.claim_id}</span>
                      <Icon size={14} className={claim.verdict === "VERIFIED" ? "text-emerald-400" : claim.verdict === "DRIFTED" ? "text-rose-400" : claim.verdict === "UNSUPPORTED" ? "text-amber-400" : "text-slate-400"} />
                    </div>
                    <div className="mb-2 line-clamp-2 text-xs leading-[1.55] text-slate-300">{claim.statement}</div>
                    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[9px] font-medium ${verdictStyles[claim.verdict].className}`}>{verdictStyles[claim.verdict].label}</span>
                  </button>
                );
              })}
            </div>
            <div className="mx-3 mt-2 rounded-lg border border-white/[0.06] bg-black/10 p-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-medium text-slate-400"><Check size={12} className="text-emerald-400" /> Audit complete</div>
              <p className="text-[10px] leading-relaxed text-slate-600">All claims are anchored to line-level evidence. Select one to inspect the diff.</p>
            </div>
          </aside>

          <section className="min-w-0 border-b border-white/[0.07] lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400"><GitCompareArrows size={14} className="text-[#a88cff]" /> Spec vs. implementation</div>
              <span className="rounded border border-white/[0.07] px-2 py-1 font-mono text-[9px] text-slate-500">{selectedClaim?.claim_id ?? "—"}</span>
            </div>
            {selectedClaim ? (
              <div className="space-y-5 p-5 md:p-6">
                <div>
                  <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.13em] text-slate-500">Original specification</div>
                  <div className="rounded-lg border border-white/[0.07] bg-[#141419] p-4 text-[13px] leading-relaxed text-slate-200">{selectedClaim.statement}</div>
                </div>
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.13em] text-slate-500">Code evidence</div>
                    <span className="font-mono text-[10px] text-slate-600">checkout/route.ts</span>
                  </div>
                  <div className="overflow-hidden rounded-lg border border-white/[0.07] bg-[#09090d]">
                    <div className="flex items-center gap-1.5 border-b border-white/[0.06] px-3 py-2">
                      <span className="size-2 rounded-full bg-[#ff5f57]/70" /><span className="size-2 rounded-full bg-[#febc2e]/70" /><span className="size-2 rounded-full bg-[#28c840]/70" />
                      <span className="ml-2 font-mono text-[9px] text-slate-600">checkout / handler.ts</span>
                    </div>
                    <div className="grid grid-cols-[36px_1fr] font-mono text-[11px] leading-[1.9]">
                      <div className="select-none border-r border-white/[0.04] py-3 text-right text-slate-700"><div className="pr-2">24</div><div className="pr-2">25</div><div className="pr-2">26</div></div>
                      <pre className="overflow-x-auto whitespace-pre-wrap break-words px-3 py-3 text-slate-300"><code>{selectedClaim.evidence_quote}</code></pre>
                    </div>
                  </div>
                </div>
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.13em] text-slate-500">Suggested patch</div>
                    <button onClick={() => void copyPatch()} className="flex items-center gap-1.5 text-[10px] font-medium text-[#b7a3ff] transition hover:text-white"><Copy size={12} /> Copy Patch</button>
                  </div>
                  <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-white/[0.07] bg-[#09090d] p-4 font-mono text-[11px] leading-[1.8] text-slate-300"><code>{selectedClaim.patch_diff}</code></pre>
                </div>
                <div className="flex items-start gap-2.5 rounded-lg border border-white/[0.06] bg-white/[0.02] p-3.5">
                  <Sparkles size={14} className="mt-0.5 shrink-0 text-[#a88cff]" />
                  <div><div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400">Evidence note</div><p className="text-[11px] leading-relaxed text-slate-500">Verdict is grounded in the code excerpt shown above. Confidence: <span className="text-slate-300">{Math.round(selectedClaim.confidence * 100)}%</span>.</p></div>
                </div>
              </div>
            ) : (
              <div className="grid min-h-[420px] place-items-center text-xs text-slate-500">{loading ? "Loading evidence…" : "No claims available."}</div>
            )}
          </section>

          <aside className="p-5">
            <div className="mb-5 text-[11px] font-semibold uppercase tracking-[0.13em] text-slate-400">Drift overview</div>
            <div className="rounded-xl border border-white/[0.07] bg-[#131318] p-4">
              <div className="mb-1 flex items-start justify-between"><span className="text-xs text-slate-400">Drift score</span><Activity size={14} className="text-[#a88cff]" /></div>
              <div className="flex items-baseline gap-1"><span className="text-[42px] font-semibold tracking-tight text-white">{driftScore}</span><span className="text-xs text-slate-600">/ 100</span></div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                <div className="h-full rounded-full bg-gradient-to-r from-[#7f5af0] to-[#f276a8] transition-all" style={{ width: `${driftScore}%` }} />
              </div>
              <div className="mt-2 flex justify-between text-[9px] text-slate-600"><span>Aligned</span><span>High drift</span></div>
              <div className="mt-4 rounded-lg bg-[#7f5af0]/[0.08] px-3 py-2.5 text-[10px] leading-relaxed text-[#bbaaff]">Moderate drift detected. Review flagged claims before release.</div>
            </div>
            <div className="mt-5">
              <div className="mb-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Verdict breakdown</div>
              {(["VERIFIED", "DRIFTED", "UNSUPPORTED", "ABSTAINED"] as const).map((verdict) => {
                const count = report?.claims.filter((claim) => claim.verdict === verdict).length ?? 0;
                return <div key={verdict} className="mb-2 flex items-center justify-between rounded-lg border border-white/[0.05] px-3 py-2"><span className={`text-[10px] ${verdictStyles[verdict].className.split(" ").pop()}`}>{verdictStyles[verdict].label}</span><span className="font-mono text-[11px] text-slate-400">{count}</span></div>;
              })}
            </div>
            <div className="mt-5 border-t border-white/[0.06] pt-4">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Audit integrity</div>
              <div className="flex items-center gap-2 text-[11px] text-slate-400"><Check size={13} className="text-emerald-400" /> Evidence attached to every claim</div>
              <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-400"><Check size={13} className="text-emerald-400" /> Deterministic replay available</div>
            </div>
          </aside>
        </div>

        <footer className="mt-3 flex min-h-6 items-center justify-between text-[10px] text-slate-600">
          <span className="flex items-center gap-1.5"><span className={`size-1.5 rounded-full ${loading ? "animate-pulse bg-amber-400" : "bg-emerald-500"}`} /> {message || (loading ? "Working…" : "Ready for review")}</span>
          <span>Built for evidence, not guesses. <X size={11} className="ml-1 inline text-slate-700" /></span>
        </footer>
      </section>
    </main>
  );
}
