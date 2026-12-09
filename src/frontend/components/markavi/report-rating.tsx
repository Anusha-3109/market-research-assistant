"use client";

import { useEffect, useState } from "react";
import { RatingControl } from "@/frontend/components/markavi/rating";
import { api, type RatingsReply } from "@/frontend/lib/client/api";

/** "Was this report useful?" at the end of a saved report. */
export function ReportRating({ runId }: { runId: string }) {
  const [reply, setReply] = useState<RatingsReply | null>(null);
  useEffect(() => {
    api.ratings(runId).then(setReply).catch(() => setReply(null));
  }, [runId]);
  if (!reply) return null;
  return (
    <div className="border-t py-3">
      <RatingControl runId={runId} target="report" initial={reply.ratings.find((r) => r.target === "report")} onSaved={setReply} question="rating.useful" />
    </div>
  );
}
