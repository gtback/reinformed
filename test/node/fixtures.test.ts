// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  build,
  DRIFT_REMOVED,
  SYNTHETIC,
  type SyntheticName,
} from "../../scripts/make-synthetic-fixtures.ts";
import { scanText } from "../../scripts/check-sensitive.ts";
import { factsFor, parseMime, type Part } from "../../scripts/survey-samples.ts";

const NAMES = [
  "ordinary-day",
  "no-mail",
  "packages-only",
  "ride-along",
  "ten-or-more-pieces",
  "no-image-piece",
  "template-drift",
] as const;

const load = (name: string): string => readFileSync(`test/fixtures/${name}.eml`, "latin1");
const htmlOf = (raw: string): string => {
  const find = (p: Part): Part | undefined =>
    p.type === "text/html" ? p : p.children.map(find).find(Boolean);
  return find(parseMime(raw).part)?.text ?? "";
};
const count = (html: string, id: string): number | undefined => {
  const m = new RegExp(`id="${id}"[^>]*>\\s*(\\d{1,3})\\s*<`).exec(html);
  return m ? Number(m[1]) : undefined;
};

describe("fixtures", () => {
  it("has one fixture per required case, all clean", () => {
    for (const name of NAMES) {
      const raw = load(name);
      expect(scanText(`test/fixtures/${name}.eml`, raw), name).toEqual([]);
      expect(raw, name).not.toMatch(/[A-Za-z0-9._%+-]+@(?!example\.com)[A-Za-z0-9.-]+\.[a-z]{2,}/);
      expect(raw.startsWith("From: Daily Digest <digest@example.com>"), name).toBe(true);
    }
  });

  it("covers the real cases by their counts", () => {
    const shape = (name: string): [number | undefined, number | undefined, number] => {
      const raw = load(name);
      return [
        count(htmlOf(raw), "bg-total-mailpieces"),
        count(htmlOf(raw), "bg-total-packages"),
        factsFor(raw).cidImages,
      ];
    };
    expect(shape("no-mail")).toEqual([0, 0, 0]);
    expect(shape("packages-only")).toEqual([0, 1, 0]);
    expect(shape("ordinary-day")).toEqual([3, 0, 3]);
    expect(shape("ride-along")[0]).toBe(6);
    expect(shape("ride-along")[2]).toBeGreaterThan(6); // campaign images ride along
  });

  it("marks synthetic fixtures, and only those", () => {
    for (const name of NAMES) {
      const synthetic = name in SYNTHETIC;
      expect(/^X-Reinformed-Fixture: synthetic/m.test(load(name)), name).toBe(synthetic);
    }
  });

  it("matches what the generator produces", () => {
    for (const name of Object.keys(SYNTHETIC) as SyntheticName[]) {
      expect(load(name) === build(name), name).toBe(true);
    }
  });

  it("has 12 pieces in ten-or-more-pieces", () => {
    const raw = load("ten-or-more-pieces");
    expect(count(htmlOf(raw), "bg-total-mailpieces")).toBe(12);
    expect(factsFor(raw).cidImages).toBe(12);
    expect((htmlOf(raw).match(/id="sg-mailpiece"/g) ?? []).length).toBe(12);
  });

  it("has one piece without a scan in no-image-piece", () => {
    const html = htmlOf(load("no-image-piece"));
    expect((html.match(/id="sg-mailpiece"/g) ?? []).length).toBe(3);
    expect((html.match(/id="mailpiece-image-src-id"/g) ?? []).length).toBe(2);
    expect(html).toContain('id="mailpiece-no-image"');
    expect(factsFor(load("no-image-piece")).cidImages).toBe(2);
  });

  it("has none of the anchors in template-drift, and the same layout otherwise", () => {
    const html = htmlOf(load("template-drift"));
    for (const id of DRIFT_REMOVED) expect(html).not.toContain(`id="${id}"`);
    expect(html).toContain("mailpiece"); // class names and text remain
    expect(htmlOf(load("ordinary-day")).length - html.length).toBeGreaterThan(0);
  });
});
