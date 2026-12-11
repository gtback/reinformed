// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from "vitest";
import {
  changelogHas,
  compareSemver,
  lockMatches,
  needsBump,
} from "../../scripts/check-version.ts";

describe("check-version", () => {
  it("compares versions numerically", () => {
    expect(compareSemver("0.10.0", "0.9.9")).toBe(1);
    expect(compareSemver("1.0.0", "1.0.0")).toBe(0);
    expect(compareSemver("0.1.0", "0.1.1")).toBe(-1);
  });

  it("requires a bump for shipped code and runtime dependencies only", () => {
    const pkg = { version: "0.1.0", dependencies: { a: "^1" } };
    expect(needsBump(["src/worker.ts"], pkg, pkg)).toBe(true);
    expect(needsBump(["wrangler.jsonc"], pkg, pkg)).toBe(true);
    expect(needsBump(["docs/spec.md", "test/x.test.ts", ".github/ci.yml"], pkg, pkg)).toBe(false);
    expect(needsBump(["package.json"], pkg, { ...pkg, dependencies: { a: "^2" } })).toBe(true);
  });

  it("finds the changelog entry", () => {
    expect(changelogHas("# Changelog\n\n## [0.2.0] - 2026-12-11\n", "0.2.0")).toBe(true);
    expect(changelogHas("## [0.2.0] - 2026-12-11\n", "0.2.1")).toBe(false);
  });

  it("checks the lockfile's version lines", () => {
    const pkg = { version: "0.2.0" };
    expect(lockMatches(pkg, { version: "0.2.0", packages: { "": { version: "0.2.0" } } })).toBe(
      true,
    );
    expect(lockMatches(pkg, { version: "0.2.0", packages: { "": { version: "0.1.0" } } })).toBe(
      false,
    );
  });
});
