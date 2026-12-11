// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

// ADR 0004: the parser and renderer stay portable. ESLint enforces this too (eslint.config.mjs,
// PURE_MODULES); keep the two lists in step.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PURE = ["src/parsers", "src/render", "src/recipients.ts", "src/diagnostics.ts"];
const FORBIDDEN = [
  /from\s+["']cloudflare:/,
  /import\(\s*["']cloudflare:/,
  /from\s+["'][./]*(worker|send|relay|verify)["']/,
];

function files(path: string): string[] {
  if (!existsSync(path)) return [];
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => files(join(path, name)));
}

describe("pure modules", () => {
  it("don't import Cloudflare APIs or the Cloudflare-facing modules", () => {
    const offenders = PURE.flatMap(files).filter((file) => {
      const text = readFileSync(file, "utf8");
      return FORBIDDEN.some((pattern) => pattern.test(text));
    });
    expect(PURE.flatMap(files).length).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });
});
