"use client";

import { useParams } from "next/navigation";
import { AppShell } from "@/frontend/components/markavi/app-shell";
import { RunView } from "@/frontend/components/markavi/run-view";

export function RunPageClient() {
  const { id } = useParams<{ id: string }>();
  return (
    <AppShell currentId={id}>
      <RunView runId={id} />
    </AppShell>
  );
}
