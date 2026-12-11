// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

/**
 * CI check for pull requests. When a PR changes what ships (anything in src/, wrangler.jsonc,
 * or the runtime `dependencies` in package.json), its version must be higher than the base
 * branch's, and CHANGELOG.md must have an entry for it. The two "version" lines at the top of
 * package-lock.json must always match package.json.
 *
 * Usage: tsx scripts/check-version.ts <base-ref>   (for example origin/main)
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

interface PackageJson {
  version: string;
  dependencies?: Record<string, string>;
}

interface PackageLock {
  version: string;
  packages: Record<string, { version?: string }>;
}

const SHIPPED = [/^src\//, /^wrangler\.jsonc$/];

export function compareSemver(a: string, b: string): number {
  const parse = (v: string) => {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
    if (!m) throw new Error(`Not a plain MAJOR.MINOR.PATCH version: ${v}`);
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  };
  const [pa, pb] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}

export function needsBump(changedFiles: string[], base: PackageJson, head: PackageJson): boolean {
  const depsChanged =
    JSON.stringify(base.dependencies ?? {}) !== JSON.stringify(head.dependencies ?? {});
  return depsChanged || changedFiles.some((f) => SHIPPED.some((pattern) => pattern.test(f)));
}

export function changelogHas(changelog: string, version: string): boolean {
  return changelog.split("\n").some((line) => line.startsWith(`## [${version}]`));
}

export function lockMatches(pkg: PackageJson, lock: PackageLock): boolean {
  return lock.version === pkg.version && lock.packages[""]?.version === pkg.version;
}

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8" });
}

/** The base branch's package.json; a base without one (the first PR) counts as 0.0.0. */
function readBasePackage(baseRef: string): PackageJson {
  const listed = git("ls-tree", "--name-only", baseRef, "--", "package.json").trim();
  if (listed === "") return { version: "0.0.0" };
  return JSON.parse(git("show", `${baseRef}:package.json`)) as PackageJson;
}

function main(baseRef: string | undefined): number {
  if (!baseRef) {
    console.error("Usage: tsx scripts/check-version.ts <base-ref>");
    return 2;
  }
  const head = JSON.parse(readFileSync("package.json", "utf8")) as PackageJson;
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8")) as PackageLock;
  const base = readBasePackage(baseRef);
  const changed = git("diff", "--name-only", `${baseRef}...HEAD`).split("\n").filter(Boolean);
  const errors: string[] = [];

  if (!lockMatches(head, lock)) {
    errors.push("package-lock.json's top-level version lines don't match package.json.");
  }
  if (needsBump(changed, base, head)) {
    if (compareSemver(head.version, base.version) <= 0) {
      errors.push(
        `This PR changes what ships, so raise the version above ${base.version} ` +
          "(minor for features or behavior changes, patch for fixes).",
      );
    }
    if (!changelogHas(readFileSync("CHANGELOG.md", "utf8"), head.version)) {
      errors.push(`CHANGELOG.md has no "## [${head.version}]" entry.`);
    }
  }
  for (const e of errors) console.error(e);
  if (errors.length === 0) console.log(`Version ${head.version}: ok.`);
  return errors.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv[2]);
}
