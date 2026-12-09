"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useState } from "react";
import { useT } from "@/frontend/components/i18n-provider";
import { Button } from "@/frontend/components/ui/button";
import { api, ApiError, type RatingsReply } from "@/frontend/lib/client/api";
import { COMMENT_LIMIT, reasonsFor, type Rating } from "@/backend/feedback";
import type { MessageKey } from "@/backend/i18n/translate";
import { cn } from "@/frontend/lib/utils";

/**
 * "Was this helpful?" with thumbs, under an Ask answer or a saved report. A thumbs down
 * asks what could be better (reasons and a comment). Clicking the chosen thumb again takes
 * the rating back.
 */
export function RatingControl({
  runId,
  target,
  initial,
  onSaved,
  question,
}: {
  runId: string;
  target: string;
  initial: Rating | undefined;
  onSaved: (reply: RatingsReply) => void;
  question: MessageKey;
}) {
  const t = useT();
  const [rating, setRating] = useState<"up" | "down" | null>(initial?.rating ?? null);
  const [reasons, setReasons] = useState<string[]>(initial?.reasons ?? []);
  const [comment, setComment] = useState(initial?.comment ?? "");
  const [asking, setAsking] = useState(false);
  const [thanks, setThanks] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(next: "up" | "down" | null, extra: { reasons?: string[]; comment?: string | null } = {}) {
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.rate(runId, { target, rating: next, ...extra }));
      setRating(next);
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function thumb(next: "up" | "down") {
    const value = rating === next ? null : next; // the same thumb again takes the rating back
    if (!(await save(value))) return;
    setThanks(value === "up");
    setAsking(value === "down");
    if (value !== "down") {
      setReasons([]);
      setComment("");
    }
  }

  async function send() {
    if (await save("down", { reasons, comment: comment.trim() || null })) {
      setAsking(false);
      setThanks(true);
    }
  }

  const thumbClass = (on: boolean) =>
    cn("rounded-md border p-1.5 transition-colors disabled:opacity-50", on ? "border-primary/60 bg-muted text-foreground" : "text-muted-foreground hover:text-foreground");

  return (
    <div className="mt-2 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <span>{t(question)}</span>
        <button type="button" aria-label={t("rating.up")} aria-pressed={rating === "up"} disabled={busy} onClick={() => thumb("up")} className={thumbClass(rating === "up")}>
          <ThumbsUp className="size-3.5" aria-hidden="true" />
        </button>
        <button type="button" aria-label={t("rating.down")} aria-pressed={rating === "down"} disabled={busy} onClick={() => thumb("down")} className={thumbClass(rating === "down")}>
          <ThumbsDown className="size-3.5" aria-hidden="true" />
        </button>
        {thanks && (
          <span role="status" className="text-emerald-700 dark:text-emerald-400">
            {t("rating.thanks")}
          </span>
        )}
      </div>
      {asking && (
        <div className="mt-2 rounded-lg border bg-background p-3">
          <p className="text-sm font-medium text-foreground">
            {t("rating.why")} <span className="font-normal text-muted-foreground">{t("rating.pickAny")}</span>
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {reasonsFor(target).map((r) => {
              const on = reasons.includes(r);
              return (
                <button
                  key={r}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setReasons((list) => (on ? list.filter((x) => x !== r) : [...list, r]))}
                  className={cn("rounded-md border px-2.5 py-1 text-xs", on ? "border-primary/60 bg-muted font-medium text-foreground" : "hover:text-foreground")}
                >
                  {t(`rating.reason.${r}` as MessageKey)}
                </button>
              );
            })}
          </div>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={COMMENT_LIMIT}
            rows={2}
            placeholder={t("rating.commentPlaceholder")}
            aria-label={t("rating.comment")}
            className="mt-2 w-full rounded-md border bg-transparent px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted-foreground"
          />
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={send} disabled={busy}>
              {t("rating.send")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)} disabled={busy}>
              {t("rating.skip")}
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1 text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
