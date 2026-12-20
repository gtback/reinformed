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
  contentId?: string;
  children: Part[];
  /** Decoded text, kept for text/html and text/plain only. */
  text?: string;
}

export interface Facts {
  shape: string;
  date: string | null;
  /** Distinct image parts the HTML references by cid. */
  cidImages: number;
  delivery: "cid" | "none";
  remoteImages: number;
  htmlBytes: number;
  words: { packages: boolean; noImage: boolean; rideAlong: boolean };
  tokens: Set<string>;
}

// --- MIME --------------------------------------------------------------------------------

export function splitMessage(raw: string): { head: string; body: string } {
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

export function param(value: string, name: string): string | undefined {
  const m = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]*))`, "i").exec(value);
  return m ? (m[1] ?? m[2]) : undefined;
}

export function decodeBody(body: string, encoding: string): string {
  if (encoding === "base64")
    return Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
  if (encoding === "quoted-printable") {
    const bytes = body
      .replace(/=\r?\n/g, "")
      .replace(/=([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
    return Buffer.from(bytes, "latin1").toString("utf8");
  }
  // 7bit, 8bit and binary: the file is read as latin1, so restore the UTF-8 bytes.
  return Buffer.from(body, "latin1").toString("utf8");
}

// Header values are mapped to fixed categories before they can reach the report, so a custom
// type or encoding in a sample can't leak through the MIME shape.
const TYPES = new Set([
  "multipart/alternative",
  "multipart/related",
  "multipart/mixed",
  "multipart/report",
  "text/plain",
  "text/html",
  "message/rfc822",
  "application/octet-stream",
  "application/pdf",
]);
const ENCODINGS = new Set(["7bit", "8bit", "binary", "base64", "quoted-printable"]);

export function normalizeType(raw: string): string {
  const t = raw.trim().toLowerCase();
  if (TYPES.has(t)) return t;
  if (/^image\/(jpeg|png|gif)$/.test(t)) return t;
  const major = t.split("/")[0] ?? "";
  return ["multipart", "text", "image", "application", "message"].includes(major)
    ? `${major}/other`
    : "other";
}

function normalizeEncoding(raw: string): string {
  const e = raw.trim().toLowerCase();
  return ENCODINGS.has(e) ? e : "other";
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The parts of a multipart body, without delimiters or the preamble and epilogue. */
export function splitMultipart(body: string, boundary: string): string[] {
  const delimiter = new RegExp(
    `(?:^|\\r?\\n)--${escapeRegExp(boundary)}(--)?[ \\t]*(?=\\r?\\n|$)`,
    "g",
  );
  const marks = [...body.matchAll(delimiter)];
  const chunks: string[] = [];
  for (const [i, mark] of marks.entries()) {
    if (mark[1] !== undefined) break; // closing delimiter: the rest is the epilogue
    const start = mark.index + mark[0].length;
    const end = marks[i + 1]?.index ?? body.length;
    chunks.push(body.slice(start, end).replace(/^\r?\n/, ""));
  }
  return chunks;
}

export function parseMime(raw: string): { part: Part; headers: Map<string, string> } {
  const { head, body } = splitMessage(raw);
  const headers = parseHeaders(head);
  const ctype = headers.get("content-type") ?? "text/plain";
  const type = normalizeType(ctype.split(";")[0] ?? "text/plain");
  const encoding = normalizeEncoding(headers.get("content-transfer-encoding") ?? "7bit");
  const cid = /<([^>]*)>/.exec(headers.get("content-id") ?? "")?.[1];
  const part: Part = { type, encoding, children: [] };
  if (cid !== undefined) part.contentId = cid;
  const boundary = param(ctype, "boundary");
  if (type.startsWith("multipart/") && boundary) {
    for (const chunk of splitMultipart(body, boundary)) {
      part.children.push(parseMime(chunk).part);
    }
  } else if (type === "text/html" || type === "text/plain") {
    part.text = decodeBody(body, encoding);
  }
  return { part, headers };
}

function isInlineImage(p: Part): boolean {
  return p.type.startsWith("image/") && p.contentId !== undefined;
}

function describe(part: Part): string {
  const self = `${part.type}${part.type.startsWith("multipart/") ? "" : `(${part.encoding})`}`;
  if (part.children.length === 0) return self;
  // Inline images are left out, so the shape doesn't depend on the piece count (a day with
  // no mail has none). They are counted separately.
  const kids = part.children.filter((c) => !isInlineImage(c)).map(describe);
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

function imageIds(part: Part): string[] {
  return [
    ...(isInlineImage(part) && part.contentId !== undefined ? [part.contentId] : []),
    ...part.children.flatMap(imageIds),
  ];
}

/** Distinct image parts that the HTML actually references as cid:. */
function countCidImages(part: Part, html: string): number {
  const referenced = new Set([...html.matchAll(/cid:([^"'\s)>]+)/gi)].map((m) => m[1] ?? ""));
  return new Set(imageIds(part).filter((id) => referenced.has(id))).size;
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
  const cidImages = countCidImages(part, html);
  const time = Date.parse(headers.get("date") ?? "");
  return {
    shape: describe(part),
    date: Number.isNaN(time) ? null : new Date(time).toISOString().slice(0, 10),
    cidImages,
    delivery: cidImages > 0 ? "cid" : "none",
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
  delivery: Facts["delivery"];
  samples: Sample[];
  /** Printable tokens: shared by at least MIN_SHARED samples and not identifier-like. */
  common: string[];
}

function jaccard(a: Set<string>, b: Set<string>): number {
  let both = 0;
  for (const t of a) if (b.has(t)) both++;
  const union = a.size + b.size - both;
  return union === 0 ? 1 : both / union;
}

const short = (s: string): string => createHash("sha1").update(s).digest("hex").slice(0, 8);

/**
 * Sharing a token across samples doesn't make it safe (a package that stays in the digest for
 * days repeats its tracking number everywhere), so identifier-like values are never printed:
 * long digit runs, and long mixed letter-and-digit runs with no separators.
 */
export function printable(token: string): boolean {
  if (/\d{5,}/.test(token)) return false;
  const value = token.replace(/^(class|id)=/, "");
  return !(/^[A-Za-z0-9]{8,}$/.test(value) && /\d/.test(value) && /[A-Za-z]/.test(value));
}

export function group(samples: Sample[]): Variant[] {
  const df = new Map<string, number>();
  for (const s of samples) for (const t of s.facts.tokens) df.set(t, (df.get(t) ?? 0) + 1);

  // Cluster on each sample's complete token set, so rare layouts stay distinct. MIN_SHARED
  // limits only what gets printed.
  const groups: { seed: Set<string>; samples: Sample[] }[] = [];
  for (const s of samples) {
    const home = groups.find(
      (g) =>
        g.samples[0]?.facts.shape === s.facts.shape &&
        g.samples[0].facts.delivery === s.facts.delivery &&
        jaccard(g.seed, s.facts.tokens) >= SAME_VARIANT,
    );
    if (home) home.samples.push(s);
    else groups.push({ seed: s.facts.tokens, samples: [s] });
  }
  return groups
    .sort((a, b) => b.samples.length - a.samples.length)
    .map((g, i) => {
      const counts = new Map<string, number>();
      for (const s of g.samples)
        for (const t of s.facts.tokens) counts.set(t, (counts.get(t) ?? 0) + 1);
      const common = [...counts]
        .filter(
          ([t, n]) =>
            n >= Math.min(MIN_SHARED, g.samples.length) &&
            (df.get(t) ?? 0) >= MIN_SHARED &&
            printable(t),
        )
        .map(([t]) => t)
        .sort();
      const first = g.samples[0];
      return {
        id: `V${String(i + 1)}`,
        shape: first?.facts.shape ?? "",
        delivery: first?.facts.delivery ?? "none",
        samples: g.samples,
        common,
      };
    });
}

/**
 * Candidate fixture cases from rough proxies; confirm each against the redacted fixtures.
 * `remoteBaseline` is the fewest remote images any sample has (the template's own logos and
 * pixels): a sample with more may carry remote scans, so it is left unclassified.
 */
export function casesOf(f: Facts, remoteBaseline = 0): Case[] {
  const out: Case[] = [];
  const noScans = f.cidImages === 0 && f.remoteImages <= remoteBaseline;
  if (noScans && !f.words.packages) out.push("no mail");
  if (noScans && f.words.packages) out.push("packages only");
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

function representatives(samples: Sample[], baseline: number): Sample[] {
  const byDate = [...samples].sort((a, b) =>
    (a.facts.date ?? "").localeCompare(b.facts.date ?? ""),
  );
  const picks = [
    byDate[0],
    byDate[byDate.length - 1],
    [...samples].sort((a, b) => b.facts.cidImages - a.facts.cidImages)[0],
  ];
  for (const c of CASES) {
    const hit = samples.find((s) => casesOf(s.facts, baseline).includes(c));
    if (hit) picks.push(hit);
  }
  return [...new Set(picks.filter((p): p is Sample => p !== undefined))].slice(
    0,
    REPRESENTATIVES + CASES.length,
  );
}

export function report(samples: Sample[]): string {
  const variants = group(samples);
  const baseline = Math.min(...samples.map((s) => s.facts.remoteImages));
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
    lines.push(
      `- MIME shape (${short(v.shape)}): \`${v.shape}\`; scans by cid: ${v.delivery === "cid" ? "yes" : "no"}`,
    );
    lines.push(
      `- Scans: ${String(count((s) => s.facts.cidImages > 0))} samples with cid images (min ${String(Math.min(...images))}, max ${String(Math.max(...images))}); ${String(count((s) => s.facts.remoteImages > 0))} with remote \`<img>\` URLs`,
    );
    lines.push(
      `- Words: ${String(count((s) => s.facts.words.packages))} package/tracking, ${String(count((s) => s.facts.words.noImage))} no-image, ${String(count((s) => s.facts.words.rideAlong))} ride-along`,
    );
    const cases = new Map<Case, number[]>();
    for (const s of v.samples) {
      for (const c of casesOf(s.facts, baseline)) {
        cases.set(c, [...(cases.get(c) ?? []), s.index]);
        covered.get(c)?.push(s.index);
      }
    }
    lines.push(
      `- Candidate cases (proxies, confirm by hand): ${[...cases].map(([c, i]) => `${c} (${String(i.length)})`).join(", ") || "none"}`,
    );
    lines.push(
      `- Representatives: ${representatives(v.samples, baseline)
        .map((s) => `n${String(s.index)}`)
        .join(", ")}`,
    );
    const code = (ts: string[]): string => ts.map((t) => `\`${t}\``).join(" ") || "none";
    const first = variants[0];
    if (v === first || first === undefined) {
      const tags = v.common.filter((t) => /^<[a-z0-9]+>$/.test(t));
      const named = v.common.filter((t) => /^(class|id)=/.test(t));
      lines.push(`- Tags: ${code(tags)}`);
      lines.push(`- Class and id values (${String(named.length)}): ${code(named)}`);
    } else {
      const mine = new Set(v.common);
      const base = new Set(first.common);
      const kept = (t: string): boolean => /^(<[a-z0-9]+>|class=.*|id=.*)$/.test(t);
      lines.push(
        `- Tokens not in ${first.id}: ${code(v.common.filter((t) => !base.has(t) && kept(t)))}`,
      );
      lines.push(
        `- ${first.id} tokens missing here: ${code(first.common.filter((t) => !mine.has(t) && kept(t)))}`,
      );
    }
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
