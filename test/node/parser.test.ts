// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { elementById } from "../../src/parsers/html.ts";
import { parseMessage, parseRaw, readMessage } from "../../src/parsers/registry.ts";
import {
  digestDate,
  PACKAGE_SECTIONS,
  REQUIRED_ANCHORS,
  SIGNATURE,
  trackingUrl,
  uspsInformedDelivery,
} from "../../src/parsers/usps-informed-delivery.ts";
import type {
  Digest,
  InlineImage,
  MailPiece,
  ParsedMessage,
  ParseResult,
} from "../../src/parsers/types.ts";

// The redactor's fake tracking number, built at run time so no tracking-number-shaped literal
// sits in the source (scripts/check-sensitive.ts).
const FAKE_TRACKING = ["9400", "0000", "0000", "0000", "0000", "01"].join("");

const fixture = (name: string): Buffer => readFileSync(`test/fixtures/${name}.eml`);

/** The redactor's 8x8 placeholder scan: every fixture image has these bytes. */
const placeholder = (n: number): InlineImage => ({
  contentId: `image-${String(n)}@example.com`,
  mimeType: "image/jpeg",
  filename: `file-${String(n)}.jpg`,
  bytes: new Uint8Array(
    Buffer.from(
      fixture("ordinary-day")
        .toString("latin1")
        .match(/Content-ID: <image-1@example.com>[\s\S]*?\r\n\r\n([A-Za-z0-9+/=\r\n]+)/)?.[1]
        ?.replace(/\s/g, "") ?? "",
      "base64",
    ),
  ),
});
const piece = (n: number, senderText?: string): MailPiece =>
  senderText === undefined ? { image: placeholder(n) } : { image: placeholder(n), senderText };

async function parse(name: string): Promise<{ signature?: string; result: ParseResult }> {
  return parseRaw(fixture(name));
}

async function digestOf(name: string): Promise<Digest> {
  const { result } = await parse(name);
  if (result.kind !== "digest") throw new Error(`${name}: ${result.reason}`);
  return result.digest;
}

describe("usps-informed-delivery parser, one test per fixture", () => {
  it("ordinary-day: three pieces in order, with their scans", async () => {
    expect(await digestOf("ordinary-day")).toEqual({
      date: "2026-06-06",
      mailpieces: [piece(1), piece(2), piece(3)],
      packages: [],
    });
  });

  it("no-mail: an empty digest, not drift", async () => {
    expect(await digestOf("no-mail")).toEqual({ date: "2026-05-27", mailpieces: [], packages: [] });
  });

  it("packages-only: one package with a direct USPS tracking link", async () => {
    expect(await digestOf("packages-only")).toEqual({
      date: "2026-05-19",
      mailpieces: [],
      packages: [
        {
          tracking: FAKE_TRACKING,
          status: "Awaiting delivery",
          trackingUrl: `https://tools.usps.com/go/TrackConfirmAction?tLabels=${FAKE_TRACKING}`,
        },
      ],
    });
  });

  it("ride-along: scans shown in ride-along blocks are pieces, with the sender caption", async () => {
    // The advertisement images (the even ids up to 8) are not pieces.
    expect(await digestOf("ride-along")).toEqual({
      date: "2026-11-13",
      mailpieces: [
        piece(1, "Text 7"),
        piece(3, "Text 8"),
        piece(5, "Text 9"),
        piece(7, "Text 10"),
        piece(9),
        piece(10, "Text 12"),
      ],
      packages: [],
    });
  });

  it("ten-or-more-pieces: keeps all 12, in order", async () => {
    expect(await digestOf("ten-or-more-pieces")).toEqual({
      date: "2026-06-06",
      mailpieces: Array.from({ length: 12 }, (_, i) => piece(i + 1)),
      packages: [],
    });
  });

  it("no-image-piece: marks the piece, keeps the others", async () => {
    expect(await digestOf("no-image-piece")).toEqual({
      date: "2026-06-06",
      mailpieces: [piece(1), { noImage: true }, piece(2)],
      packages: [],
    });
  });

  it("template-drift: unrecognized with the missing anchor, never an empty digest", async () => {
    const { signature, result } = await parse("template-drift");
    expect(signature).toBe(SIGNATURE);
    expect(result).toEqual({ kind: "unrecognized", reason: "missing anchor: bg-total-mailpieces" });
  });
});

describe("drop counts", () => {
  it("records what was left out, by category, as counts only", async () => {
    const { result } = await parse("ride-along");
    if (result.kind !== "digest") throw new Error("expected a digest");
    expect(result.drops).toEqual({
      "ride-along": 5,
      "social-links": 12,
      "remote-images": 31,
      "unused-inline-images": 5,
      "legal-footer": 1,
    });
    expect(Object.values(result.drops).every((n) => Number.isInteger(n) && n > 0)).toBe(true);
  });

  it("omits categories with nothing dropped", async () => {
    const { result } = await parse("no-mail");
    if (result.kind !== "digest") throw new Error("expected a digest");
    expect(result.drops).toEqual({ "remote-images": 8, "legal-footer": 1 });
  });
});

describe("guards against drift and bad input", () => {
  async function message(name: string, edit: (html: string) => string): Promise<ParsedMessage> {
    const m = await readMessage(fixture(name));
    return { ...m, html: edit(m.html ?? "") };
  }

  it("requires every anchor", async () => {
    for (const anchor of REQUIRED_ANCHORS) {
      const m = await message("ordinary-day", (h) => h.replaceAll(` id="${anchor}"`, ""));
      expect(uspsInformedDelivery.parse(m)).toEqual({
        kind: "unrecognized",
        reason: `missing anchor: ${anchor}`,
      });
    }
  });

  it("requires every package section when there are packages, so no status is wrong", async () => {
    for (const { id } of PACKAGE_SECTIONS) {
      const rename = (h: string) => h.replaceAll(`id="${id}"`, 'id="renamed"');
      expect(uspsInformedDelivery.parse(await message("packages-only", rename))).toEqual({
        kind: "unrecognized",
        reason: `missing anchor: ${id}`,
      });
      expect(uspsInformedDelivery.parse(await message("ordinary-day", rename)).kind).toBe("digest");
    }
  });

  it("refuses a digest whose piece count disagrees with the one USPS states", async () => {
    const m = await message("ordinary-day", (h) =>
      h.replace(/(id="bg-total-mailpieces"[^>]*>\s*)3/, "$14"),
    );
    expect(uspsInformedDelivery.parse(m)).toEqual({
      kind: "unrecognized",
      reason: "mail piece count mismatch: found 3, stated 4",
    });
  });

  it("refuses a digest whose package count disagrees", async () => {
    const m = await message("packages-only", (h) =>
      h.replace(/(id="bg-total-packages"[^>]*>\s*)1/, "$12"),
    );
    expect(uspsInformedDelivery.parse(m)).toEqual({
      kind: "unrecognized",
      reason: "package count mismatch: found 1, stated 2",
    });
  });

  it("marks a piece whose scan is not attached as having no image", async () => {
    const m = await readMessage(fixture("ordinary-day"));
    const result = uspsInformedDelivery.parse({ ...m, attachments: m.attachments.slice(0, 2) });
    expect(result.kind === "digest" && result.digest.mailpieces.map((p) => p.noImage)).toEqual([
      undefined,
      undefined,
      true,
    ]);
  });

  it("reads an expected date and a section's status for a package", async () => {
    const m = await message("packages-only", (h) =>
      h
        // Swap the two sections, so the package sits in "soon" and all four are present.
        .replace('id="soon-package-div"', 'id="swap"')
        .replace('id="awaiting-sender-package-div"', 'id="soon-package-div"')
        .replace('id="swap"', 'id="awaiting-sender-package-div"')
        .replace(
          /(id="pra-tracking-number-id"[\s\S]*?<\/p>)/,
          '$1<p id="pra-expected-delivery-date">Monday, May 25</p>',
        ),
    );
    const result = uspsInformedDelivery.parse(m);
    expect(result.kind === "digest" && result.digest.packages).toEqual([
      {
        tracking: FAKE_TRACKING,
        status: "Expected in 1-2 days",
        expected: "Monday, May 25",
        trackingUrl: trackingUrl(FAKE_TRACKING),
      },
    ]);
  });

  it("is not fooled by a template other than the one it knows", () => {
    const other: ParsedMessage = {
      html: "<html><body><p>Hello</p></body></html>",
      attachments: [],
    };
    expect(parseMessage(other)).toEqual({
      result: { kind: "unrecognized", reason: "no parser matched" },
    });
    expect(parseMessage({ attachments: [] }).result.kind).toBe("unrecognized");
  });

  it("returns unrecognized, not an exception, for input that is not a message", async () => {
    for (const raw of ["", "not a message at all", new Uint8Array([0, 1, 2, 255])]) {
      const { result } = await parseRaw(raw);
      expect(result.kind).toBe("unrecognized");
    }
  });
});

describe("elementById", () => {
  it("ends a void element at its own tag", () => {
    const html = '<p><img id="a" src="x"><img id="b"></p><img>';
    const found = elementById(html, "a");
    expect(found?.inner).toBe("");
    expect(html.slice(found?.end)).toBe('<img id="b"></p><img>');
  });
});

describe("digestDate", () => {
  it("takes day and month from the subject and the year from the header", () => {
    expect(digestDate("Daily Digest for Wed, 5/27", "2026-05-27T11:00:00.000Z")).toBe("2026-05-27");
    expect(digestDate("Daily Digest for Wed, 5/27", "2026-05-28T02:00:00.000Z")).toBe("2026-05-27");
  });

  it("puts a December digest that arrives in January in the year before", () => {
    expect(digestDate("Daily Digest for Thu, 12/31", "2027-01-01T03:00:00.000Z")).toBe(
      "2026-12-31",
    );
  });

  it("falls back to the header date, and to nothing without a usable one", () => {
    expect(digestDate("Hello", "2026-05-27T11:00:00.000Z")).toBe("2026-05-27");
    expect(digestDate("Daily Digest for Wed, 2/31", "2026-05-27T11:00:00.000Z")).toBe("2026-05-27");
    expect(digestDate("Daily Digest for Wed, 5/27", undefined)).toBeUndefined();
    expect(digestDate("Daily Digest for Wed, 5/27", "garbage")).toBeUndefined();
  });
});
