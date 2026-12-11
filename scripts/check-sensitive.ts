// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

/**
 * Fails when a file looks like it carries personal data: an email address outside the
 * reserved example domains, a tracking-number shape outside test/fixtures/, or a Cloudflare
 * account ID. Runs as a pre-commit hook (on staged files) and in CI (on every tracked file).
 *
 * Findings are printed masked, so the log doesn't repeat what it caught.
 * A line containing "check-sensitive: allow" is skipped; use that sparingly and say why.
 *
 * Usage: tsx scripts/check-sensitive.ts [file ...]   (no files: every tracked file)
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export interface Finding {
  file: string;
  line: number;
  rule: "email" | "tracking-number" | "account-id";
  masked: string;
}

/** Addresses allowed outside the reserved domains: the copyright holder and commit trailers. */
const ALLOWED_ADDRESSES = new Set(["git@gregback.net", "noreply@anthropic.com"]);
const ALLOWED_DOMAIN =
  /(^|\.)(example\.(com|org|net)|users\.noreply\.github\.com)$|\.(example|test|invalid|localhost)$/i;

const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g;
const TRACKING = [
  /\b9[2-5]\d{18,24}\b/g, // USPS domestic (IMpb)
  /\b1Z[0-9A-Z]{16}\b/g, // UPS
  /\b[A-Z]{2}\d{9}US\b/g, // USPS international (S10)
];
const ACCOUNT_ID = /["']?account_id["']?\s*[:=]/g;

/** Paths never scanned: generated or vendored text full of digits and hashes. */
const SKIP = [/^package-lock\.json$/, /^LICENSES\//, /^LICENSE$/];
const FIXTURES = /^test\/fixtures\//;

function mask(value: string): string {
  return value.length <= 4 ? "****" : `${value.slice(0, 2)}${"*".repeat(value.length - 2)}`;
}

export function scanText(file: string, text: string): Finding[] {
  const findings: Finding[] = [];
  text.split(/\r?\n/).forEach((content, index) => {
    if (content.includes("check-sensitive: allow")) return;
    const line = index + 1;
    for (const match of content.matchAll(EMAIL)) {
      const address = match[0].toLowerCase();
      const domain = match[1] ?? "";
      if (ALLOWED_ADDRESSES.has(address) || ALLOWED_DOMAIN.test(domain)) continue;
      findings.push({ file, line, rule: "email", masked: mask(match[0]) });
    }
    if (!FIXTURES.test(file)) {
      for (const pattern of TRACKING) {
        for (const match of content.matchAll(pattern)) {
          findings.push({ file, line, rule: "tracking-number", masked: mask(match[0]) });
        }
      }
    }
    for (const match of content.matchAll(ACCOUNT_ID)) {
      findings.push({ file, line, rule: "account-id", masked: mask(match[0]) });
    }
  });
  return findings;
}

function trackedFiles(): string[] {
  return execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
}

function main(argv: string[]): number {
  const files = argv.length > 0 ? argv : trackedFiles();
  const findings: Finding[] = [];
  for (const file of files) {
    if (SKIP.some((pattern) => pattern.test(file))) continue;
    const bytes = readFileSync(file);
    if (bytes.includes(0)) continue; // binary
    findings.push(...scanText(file, bytes.toString("utf8")));
  }
  for (const f of findings) console.error(`${f.file}:${String(f.line)}: ${f.rule} (${f.masked})`);
  if (findings.length > 0) {
    console.error(
      `\n${String(findings.length)} possible personal-data finding(s). Use example.com addresses ` +
        "and fake tracking numbers in fixtures only; see CONTRIBUTING.md.",
    );
    return 1;
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
