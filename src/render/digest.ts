// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

/**
 * Renders a Digest as a new email: subject, HTML, plain text and inline scans (ADR 0013).
 * Everything is built fresh from the Digest's fields, and every field is escaped. The HTML
 * loads nothing remote, and names no colors, so mail clients apply their own light or dark
 * ones.
 */

import type { Digest, InlineImage, Package } from "../parsers/types.ts";

export const DASHBOARD_URL =
  "https://informeddelivery.usps.com/box/pages/secure/DashboardAction_input";

const NO_IMAGE = "No image available";

export interface RenderedImage extends InlineImage {
  filename: string;
}

export interface RenderedDigest {
  subject: string;
  html: string;
  text: string;
  /** The scans, in the order shown. The HTML refers to each by its contentId. */
  images: RenderedImage[];
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatDate(iso: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`),
  );
}

const plural = (n: number, noun: string): string => `${String(n)} ${noun}${n === 1 ? "" : "s"}`;

/** "3 letters, 1 package", leaving out a kind with none; undefined when there is nothing. */
function summary(digest: Digest): string | undefined {
  const parts = [
    ...(digest.mailpieces.length > 0 ? [plural(digest.mailpieces.length, "letter")] : []),
    ...(digest.packages.length > 0 ? [plural(digest.packages.length, "package")] : []),
  ];
  return parts.length > 0 ? parts.join(", ") : undefined;
}

export function renderSubject(digest: Digest): string {
  const day = formatDate(digest.date, { month: "short", day: "numeric" });
  const counts = summary(digest);
  return counts === undefined ? `No mail today, ${day}` : `Mail for ${day}: ${counts}`;
}

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
};

/**
 * The scan under a name and Content-ID of our own. The original's are USPS's identifiers, and
 * nothing guarantees they are unique or safe to put in markup. The bytes are not touched.
 */
function renameImage(image: InlineImage, n: number): RenderedImage {
  const name = `scan-${String(n)}`;
  const extension = EXTENSIONS[image.mimeType.toLowerCase()];
  return {
    contentId: `${name}@reinformed`,
    mimeType: image.mimeType,
    filename: extension === undefined ? name : `${name}.${extension}`,
    bytes: image.bytes,
  };
}

const packageDetail = (pkg: Package): string =>
  [pkg.status, pkg.expected].filter((s) => s !== undefined && s !== "").join(" · ");

export function renderDigest(digest: Digest): RenderedDigest {
  const day = formatDate(digest.date, { weekday: "long", month: "long", day: "numeric" });
  const counts = summary(digest) ?? "No mail today";
  // Each scan is numbered by its place among the pieces, so "scan-3" is the third piece even
  // when the second has no image.
  const pieces = digest.mailpieces.map((piece, i) => ({
    n: i + 1,
    sender: piece.senderText,
    image: piece.image === undefined ? undefined : renameImage(piece.image, i + 1),
  }));

  const html = [
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width">',
    '<meta name="color-scheme" content="light dark">',
    "<style>:root{color-scheme:light dark}</style></head>",
    '<body style="margin:0;padding:12px;font:16px/1.4 system-ui,sans-serif">',
    '<div style="max-width:600px;margin:auto">',
    `<h1 style="font-size:20px;margin:0">${escapeHtml(day)}</h1>`,
    `<p style="margin:0 0 16px">${counts}</p>`,
    ...pieces.map(({ n, sender, image }) => {
      const scan =
        image === undefined
          ? `<i>${NO_IMAGE}</i>`
          : `<img src="cid:${image.contentId}" alt="Mail piece ${String(n)}" width="100%">`;
      return `<p style="margin:0 0 16px">${scan}${sender ? `<br>${escapeHtml(sender)}` : ""}</p>`;
    }),
    ...(digest.packages.length > 0
      ? [
          '<h2 style="font-size:16px;margin:0">Packages</h2>',
          '<ul style="margin:0 0 16px;padding-left:20px">',
          ...digest.packages.map((pkg) => {
            const number = escapeHtml(pkg.tracking);
            const link =
              pkg.trackingUrl === undefined
                ? number
                : `<a href="${escapeHtml(pkg.trackingUrl)}">${number}</a>`;
            const detail = packageDetail(pkg);
            return `<li>${link}${detail === "" ? "" : `<br>${escapeHtml(detail)}`}</li>`;
          }),
          "</ul>",
        ]
      : []),
    `<p style="font-size:13px"><a href="${DASHBOARD_URL}">Informed Delivery dashboard</a>`,
    " (also where you manage your USPS subscription)</p>",
    "</div></body></html>",
  ].join("\n");

  const text = [
    day,
    counts,
    ...(pieces.length > 0
      ? [
          "",
          "Mail",
          ...pieces.map(({ n, sender, image }) => {
            const scan = image === undefined ? NO_IMAGE : `see ${image.filename}`;
            return `${String(n)}. ${sender ? `${sender} (${scan})` : scan}`;
          }),
        ]
      : []),
    ...(digest.packages.length > 0
      ? [
          "",
          "Packages",
          ...digest.packages.flatMap((pkg) => {
            const detail = packageDetail(pkg);
            return [
              `- ${pkg.tracking}${detail === "" ? "" : `: ${detail}`}`,
              ...(pkg.trackingUrl === undefined ? [] : [`  ${pkg.trackingUrl}`]),
            ];
          }),
        ]
      : []),
    "",
    "Informed Delivery dashboard (also where you manage your USPS subscription):",
    DASHBOARD_URL,
    "",
  ].join("\n");

  return {
    subject: renderSubject(digest),
    html,
    text,
    images: pieces.flatMap(({ image }) => (image === undefined ? [] : [image])),
  };
}
