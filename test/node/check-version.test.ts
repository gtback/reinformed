// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from "vitest";
import {
  changelogHas,
  compareSemver,
  lockMatches,
  needsBump,
  unreleasedGrew,
  unreleasedSection,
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

  it("reads the Unreleased section", () => {
    const changelog =
      "# Changelog\n\n## [Unreleased]\n\n- Parse digests\n\n## [0.1.0] - 2026-12-11\n";
    expect(unreleasedSection(changelog)).toBe("- Parse digests");
    expect(unreleasedSection("## [Unreleased]\n\n## [0.1.0]\n")).toBe("");
    expect(unreleasedSection("## [0.1.0]\n")).toBe("");
  });

  it("accepts an Unreleased addition instead of a bump", () => {
    const before = "## [Unreleased]\n\n## [0.1.0]\n";
    const after = "## [Unreleased]\n\n- Parse digests\n\n## [0.1.0]\n";
    expect(unreleasedGrew(before, after)).toBe(true);
    expect(unreleasedGrew(after, after)).toBe(false);
    expect(unreleasedGrew(after, before)).toBe(false);
  });

  it("doesn't count deleting or reordering existing Unreleased entries", () => {
    const two = "## [Unreleased]\n\n- Parse digests\n- Render digests\n\n## [0.1.0]\n";
    const oneDeleted = "## [Unreleased]\n\n- Parse digests\n\n## [0.1.0]\n";
    const reordered = "## [Unreleased]\n\n- Render digests\n- Parse digests\n\n## [0.1.0]\n";
    const duplicated = "## [Unreleased]\n\n- Parse digests\n- Parse digests\n\n## [0.1.0]\n";
    expect(unreleasedGrew(two, oneDeleted)).toBe(false);
    expect(unreleasedGrew(two, reordered)).toBe(false);
    expect(unreleasedGrew(oneDeleted, duplicated)).toBe(true);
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
