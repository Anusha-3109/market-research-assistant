"use client";

import { Loader2, MessageSquarePlus, MessageSquareText, NotebookPen } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/frontend/components/i18n-provider";
import { Button } from "@/frontend/components/ui/button";
import { api } from "@/frontend/lib/client/api";
import { localeOf } from "@/backend/i18n/languages";
import type { Note } from "@/backend/notes/notes";
import type { Fact } from "@/backend/report/schema";

/**
 * Your own notes on a saved report's facts. Only the owner's report page
 * gives the context; everywhere else a report is shown (a share link, Compare,
 * What changed) there is none, so no note and no note button appears.
 */

const MAX = 1000;
/** "Only facts with notes": hides every section, item, paragraph or row of the report without one of your notes. */
const ONLY_NOTED = "[&_:is(section,li,p,tr,figure):not(:has([data-fact-note]))]:hidden";

interface NotesState {
  notes: Map<string, Note>;
  editing: string | null;
  setEditing: (factId: string | null) => void;
  save: (factId: string, text: string) => Promise<void>;
  remove: (factId: string) => Promise<void>;
}

const NotesContext = createContext<NotesState | null>(null);

/** Gives the report under it your notes, with the "only facts with notes" filter above it. */
export function NotesProvider({ runId, children }: { runId: string; children: React.ReactNode }) {
  const { t } = useI18n();
  const [notes, setNotes] = useState<Map<string, Note>>(new Map());
  const [editing, setEditing] = useState<string | null>(null);
  const [onlyNoted, setOnlyNoted] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .notes(runId)
      .then((list) => alive && setNotes(new Map(list.map((n) => [n.factId, n]))))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [runId]);

  const save = useCallback(
    async (factId: string, text: string) => {
      const note = await api.saveNote(runId, factId, text);
      setNotes((m) => new Map(m).set(factId, note));
    },
    [runId],
  );
  const remove = useCallback(
    async (factId: string) => {
      await api.deleteNote(runId, factId);
      setNotes((m) => {
        const next = new Map(m);
        next.delete(factId);
        return next;
      });
    },
    [runId],
  );
  const value = useMemo(() => ({ notes, editing, setEditing, save, remove }), [notes, editing, save, remove]);
  const showFilter = notes.size > 0;

  return (
    <NotesContext.Provider value={value}>
      {showFilter && (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            aria-pressed={onlyNoted}
            onClick={() => setOnlyNoted((v) => !v)}
            className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${onlyNoted ? "border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" : "text-muted-foreground hover:bg-muted"}`}
          >
            <NotebookPen className="size-3.5" aria-hidden="true" /> {t("note.onlyNoted", { n: notes.size })}
          </button>
        </div>
      )}
      <div className={showFilter && onlyNoted ? ONLY_NOTED : undefined}>{children}</div>
    </NotesContext.Provider>
  );
}

/** The note button after a fact's citation, and your note (or the box to write it) under the fact. */
export function FactNote({ fact }: { fact: Fact }) {
  const ctx = useContext(NotesContext);
  if (!ctx) return null;
  return <FactNoteInner fact={fact} ctx={ctx} />;
}

function FactNoteInner({ fact, ctx }: { fact: Fact; ctx: NotesState }) {
  const { t, language } = useI18n();
  const note = ctx.notes.get(fact.id);
  const open = ctx.editing === fact.id;
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const start = () => {
    setDraft(note?.text ?? "");
    setError(false);
    ctx.setEditing(fact.id);
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(false);
    try {
      await action();
      ctx.setEditing(null);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  const text = draft.trim();
  const date = note ? new Date(note.updatedAt).toLocaleDateString(localeOf(language), { day: "numeric", month: "short" }) : "";
  const Icon = note ? MessageSquareText : MessageSquarePlus;
  const label = note ? t("note.edit") : t("note.add");

  return (
    <>
      <button
        type="button"
        onClick={open ? () => ctx.setEditing(null) : start}
        aria-label={label}
        aria-expanded={open}
        title={label}
        className={`ml-1 inline-flex rounded p-0.5 align-middle hover:bg-muted ${note ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground/60 hover:text-muted-foreground"}`}
      >
        <Icon className="size-3.5" aria-hidden="true" />
      </button>
      {open ? (
        <span className="my-1.5 block rounded-md border bg-background p-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value.slice(0, MAX))}
            rows={2}
            autoFocus
            aria-label={t("note.boxLabel")}
            placeholder={t("note.placeholder")}
            className="block w-full resize-y rounded border bg-background px-2 py-1 text-sm"
          />
          <span className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{t("note.count", { n: draft.length, max: MAX })}</span>
            <span className="flex gap-1.5">
              {note && (
                <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => run(() => ctx.remove(fact.id))}>
                  {t("note.delete")}
                </Button>
              )}
              <Button size="sm" variant="outline" disabled={busy} onClick={() => ctx.setEditing(null)}>
                {t("note.cancel")}
              </Button>
              <Button size="sm" disabled={busy || !text} onClick={() => run(() => ctx.save(fact.id, text))}>
                {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                {t("note.save")}
              </Button>
            </span>
          </span>
          {error && (
            <span role="alert" className="mt-1 block text-xs text-destructive">
              {t("note.failed")}
            </span>
          )}
        </span>
      ) : (
        note && (
          <span data-fact-note="" className="my-1.5 block rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
            <span className="block text-[11px] text-amber-800 dark:text-amber-300">{t("note.label", { date })}</span>
            <span className="whitespace-pre-wrap">{note.text}</span>
          </span>
        )
      )}
    </>
  );
}
