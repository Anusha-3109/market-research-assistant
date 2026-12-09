"use client";

import { ArrowUp, MessageCircleQuestion } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Conversation, ConversationContent, ConversationEmptyState, ConversationScrollButton } from "@/frontend/components/ai-elements/conversation";
import { Message, MessageContent } from "@/frontend/components/ai-elements/message";
import { useT } from "@/frontend/components/i18n-provider";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import type { AskAnswer } from "@/backend/agent/ask";
import { RatingControl } from "@/frontend/components/markavi/rating";
import { api, ApiError, type RatingsReply } from "@/frontend/lib/client/api";
import type { MessageKey } from "@/backend/i18n/translate";
import { cn } from "@/frontend/lib/utils";

/** Plain text with [n] citations turned into links to the cited source. */
function AnswerText({ answer }: { answer: AskAnswer }) {
  const t = useT();
  const parts = answer.answer.split(/(\[\d+\])/g);
  return (
    <p className="leading-relaxed">
      {parts.map((part, i) => {
        const n = part.match(/^\[(\d+)\]$/)?.[1];
        const c = n ? answer.citations.find((x) => x.n === Number(n)) : undefined;
        return c ? (
          <a key={i} href={c.url} target="_blank" rel="noopener noreferrer" title={`“${c.quote}” — ${c.title}`} aria-label={t("report.citeLabel", { n: c.n, quote: c.quote, title: c.title })} className="align-super text-[11px] text-blue-700 hover:underline dark:text-blue-400">
            {part}
          </a>
        ) : (
          <span key={i}>{part}</span>
        );
      })}
    </p>
  );
}

/** "Ask about this report": answered only from the report's facts, with numbered sources. */
export function AskPanel({ runId, className }: { runId: string; className?: string }) {
  const t = useT();
  const [answers, setAnswers] = useState<AskAnswer[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ratings, setRatings] = useState<RatingsReply | null>(null);

  useEffect(() => {
    api.answers(runId).then(setAnswers).catch(() => setAnswers([]));
    api.ratings(runId).then(setRatings).catch(() => setRatings(null));
  }, [runId]);

  async function forget() {
    try {
      await api.forgetLessons();
      setRatings(await api.ratings(runId));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    }
  }

  async function send(event: React.FormEvent) {
    event.preventDefault();
    const q = question.trim();
    if (!q || pending) return;
    setPending(q);
    setQuestion("");
    setError(null);
    try {
      const answer = await api.ask(runId, q);
      setAnswers((a) => [...a, answer]);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("ask.notSent"));
      setQuestion(q);
    } finally {
      setPending(null);
    }
  }

  return (
    <div className={cn("flex h-[32rem] flex-col surface-card", className)}>
      <Conversation>
        <ConversationContent className="gap-5">
          {answers.length === 0 && !pending ? (
            <ConversationEmptyState
              icon={<MessageCircleQuestion className="size-6" />}
              title={t("ask.title")}
              description={t("ask.intro")}
            />
          ) : (
            answers.map((a) => (
              <div key={a.id} className="space-y-3">
                <Message from="user">
                  <MessageContent>{a.question}</MessageContent>
                </Message>
                <Message from="assistant">
                  <MessageContent>
                    <AnswerText answer={a} />
                    {a.notInReport && <p className="text-xs text-muted-foreground">{t("ask.notCovered")}</p>}
                  </MessageContent>
                </Message>
                {ratings && (
                  <RatingControl runId={runId} target={a.id} initial={ratings.ratings.find((r) => r.target === a.id)} onSaved={setRatings} question="rating.helpful" />
                )}
              </div>
            ))
          )}
          {pending && (
            <div className="space-y-3">
              <Message from="user">
                <MessageContent>{pending}</MessageContent>
              </Message>
              <Message from="assistant">
                <MessageContent>
                  <p className="text-muted-foreground">{t("ask.reading")}</p>
                </MessageContent>
              </Message>
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
      {ratings?.hint && (
        <p role="status" className="border-t bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          {t(ratings.hint === "short" ? "rating.hintShort" : "rating.hintDetailed")}{" "}
          <Link href="/settings" className="text-foreground underline underline-offset-4">
            {t("rating.hintLink")}
          </Link>
        </p>
      )}
      {ratings && ratings.lessons.length > 0 && (
        <p role="status" className="border-t bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          {t("learn.applied", { lessons: ratings.lessons.map((l) => t(`learn.lesson.${l}` as MessageKey)).join(" · ") })}{" "}
          <button type="button" onClick={forget} className="text-foreground underline underline-offset-4">
            {t("learn.forget")}
          </button>
        </p>
      )}
      <form onSubmit={send} className="flex gap-2 border-t p-3">
        <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t("ask.placeholder")} maxLength={500} aria-label={t("ask.yourQuestion")} />
        <Button type="submit" size="icon" disabled={!question.trim() || Boolean(pending)} aria-label={t("ask.send")}>
          <ArrowUp className="size-4" />
        </Button>
      </form>
      {error && (
        <p role="alert" className="px-3 pb-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
