import Link from "next/link";
import { loadEvaluationPage } from "@/lib/eval/results-page";
import { PreviewFrame } from "../preview-frame";

/** A share from 0 to 1, shown as a whole percentage; "–" when the round has no such figure. */
function pctOf(share: number | null): string {
  return share === null ? "–" : `${Math.round(share * 100)}%`;
}

/** "final-2026-12-04" → "4 Dec 2026"; any other name is shown as it is. */
function roundDate(name: string): string {
  const m = name.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return name;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** Local preview only: the Benchmarks page, opened from the top bar of the start page. */
export default function BenchmarksPage() {
  const final = loadEvaluationPage()?.final ?? null;

  return (
    <PreviewFrame>
      <section className="pb-12 pt-4">
        <div className="surface-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="text-xl font-medium">Benchmarks</h1>
            <Link href="/evaluation" className="shrink-0 rounded-lg border bg-card px-4 py-2 text-sm font-medium hover:bg-muted">
              Open the evaluation page
            </Link>
          </div>
          {final ? (
            <>
              <h2 className="mt-4 text-lg font-medium">Measured, not promised</h2>
              <p className="text-sm text-muted-foreground">Final round, {roundDate(final.name)}.</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {[
                  { value: final.totals.ask, label: "Ask answers right" },
                  { value: pctOf(final.totals.recall), label: "Companies found: the weak spot" },
                  { value: final.totals.quotes, label: "Quotes found again" },
                  { value: String(final.totals.wrongCompanies), label: "Wrong companies included" },
                ].map((c) => (
                  <div key={c.label} className="rounded-xl bg-muted/50 p-4">
                    <div className="text-3xl font-semibold tabular-nums">{c.value}</div>
                    <div className="mt-1 text-sm text-muted-foreground">{c.label}</div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">No evaluation round is saved yet.</p>
          )}
        </div>
      </section>
    </PreviewFrame>
  );
}
