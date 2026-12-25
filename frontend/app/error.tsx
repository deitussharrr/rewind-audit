"use client";

import { RotateCcw } from "lucide-react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="grid min-h-screen place-items-center bg-[#0b0d12] px-6 text-slate-200">
      <div className="w-full max-w-md rounded-lg border border-white/[0.08] bg-[#10131a] p-6 text-center">
        <div className="mx-auto mb-4 grid size-10 place-items-center rounded-lg border border-[#7f5af0]/30 bg-[#7f5af0]/[0.12] text-[#b6a1ff]">
          <RotateCcw size={18} />
        </div>
        <h1 className="text-lg font-semibold text-white">Something went wrong</h1>
        <p className="mt-2 text-xs leading-relaxed text-slate-400">
          The Evidence Room encountered an unexpected client error.
          {error.digest ? ` Reference: ${error.digest}` : ""}
        </p>
        <button
          onClick={reset}
          className="mt-5 inline-flex items-center justify-center rounded-md bg-[#7f5af0] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#906fff]"
        >
          Try again
        </button>
      </div>
    </main>
  );
}
