import { createHash } from "node:crypto";

/**
 * Structured server logs: one JSON line per event on stdout (errors on
 * stderr). Cloud Run hands these lines to Cloud Logging, which reads
 * `severity` and `message` and keeps the other fields for search and alerts.
 *
 * A log line never holds page text, what someone typed, a key or an email:
 * fields with such names are dropped, and every text value is scrubbed.
 */

export type LogLevel = "info" | "warn" | "error";
export type LogValue = string | number | boolean | null | undefined;
export type LogFields = Record<string, LogValue | LogValue[]>;

const SEVERITY: Record<LogLevel, string> = { info: "INFO", warn: "WARNING", error: "ERROR" };

/** Field names that could carry private text; such fields are left out of every line. */
const DROPPED = /^(email|password|token|key|api_?key|secret|cookie|authorization|text|content|question|prompt|input|answer|body)$/i;

/** Text as it may be logged or stored: no keys, tokens or emails, one line, at most `max` characters. */
export function scrubText(value: string, max = 300): string {
  const text = value
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[redacted key]")
    .replace(/(fc|tvly|mkv)[-_][A-Za-z0-9_-]{8,}/g, "[redacted key]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[redacted]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** A short, stable stand-in for an account ID, so logs can group by account without naming it. */
export function accountTag(userId: string | null | undefined): string | null {
  if (!userId) return null;
  return `a_${createHash("sha256").update(userId).digest("hex").slice(0, 6)}`;
}

function cleanValue(value: LogValue): LogValue {
  return typeof value === "string" ? scrubText(value) : value;
}

/** The fields that may be logged: private names dropped, text scrubbed, empty values left out. */
export function cleanFields(fields: LogFields = {}): Record<string, LogValue | LogValue[]> {
  const out: Record<string, LogValue | LogValue[]> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (DROPPED.test(name) || value === undefined) continue;
    out[name] = Array.isArray(value) ? value.slice(0, 20).map(cleanValue) : cleanValue(value);
  }
  return out;
}

export interface LogWriter {
  out(line: string): void;
  err(line: string): void;
}

const CONSOLE: LogWriter = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
};

let writer: LogWriter = CONSOLE;

/** Tests capture the lines instead of printing them. */
export function setLogWriterForTests(next: LogWriter | undefined): void {
  writer = next ?? CONSOLE;
}

/** Writes one log line and returns what was written. */
export function log(level: LogLevel, event: string, message: string, fields: LogFields = {}, now: Date = new Date()): Record<string, unknown> {
  const entry = {
    severity: SEVERITY[level],
    message: scrubText(message),
    event,
    time: now.toISOString(),
    ...cleanFields(fields),
  };
  const line = JSON.stringify(entry);
  if (level === "error") writer.err(line);
  else writer.out(line);
  return entry;
}
