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

/**
 * What the parser left out of the clean digest, by category, as counts for diagnostics. It
 * never holds content: only how many blocks or elements of each kind were dropped.
 */
export type Drops = Record<string, number>;

export type ParseResult =
  { kind: "digest"; digest: Digest; drops: Drops } | { kind: "unrecognized"; reason: string };

/** The parts of a MIME message a parser reads. The registry builds it from the raw message. */
export interface ParsedMessage {
  subject?: string;
  /** The Date header as an ISO 8601 string. */
  date?: string;
  html?: string;
  attachments: {
    contentId?: string;
    mimeType: string;
    filename?: string;
    content: Uint8Array;
  }[];
}

export interface Parser {
  /** Identifies the template, for example `usps-informed-delivery@v1`. */
  signature: string;
  /** Cheap check: does this message look like this parser's template? */
  matches(message: ParsedMessage): boolean;
  parse(message: ParsedMessage): ParseResult;
}
