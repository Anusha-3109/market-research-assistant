"use client";

import { useT } from "@/frontend/components/i18n-provider";
import { Badge } from "@/frontend/components/ui/badge";
import type { MessageKey } from "@/backend/i18n/translate";

const LABEL: Record<string, MessageKey> = {
  running: "status.running",
  waiting_review: "status.waiting_review",
  done: "status.done",
  stopped: "status.stopped",
  failed: "status.failed",
};

export function StatusBadge({ status, saved }: { status: string; saved?: boolean }) {
  const t = useT();
  const key = status === "stopped" && saved ? "status.done" : LABEL[status];
  const variant = status === "failed" ? "destructive" : status === "waiting_review" ? "default" : "secondary";
  return (
    <Badge variant={variant} className="text-[11px]">
      {key ? t(key) : status}
    </Badge>
  );
}
