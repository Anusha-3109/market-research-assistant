import type { Client } from "@libsql/client";
import { factsOf } from "@/backend/report/age";
import { ReportStore } from "@/backend/report/store";

/**
 * Your own notes on the facts of a saved report: one note per fact, seen only
 * by you, on your own report page. A note is never part of the report: Ask,
 * the checks, downloads, share links and comparisons never read it, so the
 * rule "a source for every fact" stays untouched. Its text is never logged.
 */

export const MAX_NOTE_LENGTH = 1000;

export interface Note {
  factId: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

/** A request the owner can fix (empty or too long, a fact not in the report, an unsaved report). */
export class NoteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoteError";
  }
}

export class NoteStore {
  constructor(
    private readonly db: Client,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Your notes on a report, in the order the facts were noted. */
  async list(runId: string, userId: string): Promise<Note[]> {
    const { rows } = await this.db.execute({
      sql: `SELECT fact_id, text, created_at, updated_at FROM notes WHERE run_id = ? AND user_id = ? ORDER BY created_at`,
      args: [runId, userId],
    });
    return rows.map((r) => ({ factId: String(r.fact_id), text: String(r.text), createdAt: String(r.created_at), updatedAt: String(r.updated_at) }));
  }

  /** Writes or replaces your note on one fact of a saved report you own (ownership is checked by the route). */
  async save(runId: string, userId: string, factId: string, rawText: string): Promise<Note> {
    const text = rawText.trim();
    if (!text) throw new NoteError("A note cannot be empty. Delete it instead.");
    if (text.length > MAX_NOTE_LENGTH) throw new NoteError(`A note can be at most ${MAX_NOTE_LENGTH} characters.`);
    const report = await new ReportStore(this.db).loadReport(runId);
    if (!report) throw new NoteError("Only a saved report can have notes.");
    if (!factsOf(report).some((f) => f.id === factId)) throw new NoteError("This fact is not in the report.");
    const at = this.now().toISOString();
    await this.db.execute({
      sql: `INSERT INTO notes (run_id, user_id, fact_id, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT (run_id, user_id, fact_id) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at`,
      args: [runId, userId, factId, text, at, at],
    });
    const saved = (await this.list(runId, userId)).find((n) => n.factId === factId);
    if (!saved) throw new Error("The note was not saved.");
    return saved;
  }

  /** Deletes your note on one fact; false when there was none. */
  async remove(runId: string, userId: string, factId: string): Promise<boolean> {
    const result = await this.db.execute({
      sql: `DELETE FROM notes WHERE run_id = ? AND user_id = ? AND fact_id = ?`,
      args: [runId, userId, factId],
    });
    return result.rowsAffected > 0;
  }
}
