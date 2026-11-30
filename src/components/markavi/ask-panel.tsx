"use client";

import { ArrowUp, MessageCircleQuestion } from "lucide-react";
import { useEffect, useState } from "react";
import { Conversation, ConversationContent, ConversationEmptyState, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Message, MessageContent } from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AskAnswer } from "@/lib/agent/ask";
import { api, ApiError } from "@/lib/client/api";

/** Plain text with [n] citations turned into links to the cited source. */
function AnswerText({ answer }: { answer: AskAnswer }) {
  const parts = answer.answer.split(/(\[\d+\])/g);
  return (
    <p className="leading-relaxed">
      {parts.map((part, i) => {
        const n = part.match(/^\[(\d+)\]$/)?.[1];
        const c = n ? answer.citations.find((x) => x.n === Number(n)) : undefined;
        return c ? (
          <a key={i} href={c.url} target="_blank" rel="noopener noreferrer" title={`“${c.quote}” — ${c.title}`} className="align-super text-[11px] text-blue-700 hover:underline dark:text-blue-400">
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
export function AskPanel({ runId }: { runId: string }) {
  const [answers, setAnswers] = useState<AskAnswer[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.answers(runId).then(setAnswers).catch(() => setAnswers([]));
  }, [runId]);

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
      setError(e instanceof ApiError ? e.message : "The question could not be sent. Please try again.");
      setQuestion(q);
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex h-[32rem] flex-col rounded-xl border bg-card">
      <Conversation>
        <ConversationContent className="gap-5">
          {answers.length === 0 && !pending ? (
            <ConversationEmptyState
              icon={<MessageCircleQuestion className="size-6" />}
              title="Ask about this report"
              description="Answers come only from this report's facts, each with its source. Nothing new is searched."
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
                    {a.notInReport && <p className="text-xs text-muted-foreground">Not covered by this report. You can start a new research run for it.</p>}
                  </MessageContent>
                </Message>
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
                  <p className="text-muted-foreground">Reading the report…</p>
                </MessageContent>
              </Message>
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
      <form onSubmit={send} className="flex gap-2 border-t p-3">
        <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Which competitor is cheapest for a 5-person team?" maxLength={500} aria-label="Your question" />
        <Button type="submit" size="icon" disabled={!question.trim() || Boolean(pending)} aria-label="Send question">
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
