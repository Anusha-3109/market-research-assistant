import type { Client } from "@libsql/client";
import { checkReport, formatIssues, type Issue } from "@/backend/report/check";
import { sameResearch } from "@/backend/report/changes";
import { SCHEMA_VERSION, sourceSchema, type Report, type ReportMode } from "@/backend/report/schema";
import { generationOf, TESTED_GENERATION, type Generation } from "@/backend/agent/generation";
import { disabledToolsOf, type ToolName } from "@/backend/sources/switches";
import { asLanguage, type Language } from "@/backend/i18n/languages";

export type RunStatus = "running" | "waiting_review" | "stopped" | "done" | "failed";

export interface Run {
  id: string;
  mode: ReportMode;
  input: Record<string, string>;
  status: RunStatus;
  createdAt: string;
  updatedAt: string;
  /** The model chosen for the run; null for runs made before the choice existed. */
  model: string | null;
  /** Temperature and token limit the run uses (the tested values for older runs). */
  generation: Generation;
  /** Tools turned off when the run started (none for older runs). */
  disabledTools: ToolName[];
  /** The language the report is written in, from the account when the run started (English for older runs). */
  language: Language;
}

/** Thrown when a report breaks a rule; nothing is saved. */
export class ReportCheckError extends Error {
  constructor(public readonly issues: Issue[]) {
    super(`The report was not saved because it has ${issues.length} problem(s):\n${formatIssues(issues)}`);
    this.name = "ReportCheckError";
  }
}

/**
 * Upgrades a stored report to the current shape. Version 1 is the first, so
 * there is nothing to upgrade yet; a later version adds a step here, which
 * keeps older reports readable.
 */
function upgrade(stored: Record<string, unknown>): Record<string, unknown> {
  const version = stored.schemaVersion;
  if (version === SCHEMA_VERSION) return stored;
  throw new Error(`Report schema version ${String(version)} cannot be read by this version of the app.`);
}

export class ReportStore {
  constructor(
    private readonly db: Client,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * userId: the account the run belongs to (none for runs made by scripts and tests).
   * model: the language model chosen for the run (none means the default).
   * generation: temperature and token limit (the tested values unless the owner changed them).
   * disabledTools: tools the owner turned off for new runs.
   */
  async createRun(
    id: string,
    mode: ReportMode,
    input: Record<string, string>,
    userId: string | null = null,
    model: string | null = null,
    generation: Generation = TESTED_GENERATION,
    disabledTools: readonly ToolName[] = [],
    language: Language = "en",
  ): Promise<Run> {
    const off = disabledToolsOf([...disabledTools]);
    const at = this.now().toISOString();
    await this.db.execute({
      sql: `INSERT INTO runs (id, mode, input_json, status, created_at, updated_at, user_id, model, temperature, max_tokens, disabled_tools, language) VALUES (?, ?, ?, 'running', ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [id, mode, JSON.stringify(input), at, at, userId, model, generation.temperature, generation.maxTokens, off.length ? JSON.stringify(off) : null, language],
    });
    return { id, mode, input, status: "running", createdAt: at, updatedAt: at, model, generation, disabledTools: off, language };
  }

  async setRunStatus(id: string, status: RunStatus): Promise<void> {
    const result = await this.db.execute({
      sql: `UPDATE runs SET status = ?, updated_at = ? WHERE id = ?`,
      args: [status, this.now().toISOString(), id],
    });
    if (result.rowsAffected === 0) throw new Error(`Run ${id} does not exist.`);
  }

  async getRun(id: string): Promise<Run | null> {
    const { rows } = await this.db.execute({ sql: `SELECT * FROM runs WHERE id = ?`, args: [id] });
    const row = rows[0];
    if (!row) return null;
    return {
      id: String(row.id),
      mode: row.mode as ReportMode,
      input: JSON.parse(String(row.input_json)),
      status: row.status as RunStatus,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      model: row.model == null ? null : String(row.model),
      generation: generationOf({ temperature: row.temperature, maxTokens: row.max_tokens }),
      disabledTools: row.disabled_tools == null ? [] : disabledToolsOf(String(row.disabled_tools)),
      language: asLanguage(row.language),
    };
  }

  /**
   * Checks the report and saves it with its sources in one transaction.
   * A report with any problem is not saved; the error lists every problem.
   * Saving again replaces the run's earlier report and sources.
   */
  async saveReport(report: unknown): Promise<Report> {
    const result = checkReport(report);
    if (!result.ok) throw new ReportCheckError(result.issues);
    const checked = result.report;

    const run = await this.getRun(checked.runId);
    if (!run) throw new Error(`Run ${checked.runId} does not exist. Create the run before saving its report.`);
    if (run.mode !== checked.mode) {
      throw new Error(`Run ${checked.runId} is a ${run.mode} run, but the report is a ${checked.mode} report.`);
    }

    const { sources, ...withoutSources } = checked;
    const at = this.now().toISOString();
    await this.db.batch(
      [
        { sql: `DELETE FROM sources WHERE run_id = ?`, args: [checked.runId] },
        ...sources.map((source) => ({
          sql: `INSERT INTO sources (run_id, id, url, type, official, source_json) VALUES (?, ?, ?, ?, ?, ?)`,
          args: [checked.runId, source.id, source.url, source.type, source.official ? 1 : 0, JSON.stringify(source)],
        })),
        {
          sql: `INSERT INTO reports (run_id, schema_version, report_json, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT (run_id) DO UPDATE SET schema_version = excluded.schema_version,
                  report_json = excluded.report_json, updated_at = excluded.updated_at`,
          args: [checked.runId, checked.schemaVersion, JSON.stringify(withoutSources), at, at],
        },
      ],
      "write",
    );
    return checked;
  }

  /**
   * The newest saved report of the same account on the same research (mode and
   * inputs, case and spacing ignored), made before this run; null when none.
   */
  async earlierSavedRun(runId: string, userId: string): Promise<{ runId: string; createdAt: string } | null> {
    const run = await this.getRun(runId);
    if (!run) return null;
    const { rows } = await this.db.execute({
      sql: `SELECT r.id, r.mode, r.input_json, r.created_at FROM runs r JOIN reports p ON p.run_id = r.id
            WHERE r.user_id = ? AND r.mode = ? AND r.id <> ? AND r.created_at < ? ORDER BY r.created_at DESC LIMIT 200`,
      args: [userId, run.mode, runId, run.createdAt],
    });
    const match = rows.find((row) => sameResearch(run, { mode: String(row.mode), input: JSON.parse(String(row.input_json)) }));
    return match ? { runId: String(match.id), createdAt: String(match.created_at) } : null;
  }

  /** Loads a report and its sources, upgraded to the current shape and checked again. */
  async loadReport(runId: string): Promise<Report | null> {
    const reportRows = await this.db.execute({
      sql: `SELECT report_json FROM reports WHERE run_id = ?`,
      args: [runId],
    });
    const row = reportRows.rows[0];
    if (!row) return null;

    const sourceRows = await this.db.execute({
      sql: `SELECT source_json FROM sources WHERE run_id = ? ORDER BY CAST(SUBSTR(id, 2) AS INTEGER)`,
      args: [runId],
    });
    const sources = sourceRows.rows.map((r) => sourceSchema.parse(JSON.parse(String(r.source_json))));
    const stored = upgrade(JSON.parse(String(row.report_json)));

    const result = checkReport({ ...stored, sources });
    if (!result.ok) throw new ReportCheckError(result.issues);
    return result.report;
  }
}
