// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

/**
 * Surveys the real sample digests in `samples/` and groups them by template variant.
 *
 * The output is STRUCTURE ONLY, safe to paste into a public issue: counts, MIME tree shapes,
 * hashes, date ranges and template tokens (tag and attribute names, class and id values) that
 * at least MIN_SHARED samples have in common. It never prints a name, address, subject, sender
 * text, tracking number, URL, Message-ID or file name. Samples are named by their position in
 * the sorted file list ("#12"). Read it before you paste it anyway.
 *
 * A variant is a group of samples with the same MIME shape and a similar set of HTML tokens.
 * "Pieces" are the inline images the HTML references by cid; the case flags are rough proxies
 * from a fixed word list, to be confirmed against the redacted fixtures.
 *
 * Usage: tsx scripts/survey-samples.ts [dir]   (default: samples/; reads .eml and .mbox)
 */

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** A template token is printed only when at least this many samples share it. */
export const MIN_SHARED = 3;
/** Two samples are the same variant when their token sets overlap at least this much. */
export const SAME_VARIANT = 0.8;
const REPRESENTATIVES = 3;

export type Case =
  "no mail" | "packages only" | "10+ pieces" | "piece without image" | "ride-along";
export const CASES: Case[] = [
  "no mail",
  "packages only",
  "10+ pieces",
  "piece without image",
  "ride-along",
];

export interface Part {
  type: string;
  encoding: string;
  hasContentId: boolean;
  children: Part[];
  /** Decoded text, kept for text/html and text/plain only. */
  text?: string;
}

export interface Facts {
  shape: string;
  date: string | null;
  cidImages: number;
  remoteImages: number;
  htmlBytes: number;
  words: { packages: boolean; noImage: boolean; rideAlong: boolean };
  tokens: Set<string>;
}

// --- MIME --------------------------------------------------------------------------------

function splitMessage(raw: string): { head: string; body: string } {
  const m = /\r?\n\r?\n/.exec(raw);
  return m
    ? { head: raw.slice(0, m.index), body: raw.slice(m.index + m[0].length) }
    : { head: raw, body: "" };
}

export function parseHeaders(head: string): Map<string, string> {
  const headers = new Map<string, string>();
  const unfolded = head.replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) {
      const name = line.slice(0, i).trim().toLowerCase();
      if (!headers.has(name)) headers.set(name, line.slice(i + 1).trim());
    }
  }
  return headers;
}

function param(value: string, name: string): string | undefined {
  const m = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]*))`, "i").exec(value);
  return m ? (m[1] ?? m[2]) : undefined;
}

function decodeBody(body: string, encoding: string): string {
  if (encoding === "base64")
    return Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
  if (encoding === "quoted-printable") {
    const bytes = body
      .replace(/=\r?\n/g, "")
      .replace(/=([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
    return Buffer.from(bytes, "latin1").toString("utf8");
  }
  return body;
}

export function parseMime(raw: string): { part: Part; headers: Map<string, string> } {
  const { head, body } = splitMessage(raw);
  const headers = parseHeaders(head);
  const ctype = headers.get("content-type") ?? "text/plain";
  const type = (ctype.split(";")[0] ?? "text/plain").trim().toLowerCase();
  const encoding = (headers.get("content-transfer-encoding") ?? "7bit").trim().toLowerCase();
  const part: Part = { type, encoding, hasContentId: headers.has("content-id"), children: [] };
  const boundary = param(ctype, "boundary");
  if (type.startsWith("multipart/") && boundary) {
    const chunks = body.split(
      new RegExp(
        `(?:^|\\r?\\n)--${boundary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:--)?[ \\t]*(?=\\r?\\n|$)`,
      ),
    );
    for (const chunk of chunks.slice(1)) {
      if (chunk.trim() === "" || chunk.startsWith("--")) continue;
      part.children.push(parseMime(chunk.replace(/^\r?\n/, "")).part);
    }
  } else if (type === "text/html" || type === "text/plain") {
    part.text = decodeBody(body, encoding);
  }
  return { part, headers };
}

function describe(part: Part): string {
  const self = `${part.type}${part.type.startsWith("multipart/") ? "" : `(${part.encoding})`}`;
  if (part.children.length === 0) return self;
  // Inline images are left out, so the shape doesn't depend on the piece count (a day with
  // no mail has none). They are counted separately.
  const kids = part.children
    .filter((c) => !(c.type.startsWith("image/") && c.hasContentId))
    .map(describe);
  return kids.length === 0 ? self : `${self}[${kids.join(",")}]`;
}

function find(part: Part, type: string): Part | undefined {
  if (part.type === type) return part;
  for (const c of part.children) {
    const hit = find(c, type);
    if (hit) return hit;
  }
  return undefined;
}

function countImages(part: Part): number {
  return (
    (part.type.startsWith("image/") && part.hasContentId ? 1 : 0) +
    part.children.reduce((n, c) => n + countImages(c), 0)
  );
}

// --- Facts -------------------------------------------------------------------------------

const TOKEN = /^[A-Za-z0-9_-]{1,40}$/;

export function htmlTokens(html: string): Set<string> {
  const tokens = new Set<string>();
  for (const tag of html.matchAll(/<([a-zA-Z][a-zA-Z0-9]*)((?:\s[^>]*)?)>/g)) {
    const name = (tag[1] ?? "").toLowerCase();
    const attrs = tag[2] ?? "";
    tokens.add(`<${name}>`);
    const bare = attrs.replace(/="[^"]*"|='[^']*'|=[^\s>]+/g, "");
    const names = [...bare.matchAll(/\s([a-zA-Z][a-zA-Z0-9:-]*)\s*(?==|\s|$)/g)]
      .map((m) => (m[1] ?? "").toLowerCase())
      .sort();
    if (names.length > 0) tokens.add(`<${name} ${[...new Set(names)].join(" ")}>`);
    for (const attr of ["class", "id"]) {
      const v = new RegExp(`\\s${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(attrs);
      for (const word of (v?.[1] ?? v?.[2] ?? "").split(/\s+/)) {
        if (TOKEN.test(word)) tokens.add(`${attr}=${word}`);
      }
    }
  }
  return tokens;
}

export function factsFor(raw: string): Facts {
  const { part, headers } = parseMime(raw);
  const html = find(part, "text/html")?.text ?? "";
  const plain = find(part, "text/plain")?.text ?? "";
  const visible = `${html.replace(/<[^>]*>/g, " ")} ${plain}`.toLowerCase();
  const time = Date.parse(headers.get("date") ?? "");
  return {
    shape: describe(part),
    date: Number.isNaN(time) ? null : new Date(time).toISOString().slice(0, 10),
    cidImages: countImages(part),
    remoteImages: [...html.matchAll(/<img\b[^>]*\ssrc\s*=\s*["']?https?:/gi)].length,
    htmlBytes: html.length,
    words: {
      packages: /\b(package|tracking)\b/.test(visible),
      noImage: /\b(no image|image (is )?(not|un)available|not available)\b/.test(visible),
      rideAlong: /\bride[- ]?along\b/.test(visible),
    },
    tokens: htmlTokens(html),
  };
}

// --- Grouping ----------------------------------------------------------------------------

export interface Sample {
  index: number;
  facts: Facts;
}

export interface Variant {
  id: string;
  shape: string;
  samples: Sample[];
  /** Tokens at least MIN_SHARED samples in the variant share. */
  common: string[];
}

function jaccard(a: Set<string>, b: Set<string>): number {
  let both = 0;
  for (const t of a) if (b.has(t)) both++;
  const union = a.size + b.size - both;
  return union === 0 ? 1 : both / union;
}

const short = (s: string): string => createHash("sha1").update(s).digest("hex").slice(0, 8);

export function group(samples: Sample[]): Variant[] {
  const df = new Map<string, number>();
  for (const s of samples) for (const t of s.facts.tokens) df.set(t, (df.get(t) ?? 0) + 1);
  const shared = (s: Sample): Set<string> =>
    new Set([...s.facts.tokens].filter((t) => (df.get(t) ?? 0) >= MIN_SHARED));

  const groups: { shape: string; seed: Set<string>; samples: Sample[] }[] = [];
  for (const s of samples) {
    const tokens = shared(s);
    const home = groups.find(
      (g) => g.shape === s.facts.shape && jaccard(g.seed, tokens) >= SAME_VARIANT,
    );
    if (home) home.samples.push(s);
    else groups.push({ shape: s.facts.shape, seed: tokens, samples: [s] });
  }
  return groups
    .sort((a, b) => b.samples.length - a.samples.length)
    .map((g, i) => {
      const counts = new Map<string, number>();
      for (const s of g.samples) for (const t of shared(s)) counts.set(t, (counts.get(t) ?? 0) + 1);
      const common = [...counts]
        .filter(([, n]) => n >= Math.min(MIN_SHARED, g.samples.length))
        .map(([t]) => t)
        .sort();
      return { id: `V${String(i + 1)}`, shape: g.shape, samples: g.samples, common };
    });
}

export function casesOf(f: Facts): Case[] {
  const out: Case[] = [];
  if (f.cidImages === 0 && !f.words.packages) out.push("no mail");
  if (f.cidImages === 0 && f.words.packages) out.push("packages only");
  if (f.cidImages >= 10) out.push("10+ pieces");
  if (f.words.noImage) out.push("piece without image");
  if (f.words.rideAlong) out.push("ride-along");
  return out;
}

// --- Report ------------------------------------------------------------------------------

const range = (dates: (string | null)[]): string => {
  const d = dates.filter((x): x is string => x !== null).sort();
  return d.length === 0 ? "no dates" : `${d[0] ?? ""} to ${d[d.length - 1] ?? ""}`;
};

function representatives(samples: Sample[]): Sample[] {
  const byDate = [...samples].sort((a, b) =>
    (a.facts.date ?? "").localeCompare(b.facts.date ?? ""),
  );
  const picks = [
    byDate[0],
    byDate[byDate.length - 1],
    [...samples].sort((a, b) => b.facts.cidImages - a.facts.cidImages)[0],
  ];
  for (const c of CASES) {
    const hit = samples.find((s) => casesOf(s.facts).includes(c));
    if (hit) picks.push(hit);
  }
  return [...new Set(picks.filter((p): p is Sample => p !== undefined))].slice(
    0,
    REPRESENTATIVES + CASES.length,
  );
}

export function report(samples: Sample[]): string {
  const variants = group(samples);
  const lines: string[] = [];
  lines.push(
    `Samples: ${String(samples.length)}; variants: ${String(variants.length)}; dates: ${range(samples.map((s) => s.facts.date))}`,
  );
  const covered = new Map<Case, number[]>(CASES.map((c) => [c, []]));

  for (const v of variants) {
    const images = v.samples.map((s) => s.facts.cidImages);
    const count = (pred: (s: Sample) => boolean): number => v.samples.filter(pred).length;
    lines.push(
      "",
      `**${v.id}**: ${String(v.samples.length)} samples, dates ${range(v.samples.map((s) => s.facts.date))}`,
    );
    lines.push(`- MIME shape (${short(v.shape)}): \`${v.shape}\``);
    lines.push(
      `- Scans: ${String(count((s) => s.facts.cidImages > 0))} samples with cid images (min ${String(Math.min(...images))}, max ${String(Math.max(...images))}); ${String(count((s) => s.facts.remoteImages > 0))} with remote \`<img>\` URLs`,
    );
    lines.push(
      `- Words: ${String(count((s) => s.facts.words.packages))} package/tracking, ${String(count((s) => s.facts.words.noImage))} no-image, ${String(count((s) => s.facts.words.rideAlong))} ride-along`,
    );
    const cases = new Map<Case, number[]>();
    for (const s of v.samples) {
      for (const c of casesOf(s.facts)) {
        cases.set(c, [...(cases.get(c) ?? []), s.index]);
        covered.get(c)?.push(s.index);
      }
    }
    lines.push(
      `- Cases covered: ${[...cases].map(([c, i]) => `${c} (${String(i.length)})`).join(", ") || "none"}`,
    );
    lines.push(
      `- Representatives: ${representatives(v.samples)
        .map((s) => `n${String(s.index)}`)
        .join(", ")}`,
    );
    const named = v.common.filter((t) => /^(class|id)=/.test(t));
    const tags = v.common.filter((t) => /^<[a-z0-9]+>$/.test(t));
    lines.push(
      `- Template tokens: ${String(v.common.length)} in all (${String(tags.length)} tags, ${String(named.length)} class/id values)`,
    );
    lines.push(`- Tags: ${tags.map((t) => `\`${t}\``).join(" ")}`);
    lines.push(
      `- Class and id values: ${named
        .slice(0, 60)
        .map((t) => `\`${t}\``)
        .join(" ")}${named.length > 60 ? " ..." : ""}`,
    );
  }

  lines.push("", "**Fixture cases no sample covers**");
  const missing = CASES.filter((c) => (covered.get(c) ?? []).length === 0);
  lines.push(...(missing.length === 0 ? ["- none"] : missing.map((c) => `- ${c}`)));
  lines.push("- template drift (always synthetic)");
  return lines.join("\n");
}

// --- Intake ------------------------------------------------------------------------------

export function splitMbox(text: string): string[] {
  return text
    .split(/^From .*\r?\n/m)
    .slice(1)
    .filter((m) => m.trim() !== "");
}

export function loadMessages(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const lower = name.toLowerCase();
    if (!lower.endsWith(".eml") && !lower.endsWith(".mbox")) continue;
    const text = readFileSync(join(dir, name), "latin1");
    if (lower.endsWith(".mbox") || text.startsWith("From ")) out.push(...splitMbox(text));
    else out.push(text);
  }
  return out;
}

export function surveyDir(dir: string): string {
  const messages = loadMessages(dir);
  return report(messages.map((raw, i) => ({ index: i + 1, facts: factsFor(raw) })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(surveyDir(process.argv[2] ?? "samples"));
}
