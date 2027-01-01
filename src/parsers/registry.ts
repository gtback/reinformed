// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

/**
 * Picks a parser by looking at the message, and returns "unrecognized" when none fits. New
 * senders add a parser to PARSERS; nothing else changes.
 */

import PostalMime from "postal-mime";
import { uspsInformedDelivery } from "./usps-informed-delivery.ts";
import type { ParsedMessage, Parser, ParseResult } from "./types.ts";

export const PARSERS: readonly Parser[] = [uspsInformedDelivery];

export async function readMessage(raw: Uint8Array | ArrayBuffer | string): Promise<ParsedMessage> {
  const email = await PostalMime.parse(raw);
  const message: ParsedMessage = {
    attachments: email.attachments.map((a) => {
      const attachment: ParsedMessage["attachments"][number] = {
        mimeType: a.mimeType,
        content:
          typeof a.content === "string"
            ? new TextEncoder().encode(a.content)
            : new Uint8Array(a.content),
      };
      if (a.contentId !== undefined) attachment.contentId = a.contentId;
      if (a.filename !== null) attachment.filename = a.filename;
      return attachment;
    }),
  };
  if (email.subject !== undefined) message.subject = email.subject;
  if (email.date !== undefined) message.date = email.date;
  if (email.html !== undefined) message.html = email.html;
  return message;
}

export function parseMessage(message: ParsedMessage): { signature?: string; result: ParseResult } {
  const parser = PARSERS.find((p) => p.matches(message));
  if (parser === undefined) {
    return { result: { kind: "unrecognized", reason: "no parser matched" } };
  }
  return { signature: parser.signature, result: parser.parse(message) };
}

export async function parseRaw(
  raw: Uint8Array | ArrayBuffer | string,
): Promise<{ signature?: string; result: ParseResult }> {
  try {
    return parseMessage(await readMessage(raw));
  } catch {
    return { result: { kind: "unrecognized", reason: "message could not be read" } };
  }
}
