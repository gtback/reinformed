// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

/**
 * CI check for pull requests. When a PR changes what ships (anything in src/, wrangler.jsonc,
 * or the runtime `dependencies` in package.json), it must either
 *   - raise the version above the base branch's and add a CHANGELOG.md entry for it, or
 *   - keep the version and add to CHANGELOG.md's "## [Unreleased]" section.
 * Which one to use is policy (ADR 0008), not checked here. The two "version" lines at the top
 * of package-lock.json must always match package.json.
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

/** The body of the "## [Unreleased]" section, trimmed; empty when there is none. */
export function unreleasedSection(changelog: string): string {
  const lines = changelog.split("\n");
  const start = lines.findIndex((line) => line.startsWith("## [Unreleased]"));
  if (start === -1) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## ["));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
}

/**
 * True when the head's Unreleased section has a non-blank line the base's doesn't. Lines are
 * compared as a multiset, so deleting or reordering existing entries doesn't count.
 */
export function unreleasedGrew(baseChangelog: string, headChangelog: string): boolean {
  const remaining = new Map<string, number>();
  for (const line of unreleasedSection(baseChangelog).split("\n")) {
    const key = line.trim();
    if (key) remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  for (const line of unreleasedSection(headChangelog).split("\n")) {
    const key = line.trim();
    if (!key) continue;
    const left = remaining.get(key) ?? 0;
    if (left === 0) return true;
    remaining.set(key, left - 1);
  }
  return false;
}

export function lockMatches(pkg: PackageJson, lock: PackageLock): boolean {
  return lock.version === pkg.version && lock.packages[""]?.version === pkg.version;
}

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8" });
}

/** A file's text on the base branch, or undefined when the base doesn't have it. */
function readBaseFile(baseRef: string, path: string): string | undefined {
  const listed = git("ls-tree", "--name-only", baseRef, "--", path).trim();
  return listed === "" ? undefined : git("show", `${baseRef}:${path}`);
}

function main(baseRef: string | undefined): number {
  if (!baseRef) {
    console.error("Usage: tsx scripts/check-version.ts <base-ref>");
    return 2;
  }
  const head = JSON.parse(readFileSync("package.json", "utf8")) as PackageJson;
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8")) as PackageLock;
  const baseText = readBaseFile(baseRef, "package.json");
  // A base without package.json (the first PR) counts as 0.0.0.
  const base = baseText ? (JSON.parse(baseText) as PackageJson) : { version: "0.0.0" };
  const changelog = readFileSync("CHANGELOG.md", "utf8");
  const baseChangelog = readBaseFile(baseRef, "CHANGELOG.md") ?? "";
  const changed = git("diff", "--name-only", `${baseRef}...HEAD`).split("\n").filter(Boolean);
  const errors: string[] = [];

  if (!lockMatches(head, lock)) {
    errors.push("package-lock.json's top-level version lines don't match package.json.");
  }
  const order = compareSemver(head.version, base.version);
  const raised = order > 0;
  if (order < 0) {
    errors.push(`The version went down, from ${base.version} to ${head.version}.`);
  }
  if (raised && !changelogHas(changelog, head.version)) {
    errors.push(`CHANGELOG.md has no "## [${head.version}]" entry.`);
  }
  if (needsBump(changed, base, head) && order === 0 && !unreleasedGrew(baseChangelog, changelog)) {
    errors.push(
      "This PR changes what ships. Either add a line under CHANGELOG.md's " +
        `"## [Unreleased]" section, or raise the version above ${base.version} and add its ` +
        "entry. ADR 0008 says which.",
    );
  }
  for (const e of errors) console.error(e);
  if (errors.length === 0) console.log(`Version ${head.version}: ok.`);
  return errors.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv[2]);
}
