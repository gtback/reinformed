// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

/**
 * The only logger in the Worker. It accepts outcome codes and counts, nothing else, so no
 * message content (bodies, headers, subjects, addresses, sender text, tracking numbers, URLs)
 * can reach the logs. See docs/spec.md, "Privacy".
 */

/** Every way handling an inbound email can end. Add codes here; never log free text. */
export const OUTCOMES = ["not_configured"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const COUNT_KEYS = ["mailpieces", "packages", "images_embedded", "images_failed"] as const;
export type CountKey = (typeof COUNT_KEYS)[number];

export interface LogEvent {
  outcome: Outcome;
  counts?: Partial<Record<CountKey, number>>;
}

export type LogSink = (line: string) => void;

const defaultSink: LogSink = (line) => {
  // eslint-disable-next-line no-console -- this module is the one sanctioned console user
  console.log(line);
};

/**
 * Builds the log line. Types already restrict what callers pass; this also checks at runtime,
 * so a cast can't smuggle text through: unknown outcomes become "invalid_outcome", and only
 * known count keys with finite numbers are copied.
 */
export function formatLogEvent(event: LogEvent): string {
  const outcome = (OUTCOMES as readonly string[]).includes(event.outcome)
    ? event.outcome
    : "invalid_outcome";
  const counts: Partial<Record<CountKey, number>> = {};
  for (const key of COUNT_KEYS) {
    const value = event.counts?.[key];
    if (typeof value === "number" && Number.isFinite(value)) counts[key] = value;
  }
  const record: Record<string, unknown> = { app: "reinformed", outcome };
  if (Object.keys(counts).length > 0) record["counts"] = counts;
  return JSON.stringify(record);
}

export function log(event: LogEvent, sink: LogSink = defaultSink): void {
  sink(formatLogEvent(event));
}
