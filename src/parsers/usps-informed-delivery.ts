// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

/**
 * Parser for the Informed Delivery daily digest (ADR 0012). It reads only the anchors named
 * below and builds a fresh Digest; it never deletes junk from the original. When an anchor
 * it needs is missing, or the counts USPS states disagree with what it found, it returns
 * "unrecognized" so the message is passed through, never an empty or short digest.
 */

import { attr, countClass, elementById, elementsById, textOf } from "./html.ts";
import type {
  Digest,
  Drops,
  InlineImage,
  MailPiece,
  Package,
  ParsedMessage,
  Parser,
  ParseResult,
} from "./types.ts";

export const SIGNATURE = "usps-informed-delivery@v1";

/** Ids the parser needs. If one is missing the template has drifted. */
export const REQUIRED_ANCHORS = [
  "bg-total-mailpieces",
  "bg-total-packages",
  "mailpiece-div-id",
] as const;

/**
 * Package sections, in the order the digest shows them, and the status each one means. A
 * digest with packages must have them all: a package is read as belonging to the nearest
 * section before it, so a missing one would give its packages the wrong status.
 */
export const PACKAGE_SECTIONS = [
  { id: "today-package-div", status: "Expected today" },
  { id: "soon-package-div", status: "Expected in 1-2 days" },
  { id: "awaiting-sender-package-div", status: "Awaiting delivery" },
  { id: "outbound-package-div", status: "Outbound" },
] as const;

const TEMPLATE_MARKER = "custom-email-doc";

function count(html: string, id: string): number | undefined {
  const text = elementById(html, id)?.inner;
  const m = /^\s*(\d{1,4})\s*$/.exec(text === undefined ? "" : textOf(text));
  return m ? Number(m[1]) : undefined;
}

/**
 * The digest's date. The subject carries the day and month ("... for Wed, 5/27 ..."); the
 * Date header supplies the year, and the header's date is the fallback.
 */
export function digestDate(
  subject: string | undefined,
  header: string | undefined,
): string | undefined {
  const sent = header === undefined ? undefined : new Date(header);
  if (sent === undefined || Number.isNaN(sent.getTime())) return undefined;
  const iso = sent.toISOString().slice(0, 10);
  const m = /\bfor\s+[A-Za-z]{3,9},?\s+(\d{1,2})\/(\d{1,2})\b/.exec(subject ?? "");
  if (!m) return iso;
  const month = Number(m[1]);
  const day = Number(m[2]);
  let year = sent.getUTCFullYear();
  // A digest for December that arrives in early January belongs to the year before.
  if (month === 12 && sent.getUTCMonth() === 0) year -= 1;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return iso;
  return date.toISOString().slice(0, 10);
}

function normalizeId(id: string): string {
  return id.trim().replace(/^<|>$/g, "").toLowerCase();
}

function attachmentFor(message: ParsedMessage, cid: string): InlineImage | undefined {
  const wanted = normalizeId(cid);
  const hit = message.attachments.find(
    (a) => a.contentId !== undefined && normalizeId(a.contentId) === wanted,
  );
  if (!hit?.mimeType.startsWith("image/")) return undefined;
  const image: InlineImage = { contentId: wanted, mimeType: hit.mimeType, bytes: hit.content };
  if (hit.filename !== undefined) image.filename = hit.filename;
  return image;
}

/**
 * The day's mail pieces, in the order the digest shows them. A piece is either a plain piece
 * block, or the scan shown inside a ride-along block, which USPS captions "FROM: <sender>"
 * (that caption is the piece's sender text). The ride-along advertisement beside it is
 * marketing and is not read.
 */
function parsePieces(html: string, message: ParsedMessage, used: Set<string>): MailPiece[] {
  const found: { at: number; piece: MailPiece }[] = [];
  const claim = (src: string | undefined, extra: Partial<MailPiece>, at: number): void => {
    const cid = src !== undefined && /^cid:/i.test(src) ? src.slice(4) : undefined;
    const image = cid === undefined ? undefined : attachmentFor(message, cid);
    if (image !== undefined) used.add(image.contentId);
    found.push({
      at,
      piece: image === undefined ? { ...extra, noImage: true } : { ...extra, image },
    });
  };

  for (const block of elementsById(html, "sg-mailpiece")) {
    const img = elementById(block.inner, "mailpiece-image-src-id");
    claim(img === undefined ? undefined : attr(img.open, "src"), {}, block.start);
  }

  // The ride-along block's own container is empty in some digests, so its parts are found
  // anywhere in the document.
  const senders = elementsById(html, "campaign-from-span-id").map((e) => ({
    at: e.start,
    text: textOf(e.inner),
  }));
  for (const img of elementsById(html, "campaign-representative-image-src-id")) {
    const sender = senders.filter((x) => x.at < img.start).at(-1)?.text;
    claim(attr(img.open, "src"), sender ? { senderText: sender } : {}, img.start);
  }
  return found.sort((x, y) => x.at - y.at).map((x) => x.piece);
}

/** USPS's own tracking page for a number: a direct link, none of the digest's click-tracking. */
export function trackingUrl(tracking: string): string {
  return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(tracking)}`;
}

function parsePackages(html: string): Package[] {
  // The package sections are not reliably nested or closed, so each tracking number belongs
  // to the section that opens nearest before it.
  const sections = PACKAGE_SECTIONS.map((section) => ({
    ...section,
    at: elementById(html, section.id)?.start ?? -1,
  }))
    .filter((section) => section.at >= 0)
    .sort((x, y) => x.at - y.at);
  // One package per tracking number; the template repeats each for desktop and mobile under
  // "-secondary" ids, which are not read.
  const cells = elementsById(html, "pra-tracking-number-id");
  const packages: Package[] = [];
  cells.forEach((cell, i) => {
    const section = sections.filter((x) => x.at < cell.start).at(-1);
    const tracking = textOf(cell.inner).replace(/\s+/g, "");
    if (section === undefined || tracking === "") return;
    const pkg: Package = { tracking, status: section.status, trackingUrl: trackingUrl(tracking) };
    // The expected date sits between this tracking number and the next one.
    const scope = html.slice(cell.end, cells[i + 1]?.start ?? html.length);
    const expected = elementById(scope, "pra-expected-delivery-date");
    const text = expected === undefined ? "" : textOf(expected.inner);
    if (text !== "") pkg.expected = text;
    packages.push(pkg);
  });
  return packages;
}

/** What was left out of the clean digest, as counts by category. */
function dropCounts(html: string, message: ParsedMessage, used: Set<string>): Drops {
  const unusedImages = message.attachments.filter(
    (a) =>
      a.mimeType.startsWith("image/") &&
      a.contentId !== undefined &&
      !used.has(normalizeId(a.contentId)),
  ).length;
  const remoteImages = [...html.matchAll(/<img\b[^>]*\ssrc\s*=\s*["']?https?:/gi)].length;
  const social = ["email", "sms", "facebook", "twitter"].reduce(
    (n, k) =>
      n +
      elementsById(html, `link-${k}-image-id`).length +
      elementsById(html, `link-${k}-image`).length,
    0,
  );
  const drops: Drops = {
    "ride-along": elementsById(html, "campaign-ridealong-image-src-id").length,
    "app-download": countClass(html, "mobile-app-download-button"),
    "social-links": social,
    "remote-images": remoteImages,
    "unused-inline-images": unusedImages,
    "legal-footer": countClass(html, "legal"),
  };
  return Object.fromEntries(Object.entries(drops).filter(([, n]) => n > 0));
}

export const uspsInformedDelivery: Parser = {
  signature: SIGNATURE,

  matches(message: ParsedMessage): boolean {
    return message.html !== undefined && countClass(message.html, TEMPLATE_MARKER) > 0;
  },

  parse(message: ParsedMessage): ParseResult {
    const html = message.html;
    if (html === undefined) return { kind: "unrecognized", reason: "no HTML part" };
    for (const anchor of REQUIRED_ANCHORS) {
      if (elementById(html, anchor) === undefined) {
        return { kind: "unrecognized", reason: `missing anchor: ${anchor}` };
      }
    }
    const date = digestDate(message.subject, message.date);
    if (date === undefined) return { kind: "unrecognized", reason: "no usable date" };
    const stated = {
      pieces: count(html, "bg-total-mailpieces"),
      packages: count(html, "bg-total-packages"),
    };
    if (stated.pieces === undefined || stated.packages === undefined) {
      return { kind: "unrecognized", reason: "unreadable item counts" };
    }
    if (stated.packages > 0) {
      for (const { id } of PACKAGE_SECTIONS) {
        if (elementById(html, id) === undefined) {
          return { kind: "unrecognized", reason: `missing anchor: ${id}` };
        }
      }
    }

    const used = new Set<string>();
    const mailpieces = parsePieces(html, message, used);
    const packages = parsePackages(html);
    // Never drop a piece silently: when what was found disagrees with what USPS states, pass
    // the original through.
    if (mailpieces.length !== stated.pieces) {
      return {
        kind: "unrecognized",
        reason: `mail piece count mismatch: found ${String(mailpieces.length)}, stated ${String(stated.pieces)}`,
      };
    }
    if (packages.length !== stated.packages) {
      return {
        kind: "unrecognized",
        reason: `package count mismatch: found ${String(packages.length)}, stated ${String(stated.packages)}`,
      };
    }
    const digest: Digest = { date, mailpieces, packages };
    return { kind: "digest", digest, drops: dropCounts(html, message, used) };
  },
};
