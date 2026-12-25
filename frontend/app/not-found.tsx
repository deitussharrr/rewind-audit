import Link from "next/link";

export default function NotFoundPage() {
  return (
    <main className="grid min-h-screen place-items-center bg-[#0b0d12] px-6 text-slate-200">
      <div className="w-full max-w-md rounded-lg border border-white/[0.08] bg-[#10131a] p-6 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#a88cff]">404</p>
        <h1 className="mt-2 text-lg font-semibold text-white">Page not found</h1>
        <p className="mt-2 text-xs leading-relaxed text-slate-400">
          That route does not exist in RewindAudit.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex items-center justify-center rounded-md bg-[#7f5af0] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#906fff]"
        >
          Back to Evidence Room
        </Link>
      </div>
    </main>
  );
}
