// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from "vitest";
import { previewHtml } from "../../scripts/preview.ts";
import type { Digest, InlineImage, Package } from "../../src/parsers/types.ts";
import { DASHBOARD_URL, renderDigest, renderSubject } from "../../src/render/digest.ts";

const scan = (id: string, mimeType = "image/jpeg"): InlineImage => ({
  contentId: id,
  mimeType,
  filename: `original-${id}.jpg`,
  bytes: new TextEncoder().encode(`bytes of ${id}`),
});
const pkg = (n: number, extra: Partial<Package> = {}): Package => ({
  tracking: `TEST-${String(n)}`,
  status: "Expected today",
  trackingUrl: `https://example.com/track?n=${String(n)}`,
  ...extra,
});
const day = (parts: Partial<Digest> = {}): Digest => ({
  date: "2026-12-11",
  mailpieces: [],
  packages: [],
  ...parts,
});

const ORDINARY = day({
  mailpieces: [
    { image: scan("a") },
    { noImage: true, senderText: "FROM: Example Bank" },
    { image: scan("c", "image/png"), senderText: "FROM: Example Catalog" },
  ],
  packages: [pkg(1), pkg(2, { status: "Expected in 1-2 days", expected: "Sat, Dec 12" })],
});

describe("renderSubject", () => {
  const letters = (n: number) => Array.from({ length: n }, (_, i) => ({ image: scan(String(i)) }));

  it.each([
    [letters(3), [pkg(1)], "Mail for Dec 11: 3 letters, 1 package"],
    [letters(1), [pkg(1), pkg(2)], "Mail for Dec 11: 1 letter, 2 packages"],
    [letters(2), [], "Mail for Dec 11: 2 letters"],
    [[], [pkg(1)], "Mail for Dec 11: 1 package"],
    [[], [], "No mail today, Dec 11"],
  ])("states the date and what there is", (mailpieces, packages, subject) => {
    expect(renderSubject(day({ mailpieces, packages }))).toBe(subject);
  });

  it("does not shift the date with the machine's time zone", () => {
    expect(renderSubject(day({ date: "2027-01-01" }))).toBe("No mail today, Jan 1");
  });
});

describe("renderDigest", () => {
  it.each([
    ["ordinary day", ORDINARY],
    ["packages only", day({ packages: [pkg(1)] })],
    ["no mail", day()],
  ])("%s", (_, digest) => {
    const { subject, html, text } = renderDigest(digest);
    expect(subject).toMatchSnapshot("subject");
    expect(html).toMatchSnapshot("html");
    expect(text).toMatchSnapshot("text");
  });

  it("attaches each scan once, with its original bytes, under a name of its own", () => {
    const { html, images } = renderDigest(ORDINARY);
    expect(
      images.map(({ contentId, filename, mimeType }) => [contentId, filename, mimeType]),
    ).toEqual([
      ["scan-1@reinformed", "scan-1.jpg", "image/jpeg"],
      ["scan-3@reinformed", "scan-3.png", "image/png"],
    ]);
    expect(images[0]?.bytes).toBe(ORDINARY.mailpieces[0]?.image?.bytes);
    expect([...html.matchAll(/src="cid:([^"]+)"/g)].map((m) => m[1])).toEqual(
      images.map((i) => i.contentId),
    );
  });

  it("shows every piece, even when two share a Content-ID or one has nothing at all", () => {
    const digest = day({ mailpieces: [{ image: scan("x") }, { image: scan("x") }, {}] });
    const { html, text, images } = renderDigest(digest);
    expect(new Set(images.map((i) => i.contentId)).size).toBe(2);
    expect(html).toContain("No image available");
    expect(text).toContain("3. No image available");
  });

  it("escapes every field it takes from the digest", () => {
    const evil = `"><script>alert(1)</script>&`;
    const { html } = renderDigest(
      day({
        mailpieces: [{ image: scan(evil), senderText: evil }],
        packages: [{ tracking: evil, status: evil, expected: evil, trackingUrl: evil }],
      }),
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain('"">');
    expect(html).toContain("&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;&amp;");
  });

  it("loads nothing remote and links only to tracking pages and the dashboard", () => {
    const { html } = renderDigest(ORDINARY);
    expect(html).not.toMatch(/(?:src|background)\s*=\s*"(?!cid:)|url\(|@import|<link/i);
    expect([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "https://example.com/track?n=1",
      "https://example.com/track?n=2",
      DASHBOARD_URL,
    ]);
  });

  it("stays under 2 KB of markup on an ordinary day", () => {
    expect(Buffer.byteLength(renderDigest(ORDINARY).html)).toBeLessThan(2048);
  });
});

describe("previewHtml", () => {
  it("embeds the scans and forces one color scheme", () => {
    const html = previewHtml(renderDigest(ORDINARY), "dark");
    expect(html).not.toContain("cid:");
    expect(html).not.toContain("light");
    expect(html).toContain("color-scheme:dark");
  });
});
