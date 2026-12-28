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
import { factsFor, parseMime, splitMessage, type Part } from "../../scripts/survey-samples.ts";

const NAMES = [
  "ordinary-day",
  "no-mail",
  "packages-only",
  "ride-along",
  "ten-or-more-pieces",
  "no-image-piece",
  "template-drift",
] as const;

const TRACKING = /\b(?:9[2-5](?:[ ]?\d){18,24}|1Z[0-9A-Z]{16}|[A-Z]{2}\d{9}US)\b/g;
const texts = (p: Part): string[] => [p.text ?? "", ...p.children.flatMap(texts)];

/** Decoded bytes of every image part. */
function images(_root: Part, raw: string): Buffer[] {
  return [
    ...raw.matchAll(
      /^Content-Type: image\/[a-z]+[^\r\n]*\r\n(?:[A-Za-z-]+: [^\r\n]*\r\n)*\r\n([A-Za-z0-9+/=\r\n]+)/gm,
    ),
  ].map((m) => Buffer.from((m[1] ?? "").replace(/\s/g, ""), "base64"));
}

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
      expect(raw.startsWith("From: Daily Digest <digest@example.com>"), name).toBe(true);
      expect(raw, name).toContain("\r\n"); // CRLF endings are kept (.gitattributes)
    }
  });

  it("holds only fake data once every part is decoded", () => {
    for (const name of NAMES) {
      const raw = load(name);
      const decoded = `${splitMessage(raw).head}\n${texts(parseMime(raw).part).join("\n")}`;
      // scanText skips tracking numbers under test/fixtures/, so check them here: only the
      // redactor's fakes (94 and zeros ending in a counter, 1Z, or EZ) are allowed.
      for (const m of decoded.matchAll(TRACKING)) {
        expect(m[0].replace(/\s/g, ""), name).toMatch(/^(?:940*\d\d|1Z0{14}\d\d|EZ0{7}\d\dUS)$/);
      }
      // Addresses in the decoded text and headers (quoted-printable and base64 included).
      for (const m of decoded.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) {
        expect(m[1], name).toBe("example.com");
      }
      // Images are the redactor's tiny placeholders, never scans.
      const found = images(parseMime(raw).part, raw);
      expect(found.length, name).toBe(factsFor(raw).cidImages);
      for (const image of found) {
        expect(image.length, name).toBeLessThan(200);
      }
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
