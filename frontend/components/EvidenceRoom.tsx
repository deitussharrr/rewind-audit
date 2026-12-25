"use client";

import {
  Activity,
  ArrowDownToLine,
  Check,
  ChevronDown,
  CircleHelp,
  CircleX,
  Copy,
  FileCode2,
  GitCompareArrows,
  LoaderCircle,
  Play,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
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

type SavedCase = {
  id: string;
  title: string;
  specification: string;
  implementation: string;
  report: AuditReport | null;
  source: "fixture" | "live" | null;
  savedAt: string;
};

const USE_API_PROXY = process.env.NEXT_PUBLIC_USE_API_PROXY === "true";
const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/+$/, "");
const AUDIT_ENDPOINT = USE_API_PROXY ? "/api/audit" : `${API_BASE_URL}/audit`;
const SAVED_CASES_KEY = "rewind-audit-saved-cases";

const PLANNED_INTEGRATIONS = [
  { name: "GitHub Pull Requests", detail: "Post claim verdicts & inline patch diffs on every PR." },
  { name: "GitLab MR Checks", detail: "Block merges when drift score exceeds your threshold." },
  { name: "CI/CD Pipelines", detail: "Run headless POST /audit checks in GitHub Actions or Jenkins." },
  { name: "Linear & Jira Specs", detail: "Pull acceptance criteria directly from linked tickets." },
  { name: "Slack Alerts", detail: "Notify release owners on DRIFTED or ABSTAINED verdicts." },
] as const;

const verdictStyles: Record<Verdict, { color: string; icon: typeof ShieldCheck }> = {
  VERIFIED: { color: "text-emerald-300", icon: ShieldCheck },
  DRIFTED: { color: "text-rose-300", icon: CircleX },
  UNSUPPORTED: { color: "text-amber-300", icon: CircleHelp },
  ABSTAINED: { color: "text-slate-300", icon: CircleHelp },
};

function isAuditReport(value: unknown): value is AuditReport {
  const validVerdicts: Verdict[] = ["VERIFIED", "DRIFTED", "UNSUPPORTED", "ABSTAINED"];
  return (
    typeof value === "object" &&
    value !== null &&
    "case_title" in value &&
    typeof value.case_title === "string" &&
    "drift_score" in value &&
    typeof value.drift_score === "number" &&
    value.drift_score >= 0 &&
    value.drift_score <= 100 &&
    "claims" in value &&
    Array.isArray(value.claims) &&
    value.claims.every(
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
  );
}

function isSavedCase(value: unknown): value is SavedCase {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "title" in value &&
    typeof value.title === "string" &&
    "specification" in value &&
    typeof value.specification === "string" &&
    "implementation" in value &&
    typeof value.implementation === "string" &&
    "report" in value &&
    (value.report === null || isAuditReport(value.report)) &&
    "source" in value &&
    (value.source === null || value.source === "fixture" || value.source === "live") &&
    "savedAt" in value &&
    typeof value.savedAt === "string"
  );
}

async function parseReport(response: Response): Promise<AuditReport> {
  if (!response.ok) {
    throw new Error(`Audit API returned ${response.status}`);
  }

  const value: unknown = await response.json();
  if (!isAuditReport(value)) {
    throw new Error("Audit API returned an invalid report");
  }

  return value as AuditReport;
}

function DiffPreview({ patch }: { patch: string }) {
  const rawLines = patch.split(/\r?\n/);
  const lines = rawLines.some((line) => line.trim().length > 0)
    ? rawLines
    : ["  // No diff lines provided"];

  return (
    <div className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#090b10]">
      <div className="flex items-center gap-2 border-b border-white/[0.08] px-4 py-2.5">
        <span className="text-[11px] font-medium text-slate-400">Suggested patch</span>
        <span className="ml-auto font-mono text-[10px] text-slate-600">diff</span>
      </div>
      <div className="overflow-x-auto py-2 font-mono text-xs leading-6">
        {lines.map((line, index) => {
          const kind = line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : line.startsWith("@@") ? "hunk" : "context";
          const styles = {
            add: "bg-emerald-400/[0.08] text-emerald-200",
            remove: "bg-rose-400/[0.08] text-rose-200",
            hunk: "bg-violet-400/[0.08] text-violet-200",
            context: "text-slate-400",
          }[kind];
          const marker = kind === "add" || kind === "remove" ? line[0] : kind === "hunk" ? "@@" : " ";
          const content = kind === "add" || kind === "remove" ? line.slice(1) : line;

          return (
            <div key={`${index}-${line}`} className={`grid min-w-max grid-cols-[3rem_1.5rem_1fr] pr-4 ${styles}`}>
              <span className="select-none border-r border-white/[0.06] pr-3 text-right text-slate-600">{index + 1}</span>
              <span className="select-none px-2 text-center">{marker}</span>
              <pre className="whitespace-pre">{content || " "}</pre>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function EvidenceRoom() {
  const [report, setReport] = useState<AuditReport | null>(null);
  const [replayReport, setReplayReport] = useState<AuditReport | null>(null);
  const [liveReport, setLiveReport] = useState<AuditReport | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState<"info" | "warning" | "error">("info");
  const [source, setSource] = useState<"fixture" | "live">("fixture");
  const [copied, setCopied] = useState(false);
  const [caseTitle, setCaseTitle] = useState("");
  const [specification, setSpecification] = useState("");
  const [implementation, setImplementation] = useState("");
  const [savedCases, setSavedCases] = useState<SavedCase[]>([]);
  const [selectedCase, setSelectedCase] = useState("fixture");

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(SAVED_CASES_KEY);
      if (stored === null) return;

      const parsed: unknown = JSON.parse(stored);
      if (!Array.isArray(parsed) || !parsed.every(isSavedCase)) {
        throw new Error("Saved cases are invalid in browser storage.");
      }
      setSavedCases(parsed);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not load saved cases.");
      setNoticeTone("error");
    }
  }, []);

  const selectedClaim = useMemo(
    () => report?.claims.find((claim) => claim.claim_id === selectedId) ?? report?.claims[0],
    [report, selectedId],
  );

  const showNotice = (text: string, tone: "info" | "warning" | "error" = "info") => {
    setNotice(text);
    setNoticeTone(tone);
  };

  const loadReplay = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    setNotice("");
    try {
      const response = await fetch("/replay.json", { cache: "no-store" });
      if (!response.ok) throw new Error(`Replay returned ${response.status}`);
      const data = (await response.json()) as AuditReport;
      setReport(data);
      setReplayReport(data);
      setSelectedId(data.claims[0]?.claim_id ?? "");
      setCaseTitle(data.case_title);
      setSpecification(data.claims.map((claim) => `${claim.claim_id}: ${claim.statement}`).join("\n"));
      setImplementation(data.claims.map((claim) => `${claim.claim_id}: ${claim.evidence_quote}\n${claim.patch_diff}`).join("\n\n"));
      setSource("fixture");
      setSelectedCase("fixture");
      setCopied(false);
      return true;
    } catch (error) {
      showNotice(error instanceof Error ? error.message : "Could not load replay", "error");
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  const runAudit = useCallback(async () => {
    const specText = specification.trim();
    const implText = implementation.trim();
    if (!specText || !implText) {
      showNotice("Provide both specification and implementation text before running an audit.", "warning");
      return;
    }

    setLoading(true);
    setNotice("");
    let response: Response;
    try {
      response = await fetch(AUDIT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          case_title: caseTitle.trim() || report?.case_title || "RewindAudit review",
          specification: specText,
          implementation: implText,
        }),
      });
    } catch {
      const restored = await loadReplay();
      if (restored) showNotice("Backend unreachable; deterministic replay loaded.", "warning");
      else showNotice("Backend unreachable and the replay fixture could not be loaded.", "error");
      setLoading(false);
      return;
    }

    if (response.status === 503 && USE_API_PROXY) {
      const maybeProxyError = (await response.clone().json().catch(() => null)) as
        | { error?: string }
        | null;
      if (maybeProxyError?.error === "backend_unreachable") {
        const restored = await loadReplay();
        if (restored) showNotice("Backend unreachable; deterministic replay loaded.", "warning");
        else showNotice("Backend unreachable and the replay fixture could not be loaded.", "error");
        setLoading(false);
        return;
      }
    }

    try {
      const data = await parseReport(response);
      const usedFixture = response.headers.get("X-Used-Fixture")?.toLowerCase() === "true";
      const redactedCount = Number(response.headers.get("X-Secrets-Redacted") ?? "0");
      setReport(data);
      setSelectedId(data.claims[0]?.claim_id ?? "");
      setSource(usedFixture ? "fixture" : "live");
      if (!selectedCase.startsWith("saved:")) setSelectedCase(usedFixture ? "fixture" : "live");
      if (!usedFixture) setLiveReport(data);
      setCopied(false);
      if (usedFixture) {
        showNotice("The API returned fixture data; replay mode is active.", "warning");
      } else if (redactedCount > 0) {
        showNotice(
          `Live audit complete (${redactedCount} potential secret${redactedCount === 1 ? "" : "s"} redacted before analysis).`,
          "warning",
        );
      } else {
        showNotice("Live audit complete.", "info");
      }
    } catch (error) {
      const requestId = response.headers.get("X-Request-ID");
      const baseMsg = error instanceof Error ? error.message : "Audit API returned an invalid response.";
      showNotice(requestId ? `${baseMsg} (req ${requestId})` : baseMsg, "error");
    } finally {
      setLoading(false);
    }
  }, [caseTitle, implementation, loadReplay, report?.case_title, selectedCase, specification]);

  const clearInputs = () => {
    setCaseTitle("");
    setSpecification("");
    setImplementation("");
    setReport(null);
    setSelectedId("");
    setSelectedCase("fixture");
    setCopied(false);
    setNotice("");
  };

  const saveCase = () => {
    const id = selectedCase.startsWith("saved:") ? selectedCase.slice("saved:".length) : crypto.randomUUID();
    const savedCase: SavedCase = {
      id,
      title: caseTitle.trim() || report?.case_title || "Untitled case",
      specification,
      implementation,
      report,
      source: report ? source : null,
      savedAt: new Date().toISOString(),
    };
    const updatedCases = [savedCase, ...savedCases.filter((item) => item.id !== id)];

    try {
      window.localStorage.setItem(SAVED_CASES_KEY, JSON.stringify(updatedCases));
      setSavedCases(updatedCases);
      setSelectedCase(`saved:${id}`);
      showNotice(`Saved "${savedCase.title}".`);
    } catch (error) {
      showNotice(error instanceof Error ? `Could not save case: ${error.message}` : "Could not save case.", "error");
    }
  };

  const copyPatch = async () => {
    if (!selectedClaim) return;
    try {
      await navigator.clipboard.writeText(selectedClaim.patch_diff);
      setCopied(true);
      showNotice("Patch copied to clipboard.");
    } catch {
      setCopied(false);
      showNotice("Clipboard access is unavailable in this browser.", "error");
    }
  };

  const exportReport = () => {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "rewind-audit-report.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    showNotice("Audit report exported.");
  };

  const switchCase = (value: string) => {
    if (value === "fixture") {
      void loadReplay();
      return;
    }

    if (value === "live") {
      if (!liveReport) {
        showNotice("No live audit result is available.", "warning");
        return;
      }
      setReport(liveReport);
      setSelectedId(liveReport.claims[0]?.claim_id ?? "");
      setSource("live");
      setSelectedCase("live");
      setCopied(false);
      showNotice("Live audit result restored.");
      return;
    }

    if (value.startsWith("saved:")) {
      const savedCase = savedCases.find((item) => item.id === value.slice("saved:".length));
      if (!savedCase) {
        showNotice("That saved case could not be found.", "error");
        return;
      }
      setCaseTitle(savedCase.title);
      setSpecification(savedCase.specification);
      setImplementation(savedCase.implementation);
      setReport(savedCase.report);
      setSelectedId(savedCase.report?.claims[0]?.claim_id ?? "");
      setSource(savedCase.source ?? "fixture");
      setSelectedCase(value);
      setCopied(false);
      showNotice(`Loaded "${savedCase.title}".`);
    }
  };

  const driftScore = report?.drift_score ?? 0;

  return (
    <main className="min-h-screen px-4 pb-8 pt-4 text-[13px] text-slate-200 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1440px]">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <div className="flex shrink-0 items-center gap-2.5">
              <div className="grid size-8 place-items-center rounded-lg border border-[#7f5af0]/30 bg-[#7f5af0]/[0.12] text-[#b6a1ff]">
                <RotateCcw size={16} />
              </div>
              <div className="font-semibold tracking-tight text-white">
                rewind<span className="text-[#a88cff]">audit</span>
              </div>
            </div>
            <label className="flex min-w-0 max-w-[440px] items-center gap-2 border-l border-white/[0.08] pl-4 text-[11px] text-slate-500">
              CASE
              <span className="relative min-w-0">
                <select
                  aria-label="Case switcher"
                  value={selectedCase}
                  onChange={(event) => switchCase(event.target.value)}
                  className="max-w-full appearance-none truncate rounded-md border border-white/[0.09] bg-[#10131a] py-2 pl-2.5 pr-8 text-xs text-slate-200 outline-none transition hover:border-white/20 focus:border-[#7f5af0]/60"
                >
                  <option value="fixture">Replay fixture · {replayReport?.case_title ?? "Replay fixture"}</option>
                  {liveReport && <option value="live">Live result · {liveReport.case_title}</option>}
                  {savedCases.map((savedCase) => (
                    <option key={savedCase.id} value={`saved:${savedCase.id}`}>Saved · {savedCase.title}</option>
                  ))}
                </select>
                <ChevronDown size={13} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
              </span>
            </label>
          </div>
          <nav aria-label="Audit actions" className="flex items-center gap-2">
            <button
              onClick={saveCase}
              disabled={!caseTitle.trim() && !specification.trim() && !implementation.trim() && !report}
              className="flex items-center gap-2 rounded-md border border-white/[0.1] bg-white/[0.025] px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/[0.07] disabled:opacity-50"
            >
              <Save size={14} /> <span className="hidden sm:inline">Save case</span>
            </button>
            <button
              onClick={() => void loadReplay()}
              disabled={loading}
              className="flex items-center gap-2 rounded-md border border-white/[0.1] bg-white/[0.025] px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/[0.07] disabled:opacity-50"
            >
              <Play size={14} className="text-[#b6a1ff]" /> Instant Replay
            </button>
            <button
              onClick={() => void runAudit()}
              disabled={loading}
              className="flex items-center gap-2 rounded-md bg-[#7f5af0] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#906fff] disabled:opacity-60"
            >
              {loading ? <LoaderCircle size={14} className="animate-spin" /> : <Activity size={14} />}
              Run Audit
            </button>
            <button
              onClick={exportReport}
              disabled={!report}
              className="flex items-center gap-2 rounded-md border border-white/[0.1] px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-white/20 hover:text-white disabled:opacity-40"
            >
              <ArrowDownToLine size={14} /> <span className="hidden sm:inline">Export JSON</span>
            </button>
          </nav>
        </header>

        <section className="pt-5">
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-white">Evidence room</h1>
            <p className="text-[13px] text-slate-500">Trace every promise back to the code that ships.</p>
            <span className="ml-auto flex items-center gap-1.5 text-[11px] text-slate-500">
              <span
                className={`size-1.5 rounded-full ${
                  !report ? "bg-slate-500" : source === "live" ? "bg-emerald-400" : "bg-[#a88cff]"
                }`}
              />
              {!report ? "READY" : source === "live" ? "LIVE AUDIT" : "FIXTURE REPLAY"}
            </span>
          </div>

          <details open className="group mb-3 rounded-lg border border-white/[0.08] bg-[#10131a]/80">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-medium text-slate-300">
              <span className="flex min-w-0 items-center gap-2">
                <FileCode2 size={14} className="shrink-0 text-[#a88cff]" />
                Audit input
                <span className="hidden truncate font-normal text-slate-500 sm:inline">Edit specification and implementation before running</span>
              </span>
              <ChevronDown size={14} className="shrink-0 text-slate-500 transition group-open:rotate-180" />
            </summary>
            <div className="grid gap-3 border-t border-white/[0.08] p-4 md:grid-cols-2">
              <label className="space-y-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Specification
                <textarea
                  value={specification}
                  onChange={(event) => setSpecification(event.target.value)}
                  maxLength={50000}
                  rows={7}
                  className="w-full resize-y rounded-md border border-white/[0.09] bg-[#0b0d12] p-3 font-mono text-xs font-normal normal-case leading-relaxed tracking-normal text-slate-300 outline-none focus:border-[#7f5af0]/60"
                  placeholder="Paste the requirements to verify."
                />
              </label>
              <label className="space-y-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Implementation evidence
                <textarea
                  value={implementation}
                  onChange={(event) => setImplementation(event.target.value)}
                  maxLength={200000}
                  rows={7}
                  className="w-full resize-y rounded-md border border-white/[0.09] bg-[#0b0d12] p-3 font-mono text-xs font-normal normal-case leading-relaxed tracking-normal text-slate-300 outline-none focus:border-[#7f5af0]/60"
                  placeholder="Paste the code or evidence to inspect."
                />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-2">
                <div className="flex flex-wrap items-center gap-2">
                  {(specification || implementation || caseTitle) && (
                    <button
                      type="button"
                      onClick={clearInputs}
                      className="rounded-md border border-transparent px-2 py-1.5 text-[11px] text-slate-500 transition hover:text-slate-300"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  Live audit scrubs common secrets before calling the configured API.
                </p>
              </div>
              <label className="space-y-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 md:col-span-2">
                Case title
                <input
                  type="text"
                  value={caseTitle}
                  onChange={(event) => setCaseTitle(event.target.value)}
                  maxLength={160}
                  className="w-full rounded-md border border-white/[0.09] bg-[#0b0d12] px-3 py-2 font-mono text-xs font-normal normal-case tracking-normal text-slate-300 outline-none focus:border-[#7f5af0]/60"
                  placeholder="e.g. Auth v3 — login & reset audit"
                />
              </label>
            </div>
          </details>

          {noticeTone !== "info" && notice && (
            <div
              role={noticeTone === "error" ? "alert" : "status"}
              className={`mb-3 rounded-md border px-3.5 py-2.5 text-xs ${
                noticeTone === "error"
                  ? "border-rose-400/20 bg-rose-400/[0.06] text-rose-200"
                  : "border-amber-300/20 bg-amber-300/[0.05] text-amber-100"
              }`}
            >
              {notice}
            </div>
          )}

          <div className="grid min-h-[620px] overflow-hidden rounded-lg border border-white/[0.08] bg-[#0e1117] lg:grid-cols-[280px_minmax(0,1fr)_270px]">
            <aside className="border-b border-white/[0.08] bg-[#10131a]/90 lg:border-b-0 lg:border-r">
              <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
                <div className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-300">
                  Claims <span className="ml-1 font-mono text-slate-500">{report?.claims.length ?? "—"}</span>
                </div>
                <GitCompareArrows size={15} className="text-slate-500" />
              </div>
              <div className="space-y-2 p-3">
                {report?.claims.map((claim, index) => {
                  const { icon: Icon, color } = verdictStyles[claim.verdict];
                  const active = selectedClaim?.claim_id === claim.claim_id;
                  return (
                    <button
                      key={claim.claim_id}
                      onClick={() => {
                        setSelectedId(claim.claim_id);
                        setCopied(false);
                      }}
                      aria-pressed={active}
                      className={`w-full rounded-md border border-l-2 p-3.5 text-left transition ${
                        active
                          ? "border-y-[#7f5af0]/25 border-r-[#7f5af0]/25 border-l-[#7f5af0] bg-[#7f5af0]/[0.08]"
                          : "border-y-transparent border-r-transparent border-l-transparent hover:border-l-white/30 hover:bg-white/[0.035]"
                      }`}
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-slate-500">
                          {String(index + 1).padStart(2, "0")} / {claim.claim_id}
                        </span>
                        <Icon size={14} className={`shrink-0 ${color}`} />
                      </div>
                      <div className="mb-3 text-[13px] leading-[1.55] text-slate-200">{claim.statement}</div>
                      <span className={`inline-flex rounded border px-2 py-1 text-[10px] font-semibold tracking-wide ${color} border-current/25 bg-white/[0.025]`}>
                        {claim.verdict}
                      </span>
                    </button>
                  );
                })}
                {!report?.claims.length && (
                  <div className="px-3 py-6 text-xs leading-relaxed text-slate-500">
                    {loading
                      ? "Loading claims…"
                      : "Paste a specification and implementation above, then click Run Audit — or load the sample with Instant Replay."}
                  </div>
                )}
              </div>
              <div className="mx-3 mt-1 rounded-md border border-white/[0.07] bg-white/[0.02] p-3.5">
                <div className="mb-1.5 flex items-center gap-2 text-xs font-medium text-slate-300">
                  <Check size={13} className="text-emerald-400" /> Evidence trace
                </div>
                <p className="text-xs leading-relaxed text-slate-500">Select a claim to inspect its evidence and patch.</p>
              </div>
            </aside>

            <section className="min-w-0 border-b border-white/[0.08] lg:border-b-0 lg:border-r">
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.11em] text-slate-300">
                  <GitCompareArrows size={14} className="text-[#a88cff]" /> Spec vs. implementation
                </div>
                <span className="shrink-0 rounded border border-white/[0.1] px-2 py-1 font-mono text-[11px] text-slate-400">
                  {selectedClaim?.claim_id ?? "—"}
                </span>
              </div>
              {selectedClaim ? (
                <div className="space-y-5 p-5">
                  <div>
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Specification</div>
                    <div className="rounded-md border border-white/[0.08] bg-[#12161e] p-4 text-[13px] leading-relaxed text-slate-200">
                      {selectedClaim.statement}
                    </div>
                  </div>

                  <DiffPreview patch={selectedClaim.patch_diff} />

                  <div className="rounded-md border border-[#7f5af0]/20 bg-[#7f5af0]/[0.055] p-4">
                    <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-200">
                      <Sparkles size={14} className="text-[#b6a1ff]" />
                      Evidence &amp; Abstention Reason
                    </div>
                    <p className="text-[13px] leading-relaxed text-slate-300">
                      {selectedClaim.evidence_quote.trim() || "No evidence quote returned by verifier."}
                    </p>
                    <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/[0.07] pt-3 text-xs text-slate-500">
                      <span>
                        {selectedClaim.verdict === "ABSTAINED" ? "Reason for abstention" : "Evidence quote"}
                      </span>
                      <span className="tabular-nums text-slate-300">{Math.round(selectedClaim.confidence * 100)}% confidence</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid min-h-[440px] place-items-center px-6 text-center text-xs leading-relaxed text-slate-500">
                  {loading ? (
                    "Loading evidence…"
                  ) : (
                    <div className="max-w-sm space-y-2">
                      <p className="text-sm font-medium text-slate-300">No audit loaded yet</p>
                      <p>
                        Paste a specification and implementation evidence above and click{" "}
                        <span className="text-slate-200">Run Audit</span>, or click{" "}
                        <span className="text-slate-200">Instant Replay</span> to inspect the sample case.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </section>

            <aside className="p-5">
              <div className="mb-4 text-xs font-semibold uppercase tracking-[0.12em] text-slate-300">Audit telemetry</div>
              <div className="rounded-md border border-white/[0.08] bg-[#12161e] p-4">
                <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
                  Drift score <Activity size={14} className="text-[#a88cff]" />
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="font-sans text-[48px] font-semibold leading-tight tracking-tight tabular-nums text-white">{driftScore}</span>
                  <span className="font-mono text-xs text-slate-500">/ 100</span>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#7f5af0] to-[#f276a8] transition-all"
                    style={{ width: `${driftScore}%` }}
                  />
                </div>
                <div className="mt-2 flex justify-between text-[11px] text-slate-500">
                  <span>Aligned</span><span>High drift</span>
                </div>
                <div className="mt-4 flex items-center gap-2 rounded border border-white/[0.07] bg-white/[0.025] px-2.5 py-2 text-xs text-slate-300">
                  <span
                    className={`size-1.5 rounded-full ${
                      !report ? "bg-slate-500" : source === "live" ? "bg-emerald-400" : "bg-[#a88cff]"
                    }`}
                  />
                  {!report ? "Awaiting audit" : source === "live" ? "Live response" : "Fixture response"}
                  <span className="ml-auto font-mono text-[10px] text-slate-500">
                    {!report ? "IDLE" : source === "live" ? "LIVE" : "FIXTURE"}
                  </span>
                </div>
              </div>

              <div className="mt-5">
                <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">Verdict counts</div>
                {(["VERIFIED", "DRIFTED", "UNSUPPORTED", "ABSTAINED"] as const).map((verdict) => {
                  const count = report?.claims.filter((claim) => claim.verdict === verdict).length ?? 0;
                  return (
                    <div key={verdict} className="mb-1.5 flex items-center justify-between border-b border-white/[0.06] px-1 py-2">
                      <span className={`text-xs ${verdictStyles[verdict].color}`}>{verdict}</span>
                      <span className="font-mono text-xs tabular-nums text-slate-300">{count}</span>
                    </div>
                  );
                })}
              </div>

              <div className="mt-5 border-t border-white/[0.08] pt-4">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">Selected patch</div>
                <button
                  onClick={() => void copyPatch()}
                  disabled={!selectedClaim}
                  className="flex w-full items-center justify-center gap-2 rounded-md border border-white/[0.1] px-3 py-2.5 text-xs font-medium text-slate-300 transition hover:border-[#7f5af0]/50 hover:text-white disabled:opacity-40"
                >
                  {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  {copied ? "Copied" : "Copy Patch"}
                </button>
                <div className="mt-3 space-y-2 text-xs text-slate-500">
                  <div className="flex items-center gap-2"><Check size={13} className="text-emerald-400" /> Evidence linked per claim</div>
                  <div className="flex items-center gap-2"><Check size={13} className="text-emerald-400" /> Deterministic replay available</div>
                </div>
              </div>
            </aside>
          </div>

          <section aria-labelledby="integrations-heading" className="mt-5 rounded-lg border border-white/[0.08] bg-[#10131a]/70 p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 id="integrations-heading" className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-300">
                  Integrations
                </h2>
                <span className="rounded border border-[#7f5af0]/30 bg-[#7f5af0]/[0.12] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-[#c5b3ff]">
                  Coming soon
                </span>
              </div>
              <span className="text-xs text-slate-500">Automated spec-drift checks where your team already works.</span>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              {PLANNED_INTEGRATIONS.map((integration) => (
                <div
                  key={integration.name}
                  className="rounded-md border border-white/[0.07] bg-[#0b0d12]/80 p-3"
                >
                  <div className="text-xs font-medium text-slate-200">{integration.name}</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{integration.detail}</p>
                </div>
              ))}
            </div>
          </section>

          <footer className="mt-3 flex min-h-7 items-center justify-between gap-4 text-xs text-slate-500">
            <span className="flex items-center gap-2" role="status" aria-live="polite">
              <span className={`size-1.5 rounded-full ${loading ? "animate-pulse bg-amber-400" : "bg-emerald-500"}`} />
              {notice || (loading ? "Working…" : "Ready for review")}
            </span>
            <span className="hidden sm:inline">Built for evidence, not guesses.</span>
          </footer>
        </section>
      </div>
    </main>
  );
}
