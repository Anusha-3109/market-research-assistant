import { Badge } from "@/components/ui/badge";

const LABEL: Record<string, string> = {
  running: "Working",
  waiting_review: "Waiting for you",
  done: "Saved",
  stopped: "Stopped",
  failed: "Failed",
};

export function StatusBadge({ status, saved }: { status: string; saved?: boolean }) {
  const label = status === "stopped" && saved ? "Saved" : (LABEL[status] ?? status);
  const variant = status === "failed" ? "destructive" : status === "waiting_review" ? "default" : "secondary";
  return (
    <Badge variant={variant} className="text-[11px]">
      {label}
    </Badge>
  );
}
