// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from "vitest";
import { formatLogEvent, log, type LogEvent } from "../../src/log";

describe("log", () => {
  it("writes outcome and counts as one JSON line", () => {
    const lines: string[] = [];
    log({ outcome: "not_configured", counts: { mailpieces: 4, packages: 1 } }, (l) =>
      lines.push(l),
    );
    expect(lines).toEqual([
      '{"app":"reinformed","outcome":"not_configured","counts":{"mailpieces":4,"packages":1}}',
    ]);
  });

  it("drops anything that isn't a finite number, even if the type system is bypassed", () => {
    const smuggled = {
      outcome: "not_configured",
      counts: { mailpieces: "someone@example.com", packages: Number.NaN, "Jane Doe": 1 },
      subject: "Your mail for today",
    } as unknown as LogEvent;
    expect(formatLogEvent(smuggled)).toBe('{"app":"reinformed","outcome":"not_configured"}');
  });

  it("replaces an unknown outcome rather than logging it", () => {
    const smuggled = { outcome: "mail from Jane Doe" } as unknown as LogEvent;
    expect(formatLogEvent(smuggled)).toBe('{"app":"reinformed","outcome":"invalid_outcome"}');
  });
});
