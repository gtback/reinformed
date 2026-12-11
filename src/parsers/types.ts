// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

/**
 * The parser's output. Pure types: nothing in src/parsers/ or src/render/ may depend on
 * Cloudflare (ADR 0004). Field details may change once the format study (docs/) is done.
 */

/** An image carried as an inline (CID) attachment, with its original bytes. */
export interface InlineImage {
  contentId: string;
  mimeType: string;
  filename?: string;
  bytes: Uint8Array;
}

export interface MailPiece {
  image?: InlineImage;
  /** Sender or description text USPS attaches to the piece, when it provides any. */
  senderText?: string;
  /** True when USPS says no image is available for this piece. */
  noImage?: boolean;
}

export interface Package {
  tracking: string;
  status?: string;
  /** Expected delivery date as USPS states it. */
  expected?: string;
  trackingUrl?: string;
}

export interface Digest {
  /** ISO date (YYYY-MM-DD) of the digest. */
  date: string;
  mailpieces: MailPiece[];
  packages: Package[];
}

export type ParseResult =
  { kind: "digest"; digest: Digest } | { kind: "unrecognized"; reason: string };
