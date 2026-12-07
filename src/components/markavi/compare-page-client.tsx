"use client";

import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/markavi/app-shell";
import { CompareView } from "@/components/markavi/compare-view";

export function ComparePageClient() {
  const params = useSearchParams();
  const a = params.get("a") ?? "";
  const b = params.get("b") ?? "";
  return (
    <AppShell currentId={a}>
      <CompareView key={`${a}|${b}`} a={a} b={b} />
    </AppShell>
  );
}
