// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

// ADR 0004: the parser and renderer stay portable. ESLint enforces this too (eslint.config.mjs,
// PURE_MODULES); keep the two lists in step.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PURE = ["src/parsers", "src/render", "src/recipients.ts", "src/diagnostics.ts"];

// Static (`from "x"`), side-effect (`import "x"`), dynamic (`import("x")`) and re-export forms.
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;
const CLOUDFLARE_FACING = /(^|\/)(worker|send|relay|verify)(\.[cm]?[jt]s)?$/;

export function forbiddenImports(source: string): string[] {
  return [...source.matchAll(SPECIFIER)]
    .map((match) => match[1] ?? "")
    .filter((spec) => spec.startsWith("cloudflare:") || CLOUDFLARE_FACING.test(spec));
}

function files(path: string): string[] {
  if (!existsSync(path)) return [];
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => files(join(path, name)));
}

describe("pure modules", () => {
  it("recognize every import form, with or without an extension", () => {
    const source = [
      'import { x } from "cloudflare:workers";',
      'import "cloudflare:email";',
      'const w = await import("../worker");',
      'import { send } from "../send.js";',
      'export { verify } from "./verify.ts";',
      'import type { Digest } from "./types";',
      'import { senderText } from "./sender";',
    ].join("\n");
    expect(forbiddenImports(source)).toEqual([
      "cloudflare:workers",
      "cloudflare:email",
      "../worker",
      "../send.js",
      "./verify.ts",
    ]);
  });

  it("don't import Cloudflare APIs or the Cloudflare-facing modules", () => {
    const sources = PURE.flatMap(files);
    expect(sources.length).toBeGreaterThan(0);
    const offenders = sources.filter((file) => forbiddenImports(readFileSync(file, "utf8")).length);
    expect(offenders).toEqual([]);
  });
});
