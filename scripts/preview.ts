// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

/**
 * Writes the rendered digest to preview-output/ (gitignored) for a look in a browser: each
 * sample day in light and dark, and an index.html showing them all at phone width. The days
 * and their scans are made up here; nothing real is read.
 *
 * Usage: npm run preview
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { Digest, InlineImage, MailPiece } from "../src/parsers/types.ts";
import { renderDigest, type RenderedDigest } from "../src/render/digest.ts";

const OUT = "preview-output";
const SCHEMES = ["light", "dark"] as const;

/** A drawn envelope, in the grays and proportions of a real scan. */
function envelope(sender: string): InlineImage {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 310" font-family="monospace" font-size="20">
<rect width="700" height="310" fill="#d8d8d8"/>
<text x="24" y="40">${sender}</text><text x="24" y="66">1 Example Plaza</text>
<text x="300" y="180">A. Resident</text><text x="300" y="206">123 Example St</text>
<text x="300" y="232">Anytown, ZZ 00000</text>
<rect x="600" y="20" width="76" height="86" fill="none" stroke="#444" stroke-width="3"/></svg>`;
  return { contentId: "preview", mimeType: "image/svg+xml", bytes: new TextEncoder().encode(svg) };
}

const letter = (sender: string, senderText?: string): MailPiece =>
  senderText === undefined
    ? { image: envelope(sender) }
    : { image: envelope(sender), senderText: senderText };

const PACKAGES: Digest["packages"] = [
  {
    tracking: "TEST-0001",
    status: "Expected today",
    trackingUrl: "https://example.com/track/TEST-0001",
  },
  {
    tracking: "TEST-0002",
    status: "Expected in 1-2 days",
    expected: "Sat, Dec 12",
    trackingUrl: "https://example.com/track/TEST-0002",
  },
];

const DAYS: Record<string, Digest> = {
  ordinary: {
    date: "2026-12-11",
    mailpieces: [
      letter("Example Bank"),
      letter("Example Catalog", "FROM: Example Catalog"),
      { noImage: true },
    ],
    packages: PACKAGES,
  },
  "packages-only": { date: "2026-12-11", mailpieces: [], packages: PACKAGES.slice(0, 1) },
  "no-mail": { date: "2026-12-11", mailpieces: [], packages: [] },
};

/** The email as a standalone page: scans as data URIs, and one color scheme forced. */
export function previewHtml(rendered: RenderedDigest, scheme: (typeof SCHEMES)[number]): string {
  let html = rendered.html.replaceAll("light dark", scheme);
  for (const image of rendered.images) {
    const data = Buffer.from(image.bytes).toString("base64");
    html = html.replaceAll(`"cid:${image.contentId}"`, `"data:${image.mimeType};base64,${data}"`);
  }
  return html;
}

function main(): void {
  mkdirSync(OUT, { recursive: true });
  const frames: string[] = [];
  for (const [name, digest] of Object.entries(DAYS)) {
    const rendered = renderDigest(digest);
    writeFileSync(`${OUT}/${name}.txt`, `Subject: ${rendered.subject}\n\n${rendered.text}`);
    for (const scheme of SCHEMES) {
      const file = `${name}-${scheme}.html`;
      writeFileSync(`${OUT}/${file}`, previewHtml(rendered, scheme));
      frames.push(
        `<figure><figcaption>${rendered.subject} (${scheme})</figcaption>` +
          `<iframe src="${file}" width="375" height="720"></iframe></figure>`,
      );
    }
  }
  writeFileSync(
    `${OUT}/index.html`,
    `<!DOCTYPE html><meta charset="utf-8"><title>Digest previews</title>
<style>body{display:flex;flex-wrap:wrap;font:14px system-ui}figure{margin:12px}</style>
${frames.join("\n")}\n`,
  );
  console.log(`Wrote ${String(frames.length)} previews; open ${OUT}/index.html`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
