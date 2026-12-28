// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

/**
 * Builds the synthetic fixtures from the redacted ordinary-day fixture, for the cases no real
 * sample covers (ADR 0011):
 *
 * - ten-or-more-pieces: the ordinary day with its mail piece repeated to 12 pieces. The
 *   largest real digest has 6.
 * - no-image-piece: one piece's scan replaced by invented "image not available" markup.
 *   No real sample shows how USPS marks a missing image, so the markup is a guess; replace
 *   the fixture with a redacted real one when a sample turns up.
 * - template-drift: the anchors the parser relies on removed, so the parser must say
 *   "unrecognized" rather than return an empty digest.
 *
 * Each carries an `X-Reinformed-Fixture: synthetic` header. The output is deterministic, and a
 * test checks that the committed files match it.
 *
 * Usage: tsx scripts/make-synthetic-fixtures.ts [--check]   (--check only compares)
 */

import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { decodeBody, param, parseHeaders, splitMessage, splitMultipart } from "./survey-samples.ts";
import { qpEncode } from "./redact-sample.ts";

const SOURCE = "test/fixtures/ordinary-day.eml";

export const SYNTHETIC = {
  "ten-or-more-pieces": "12 mail pieces, made by repeating the ordinary day's piece",
  "no-image-piece": "one piece without a scan; the missing-image markup is invented",
  "template-drift": "the mail piece anchors removed",
} as const;
export type SyntheticName = keyof typeof SYNTHETIC;

/** Anchors removed from the drift fixture. The parser (ADR for #7) decides the real set. */
export const DRIFT_REMOVED = [
  "bg-total-mailpieces",
  "bg-total-mailpieces-secondary",
  "mailpiece-div-id",
  "sg-mailpiece",
  "mailpiece-image-src-id",
];

interface Parts {
  head: string;
  rootBoundary: string;
  altHead: string;
  altBoundary: string;
  plain: string;
  htmlHead: string;
  html: string;
  images: string[];
}

function split(eml: string): Parts {
  const { head, body } = splitMessage(eml);
  const rootBoundary = param(parseHeaders(head).get("content-type") ?? "", "boundary") ?? "";
  const [alt = "", ...images] = splitMultipart(body, rootBoundary);
  const { head: altHead, body: altBody } = splitMessage(alt);
  const altBoundary = param(parseHeaders(altHead).get("content-type") ?? "", "boundary") ?? "";
  const [plain = "", htmlChunk = ""] = splitMultipart(altBody, altBoundary);
  const { head: htmlHead, body: htmlBody } = splitMessage(htmlChunk);
  const encoding = parseHeaders(htmlHead).get("content-transfer-encoding") ?? "7bit";
  return {
    head,
    rootBoundary,
    altHead,
    altBoundary,
    plain,
    htmlHead,
    html: decodeBody(htmlBody, encoding),
    images,
  };
}

function join(p: Parts, note: string): string {
  const alt = `${p.altHead}\r\n\r\n--${p.altBoundary}\r\n${p.plain}\r\n--${p.altBoundary}\r\n${p.htmlHead}\r\n\r\n${qpEncode(p.html)}\r\n--${p.altBoundary}--\r\n`;
  const parts = [alt, ...p.images].map((x) => `--${p.rootBoundary}\r\n${x}`).join("\r\n");
  const head = p.head.replace(
    /\r\nMIME-Version:/,
    `\r\nX-Reinformed-Fixture: ${note}\r\nMIME-Version:`,
  );
  return `${head}\r\n\r\n${parts}\r\n--${p.rootBoundary}--\r\n`;
}

/**
 * The mail pieces inside `mailpiece-div-id`: its content is a run of sibling `<div>` elements,
 * a spacer then a card for each piece. They are found by matching the tags, so the container's
 * closing tags stay in `after` whatever the pieces hold.
 */
function pieceUnits(html: string): { before: string; units: string[]; after: string } {
  const open = html.indexOf('id="mailpiece-div-id">');
  if (open < 0) throw new Error("no mailpiece-div-id in the source fixture");
  const start = html.indexOf(">", open) + 1;
  const tag = /<(\/?)div\b[^>]*>/g;
  tag.lastIndex = start;
  const elements: string[] = [];
  let depth = 0;
  let from = start;
  let end = start;
  for (let m = tag.exec(html); m !== null; m = tag.exec(html)) {
    if (depth === 0) {
      if (html.slice(end, m.index).trim() !== "") break; // something other than a div follows
      from = end;
    }
    depth += m[1] ? -1 : 1;
    if (depth === 0) {
      end = m.index + m[0].length;
      elements.push(html.slice(from, end));
    }
  }
  if (elements.length < 4 || elements.length % 2 !== 0) {
    throw new Error(
      `expected a spacer and a card per piece, found ${String(elements.length)} elements`,
    );
  }
  const units = Array.from(
    { length: elements.length / 2 },
    (_, i) => `${elements[2 * i] ?? ""}${elements[2 * i + 1] ?? ""}`,
  );
  return { before: html.slice(0, start), units, after: html.slice(end) };
}

const renumber = (unit: string, k: number): string =>
  unit
    .replace(/cid:image-\d+@example\.com/g, `cid:image-${String(k)}@example.com`)
    .replace(/alt="Text \d+"/g, `alt="Piece ${String(k)}"`);

function setPieceCount(html: string, count: number): string {
  let replaced = 0;
  const out = html.replace(
    /(id="[^"]*(?:mailpieces|mailitem-number)[^"]*"[^>]*>\s*)\d{1,3}(\s*<)/g,
    (_, a: string, b: string) => {
      replaced++;
      return `${a}${String(count)}${b}`;
    },
  );
  if (replaced < 4)
    throw new Error(`expected to update the piece counts, updated ${String(replaced)}`);
  return out;
}

function cloneImage(chunk: string, k: number): string {
  return chunk
    .replace(/image-\d+@example\.com/g, `image-${String(k)}@example.com`)
    .replace(/file-\d+\./g, `file-${String(k)}.`);
}

export function build(name: SyntheticName, source = readFileSync(SOURCE, "latin1")): string {
  const p = split(source);
  const note = `synthetic; ${SYNTHETIC[name]}`;
  if (name === "ten-or-more-pieces") {
    const { before, units, after } = pieceUnits(p.html);
    const unit = units[0] ?? "";
    p.html = setPieceCount(
      before + Array.from({ length: 12 }, (_, i) => renumber(unit, i + 1)).join("") + after,
      12,
    );
    const image = p.images[0] ?? "";
    p.images = Array.from({ length: 12 }, (_, i) => cloneImage(image, i + 1));
  } else if (name === "no-image-piece") {
    const { before, units, after } = pieceUnits(p.html);
    const pieces = units.map((u, i) => renumber(u, i + 1));
    const missing = (pieces[1] ?? "").replace(
      /<img id="mailpiece-image-src-id"[^>]*>/,
      '<p id="mailpiece-no-image" class="img-container">Image not available</p>',
    );
    if (missing === pieces[1]) throw new Error("no piece image to replace");
    pieces[1] = missing;
    p.html = setPieceCount(before + pieces.join("") + after, pieces.length);
    p.images = p.images.filter((_, i) => i !== 1).map((c, i) => cloneImage(c, i + 1));
    p.html = p.html.replace(/cid:image-3@example\.com/g, "cid:image-2@example.com");
  } else {
    for (const id of DRIFT_REMOVED) p.html = p.html.replaceAll(` id="${id}"`, "");
  }
  return join(p, note);
}

function main(argv: string[]): number {
  const check = argv.includes("--check");
  let bad = 0;
  for (const name of Object.keys(SYNTHETIC) as SyntheticName[]) {
    const path = `test/fixtures/${name}.eml`;
    const text = build(name);
    if (check) {
      if (readFileSync(path, "latin1") !== text) {
        console.error(`${path} is out of date; run tsx scripts/make-synthetic-fixtures.ts`);
        bad++;
      }
    } else {
      writeFileSync(path, text, "latin1");
      console.log(`Wrote ${path}`);
    }
  }
  return bad === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
