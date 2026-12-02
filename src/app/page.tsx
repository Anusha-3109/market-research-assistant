import { AppShell } from "@/components/markavi/app-shell";
import { StartForm } from "@/components/markavi/start-form";
import { loadEvaluationPage, modelStats } from "@/lib/eval/results-page";

export default function Home() {
  return (
    <AppShell>
      <div className="flex flex-col items-center pt-8 text-center md:pt-16">
        <h1 className="text-4xl tracking-tight md:text-5xl">
          Research <span className="font-semibold">any market.</span>
        </h1>
        <p className="mt-3 max-w-lg text-sm text-muted-foreground">
          Verified competitors, first-hand prices and the leaders&apos; own filings. Every fact linked to its source.
        </p>
        <div className="mt-8 w-full text-left">
          <div className="flex justify-center">
            {/* Each model's results from the saved evaluation rounds, shown in the model choice. */}
            <StartForm modelStats={modelStats(loadEvaluationPage())} />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
