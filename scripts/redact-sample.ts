// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

/**
 * Turns a real sample digest from `samples/` into a fixture that is safe to commit (ADR 0010).
 *
 * The output is built, not scrubbed: the MIME structure and the HTML template (tags, class and
 * id values, layout attributes) are kept, and everything else is replaced.
 *
 * - Headers: only From, To, Subject, Date, Message-ID and the MIME headers survive, all rewritten
 *   to fake values. DKIM, ARC, Received, Authentication-Results and the rest are dropped.
 * - Text: kept only when it is template text or is a count or a date. Template text is the
 *   text (including alt and title labels) that appears in at least half of the samples, which
 *   you review by hand in samples/template-text.txt: text every digest repeats (a greeting with your name, say) is
 *   not template text, and you delete such lines. Everything else becomes "Text N". Emails become person-N@example.com
 *   and tracking numbers become fake ones that can't be real.
 * - URLs: every link and image source becomes an example.com URL; cid: references are renamed.
 * - Images: replaced with a tiny generated image of the same type.
 * - Comments, scripts and unknown attribute values are dropped.
 *
 * Before it writes anything it checks that nothing it replaced survives in the output, and it
 * prints counts only. Read the fixture by hand before committing it (CONTRIBUTING.md).
 *
 * Usage:
 *   tsx scripts/redact-sample.ts <n|path> <fixture-name> [--samples dir] [--force]
 *       n is a sample's position in the survey (scripts/survey-samples.ts); the fixture is
 *       written to test/fixtures/<fixture-name>.eml
 *   tsx scripts/redact-sample.ts --list-template [--samples dir]
 *       writes the text that most samples share to samples/template-text.txt, for you to
 *       review; fixtures are only written once that file exists
 *   tsx scripts/redact-sample.ts --check [dir]
 *       redacts every sample in memory and reports counts of any that would leak
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  decodeBody,
  loadMessages,
  normalizeType,
  param,
  parseHeaders,
  splitMessage,
  splitMultipart,
} from "./survey-samples.ts";

/** Text found in at least this share of the samples (and at least MIN_TEMPLATE_SAMPLES) is template text. */
export const TEMPLATE_SHARE = 0.5;
export const MIN_TEMPLATE_SAMPLES = 3;

// A tiny valid image of each type, generated once. 8x8, mid gray.
const PLACEHOLDERS: Record<string, Buffer> = {
  "image/jpeg": Buffer.from(
    "/9j/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP//Z",
    "base64",
  ),
  "image/png": Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAAAAADhZOFXAAAADklEQVR4nGOYCQUMlDEAYZMmQW+Xo20AAAAASUVORK5CYII=",
    "base64",
  ),
  "image/gif": Buffer.from(
    "R0lGODdhCAAIAIAAAJmZmQAAACH5BAQAAAAALAAAAAAIAAgAAAIHhI+py+1dAAA7",
    "base64",
  ),
};

export interface RedactStats {
  textKept: number;
  textReplaced: number;
  urls: number;
  emails: number;
  trackingNumbers: number;
  images: number;
  headersDropped: number;
  commentsAndScripts: number;
}

export interface RedactResult {
  eml: string;
  stats: RedactStats;
  /** How many replaced values (words, hosts, addresses, tracking numbers) survive in the output. */
  leaks: number;
  /** Leaked values by kind, for diagnosing (never the values). */
  leakKinds: Record<string, number>;
  /** The leaked values themselves. For tests only: never print these. */
  leakValues: string[];
}

// --- Matching ----------------------------------------------------------------------------

const TRACKING = /\b(?:9[2-5](?:[ ]?\d){18,24}|1Z[0-9A-Z]{16}|[A-Z]{2}\d{9}US)\b/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const WEEKDAYS = "(?:Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)[a-z]*";
const MONTHS = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*";
const DATE_LIKE = new RegExp(
  `^(?:${WEEKDAYS},?\\s+)?(?:${MONTHS}\\.?\\s+\\d{1,2}(?:,?\\s+\\d{4})?|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?)$`,
  "i",
);

const norm = (s: string): string => s.replace(/\s+/g, " ").trim();
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  zwnj: "\u200c",
  zwj: "\u200d",
  shy: "\u00ad",
  hellip: "\u2026",
  mdash: "\u2014",
  ndash: "\u2013",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201c",
  rdquo: "\u201d",
  copy: "\u00a9",
  reg: "\u00ae",
  trade: "\u2122",
};

/** Decodes numeric and common named entities, so text is judged by what it renders as. */
export function decodeEntities(s: string): string {
  return s.replace(
    /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g,
    (all: string, dec?: string, hex?: string, name?: string) => {
      const code = dec !== undefined ? Number(dec) : hex !== undefined ? parseInt(hex, 16) : NaN;
      if (!Number.isNaN(code)) return code <= 0x10ffff ? String.fromCodePoint(code) : all;
      return NAMED_ENTITIES[(name ?? "").toLowerCase()] ?? all;
    },
  );
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Decoded text that renders as nothing: whitespace, zero-width and joiner characters.
const invisible = (s: string): boolean =>
  /^(?:\s|\u00a0|\u00ad|\u034f|[\u200b-\u200f]|\u2060|\ufeff)*$/.test(s);
const noWords = (s: string): boolean => !/[\p{L}\p{N}]/u.test(s);

/** Attributes whose values are layout, not content, and are kept as they are. */
const LAYOUT_ATTRS = new Set(
  "width height align valign bgcolor border bordercolor cellpadding cellspacing colspan rowspan role dir lang target type media rel charset http-equiv color face size hidden tabindex text link alink vlink leftmargin topmargin marginheight marginwidth nowrap scope shape offset".split(
    " ",
  ),
);

// --- HTML --------------------------------------------------------------------------------

const HTML_TOKEN =
  /<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?[a-zA-Z][^>]*>|<![^>]*>|[^<]+|</gi;

/** Normalized text nodes of an HTML document (no scripts, styles or comments). */
export function htmlTextNodes(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(HTML_TOKEN)) {
    const t = m[0];
    if (t.startsWith("<") && t.length > 1) continue; // a tag, comment, script or style
    out.push(norm(decodeEntities(t)));
  }
  return out.filter((t) => t !== "");
}

const plainLines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map(norm)
    .filter((t) => t !== "");

interface MimeNode {
  headers: Map<string, string>;
  type: string;
  encoding: string;
  body: string;
  children: MimeNode[];
}

function parseTree(raw: string): MimeNode {
  const { head, body } = splitMessage(raw);
  const headers = parseHeaders(head);
  const ctype = headers.get("content-type") ?? "text/plain";
  const type = (ctype.split(";")[0] ?? "text/plain").trim().toLowerCase();
  const encoding = (headers.get("content-transfer-encoding") ?? "7bit").trim().toLowerCase();
  const boundary = param(ctype, "boundary");
  const children =
    type.startsWith("multipart/") && boundary ? splitMultipart(body, boundary).map(parseTree) : [];
  return { headers, type, encoding, body, children };
}

function textBodies(node: MimeNode): { html: string[]; plain: string[] } {
  const found = { html: [] as string[], plain: [] as string[] };
  const walk = (n: MimeNode): void => {
    if (n.children.length > 0) n.children.forEach(walk);
    else if (n.type === "text/html") found.html.push(decodeBody(n.body, n.encoding));
    else if (n.type.startsWith("text/")) found.plain.push(decodeBody(n.body, n.encoding));
  };
  walk(node);
  return found;
}

// One attribute of an opening tag: name, then a double-quoted, single-quoted or bare value.
const ATTRIBUTE = /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/** The name and attributes (value undefined when bare) of an opening tag token. */
function tagParts(
  raw: string,
): { name: string; attrs: [string, string | undefined][] } | undefined {
  const m = /^<([a-zA-Z][a-zA-Z0-9:-]*)([\s\S]*?)\/?>$/.exec(raw);
  if (!m) return undefined;
  const attrs = [...(m[2] ?? "").matchAll(ATTRIBUTE)].map((a): [string, string | undefined] => [
    (a[1] ?? "").toLowerCase(),
    a[2] ?? a[3] ?? a[4],
  ]);
  return { name: (m[1] ?? "").toLowerCase(), attrs };
}

/**
 * Normalized `alt` and `title` values of real tags: labels like "Mailpiece Image" are template
 * text too. Comments, scripts and styles are skipped; quoted and bare values both count.
 */
export function htmlLabels(html: string): string[] {
  const labels: string[] = [];
  for (const m of html.matchAll(HTML_TOKEN)) {
    const token = m[0];
    if (m[1] !== undefined || !/^<[a-zA-Z]/.test(token)) continue; // script, style, comment, text
    for (const [name, value] of tagParts(token)?.attrs ?? []) {
      if ((name === "alt" || name === "title") && value !== undefined) {
        const label = norm(decodeEntities(value));
        if (label !== "") labels.push(label);
      }
    }
  }
  return labels;
}

/** Normalized text in one message, for counting which text is template text. */
export function textKeys(raw: string): Set<string> {
  const { html, plain } = textBodies(parseTree(raw));
  return new Set([
    ...html.flatMap(htmlTextNodes),
    ...html.flatMap(htmlLabels),
    ...plain.flatMap(plainLines),
  ]);
}

const WORD = /[\p{L}\p{N}]{5,}/gu;

/** Words in one message's class and id values, styles and CSS: the template's own vocabulary. */
function structureWords(raw: string): Set<string> {
  const words = new Set<string>();
  const add = (text: string): void => {
    for (const w of text.match(WORD) ?? []) words.add(w.toLowerCase());
  };
  for (const html of textBodies(parseTree(raw)).html) {
    for (const m of html.matchAll(/\s(?:class|id|style)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      add(m[1] ?? m[2] ?? "");
    }
    for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) {
      add((m[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, ""));
    }
  }
  return words;
}

/**
 * Words that class and id values and CSS share across several messages. A replaced word that
 * is one of these (a URL path segment like "envelope" that is also a class name) is not a
 * survivor; one that only a single message's class or style carries is.
 */
export function structureWordsFrom(messages: string[]): Set<string> {
  const counts = new Map<string, number>();
  for (const raw of messages)
    for (const w of structureWords(raw)) counts.set(w, (counts.get(w) ?? 0) + 1);
  return new Set(
    [...counts]
      .filter(([, n]) => n >= Math.min(MIN_TEMPLATE_SAMPLES, messages.length))
      .map(([w]) => w),
  );
}

/** Text that appears in at least half of the messages: the template, not the mail. */
export function templateTextFrom(messages: string[]): Set<string> {
  const counts = new Map<string, number>();
  for (const raw of messages)
    for (const k of textKeys(raw)) counts.set(k, (counts.get(k) ?? 0) + 1);
  const need = Math.max(MIN_TEMPLATE_SAMPLES, Math.ceil(TEMPLATE_SHARE * messages.length));
  return new Set([...counts].filter(([, n]) => n >= need).map(([k]) => k));
}

// --- Encoding ----------------------------------------------------------------------------

export function qpEncode(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      let out = "";
      let row = "";
      const bytes = Buffer.from(line, "utf8");
      for (const [i, b] of bytes.entries()) {
        const edgeSpace = (b === 0x20 || b === 0x09) && i === bytes.length - 1;
        const chunk =
          (b >= 33 && b <= 126 && b !== 61) || ((b === 0x20 || b === 0x09) && !edgeSpace)
            ? String.fromCharCode(b)
            : `=${b.toString(16).toUpperCase().padStart(2, "0")}`;
        if (row.length + chunk.length > 75) {
          out += `${row}=\r\n`;
          row = "";
        }
        row += chunk;
      }
      return out + row;
    })
    .join("\r\n");
}

export const base64Lines = (data: Buffer): string =>
  (data.toString("base64").match(/.{1,76}/g) ?? []).join("\r\n");

// --- Redaction ---------------------------------------------------------------------------

class Redactor {
  readonly stats: RedactStats = {
    textKept: 0,
    textReplaced: 0,
    urls: 0,
    emails: 0,
    trackingNumbers: 0,
    images: 0,
    headersDropped: 0,
    commentsAndScripts: 0,
  };
  /** Values that were replaced and must not appear in the output. */
  readonly secrets = new Map<string, string>();
  /** Everything emitted, before transfer encoding, for the survivor check. */
  readonly emitted: string[] = [];
  private readonly texts = new Map<string, string>();
  private readonly urls = new Map<string, string>();
  private readonly emails = new Map<string, string>();
  private readonly tracking = new Map<string, string>();
  private readonly cids = new Map<string, string>();
  private readonly idents = new Map<string, string>();
  private boundaries = 0;
  private files = 0;
  private readonly templateWords: Set<string>;
  private readonly templateLower: string;

  constructor(
    private readonly template: ReadonlySet<string>,
    private readonly structure: ReadonlySet<string>,
    readonly name: string,
  ) {
    this.templateLower = [...template].join("\n").toLowerCase();
    this.templateWords = new Set(
      [...template].flatMap((t) => t.toLowerCase().match(/[\p{L}\p{N}]{5,}/gu) ?? []),
    );
  }

  // Values ------------------------------------------------------------------------------

  secret(value: string, kind = "word"): void {
    const v = value.trim().toLowerCase();
    if (
      v.length >= 5 &&
      !this.templateWords.has(v) &&
      !this.structure.has(v) &&
      !this.templateLower.includes(v)
    ) {
      this.secrets.set(v, kind);
    }
  }

  private fakeEmail(addr: string): string {
    this.secret(addr, "email");
    let fake = this.emails.get(addr.toLowerCase());
    if (fake === undefined) {
      fake = `person-${String(this.emails.size + 1)}@example.com`;
      this.emails.set(addr.toLowerCase(), fake);
      this.stats.emails++;
    }
    return fake;
  }

  private fakeTracking(value: string): string {
    const digits = value.replace(/\s/g, "");
    this.secret(digits, "tracking");
    let fake = this.tracking.get(digits);
    if (fake === undefined) {
      const n = String(this.tracking.size + 1).padStart(2, "0");
      let core: string;
      if (digits.startsWith("1Z")) core = `1Z${"0".repeat(14)}${n}`;
      else if (/^[A-Z]{2}\d{9}US$/.test(digits)) core = `EZ0000000${n}US`.slice(0, 13);
      else core = `94${"0".repeat(Math.max(0, digits.length - 4))}${n}`.slice(0, digits.length);
      this.tracking.set(digits, core);
      fake = core;
      this.stats.trackingNumbers++;
    }
    // Put the fake back into the original's spacing.
    let i = 0;
    return value.replace(/\S/g, () => fake[i++] ?? "0");
  }

  private fakeUrl(url: string): string {
    this.stats.urls++;
    try {
      const u = new URL(url, "https://base.invalid");
      if (u.host !== "base.invalid") this.secret(u.host, "url host");
      for (const seg of u.pathname.split("/")) this.secret(seg, "url path");
      for (const [key, value] of u.searchParams) {
        this.secret(key, "url query");
        this.secret(value, "url query");
      }
      this.secret(u.hash.slice(1), "url fragment");
    } catch {
      this.secret(url, "url");
    }
    const tracked = [...url.matchAll(TRACKING)];
    if (tracked.length > 0) {
      return `https://example.com/track?n=${tracked.map((t) => this.fakeTracking(t[0])).join(",")}`;
    }
    let fake = this.urls.get(url);
    if (fake === undefined) {
      fake = `https://example.com/link/${String(this.urls.size + 1)}`;
      this.urls.set(url, fake);
    }
    return fake;
  }

  private fakeCid(cid: string): string {
    let fake = this.cids.get(cid);
    if (fake === undefined) {
      fake = `image-${String(this.cids.size + 1)}@example.com`;
      this.cids.set(cid, fake);
    }
    return fake;
  }

  // Text --------------------------------------------------------------------------------

  /** `piece` is decoded text. */
  private keepable(piece: string): boolean {
    const k = norm(piece);
    return (
      k === "" ||
      invisible(piece) ||
      noWords(k) ||
      /^\d{1,3}$/.test(k) ||
      DATE_LIKE.test(k) ||
      this.template.has(k)
    );
  }

  /** Replaces text that isn't template text, keeping its surrounding whitespace. */
  text(raw: string): string {
    const decoded = decodeEntities(raw);
    if (this.keepable(decoded)) {
      this.stats.textKept++;
      return raw;
    }
    const pattern = new RegExp(`${TRACKING.source}|${EMAIL.source}`, "g");
    let out = "";
    let last = 0;
    const piece = (s: string): string => {
      if (this.keepable(s)) return escapeHtml(s);
      for (const w of s.match(/[\p{L}\p{N}]{5,}/gu) ?? []) {
        if (!/^(https?|mailto)$/i.test(w)) this.secret(w);
      }
      let id = this.texts.get(norm(s));
      if (id === undefined) {
        id = `Text ${String(this.texts.size + 1)}`;
        this.texts.set(norm(s), id);
      }
      this.stats.textReplaced++;
      return `${/^\s/.test(s) ? " " : ""}${id}${/\s$/.test(s) ? " " : ""}`;
    };
    for (const m of decoded.matchAll(pattern)) {
      out += piece(decoded.slice(last, m.index));
      out += m[0].includes("@") ? this.fakeEmail(m[0]) : this.fakeTracking(m[0]);
      last = m.index + m[0].length;
    }
    return out + piece(decoded.slice(last));
  }

  // HTML --------------------------------------------------------------------------------

  private safeValue(v: string): boolean {
    return v.length <= 60 && !/@|https?:|\d{5,}/i.test(v);
  }

  private ident(v: string): string {
    return v
      .split(/(\s+)/)
      .map((w) => {
        if (w === "" || /^\s+$/.test(w)) return w;
        const identifierLike =
          /\d{5,}/.test(w) || (/^[A-Za-z0-9]{8,}$/.test(w) && /\d/.test(w) && /[A-Za-z]/.test(w));
        if (!identifierLike && this.safeValue(w)) return w;
        this.secret(w, "identifier");
        let id = this.idents.get(w);
        if (id === undefined) {
          id = `x-${String(this.idents.size + 1)}`;
          this.idents.set(w, id);
        }
        return id;
      })
      .join("");
  }

  private css(css: string): string {
    return css
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/@import[^;]*;?/gi, () => {
        this.stats.urls++;
        return "";
      })
      .replace(/url\(\s*(["']?)(.*?)\1\s*\)/gi, (_, _q: string, u: string) =>
        u.toLowerCase().startsWith("cid:")
          ? `url(cid:${this.fakeCid(u.slice(4))})`
          : `url(${this.fakeUrl(u)})`,
      )
      .replace(/content\s*:\s*(["']).*?\1/gi, 'content:""');
  }

  private url(v: string): string {
    const t = v.trim();
    if (t === "") return v;
    if (t.startsWith("#")) return `#${this.ident(t.slice(1))}`;
    if (/^cid:/i.test(t)) return `cid:${this.fakeCid(t.slice(4))}`;
    if (/^mailto:/i.test(t)) return `mailto:${this.fakeEmail(t.slice(7).split("?")[0] ?? "")}`;
    if (/^tel:/i.test(t)) {
      this.secret(t.slice(4), "phone");
      return "tel:+15555550100";
    }
    if (/^data:/i.test(t)) return "data:,";
    return this.fakeUrl(t);
  }

  private attr(tag: string, name: string, value: string): string {
    if (/^(href|src|background|action|poster|cite|longdesc)$/.test(name)) return this.url(value);
    if (name === "srcset") return this.fakeUrl(value);
    if (/^(alt|title|aria-label|placeholder|summary)$/.test(name)) return this.text(value);
    if (name === "style") return this.css(value);
    if (/^(class|id|name|for|headers|aria-labelledby)$/.test(name)) return this.ident(value);
    if (name === "content" && tag === "meta") {
      return /^(width=|text\/html|light|dark|telephone=no|yes|no|ie=)/i.test(value) &&
        this.safeValue(value)
        ? value
        : "x";
    }
    if (LAYOUT_ATTRS.has(name)) {
      return this.safeValue(value) ? value : "x";
    }
    return "x";
  }

  private tag(raw: string): string {
    const closing = /^<\/([a-zA-Z][a-zA-Z0-9:-]*)/.exec(raw);
    if (closing) return `</${(closing[1] ?? "").toLowerCase()}>`;
    const parts = tagParts(raw);
    if (!parts) return raw;
    const attrs = parts.attrs.map(([an, v]) =>
      v === undefined ? an : `${an}="${this.attr(parts.name, an, v).replace(/"/g, "&quot;")}"`,
    );
    return `<${[parts.name, ...attrs].join(" ")}${/\/>$/.test(raw) ? "/" : ""}>`;
  }

  html(html: string): string {
    return html.replace(HTML_TOKEN, (t, captured: string | undefined) => {
      const special = captured?.toLowerCase();
      if (t.startsWith("<!--") || special === "script") {
        this.stats.commentsAndScripts++;
        return "";
      }
      if (special === "style") {
        const m = /^(<style\b[^>]*>)([\s\S]*)(<\/style\s*>)$/i.exec(t);
        return m ? `${this.tag(m[1] ?? "")}${this.css(m[2] ?? "")}</style>` : "";
      }
      if (t.startsWith("<!")) return t;
      if (t.startsWith("<") && t.length > 1) return this.tag(t);
      return this.text(t);
    });
  }

  plain(text: string): string {
    return text
      .split(/\r?\n/)
      .map((line) => {
        const lead = /^\s*/.exec(line)?.[0] ?? "";
        return this.keepable(line) ? line : lead + this.text(line.slice(lead.length));
      })
      .join("\r\n");
  }

  // MIME --------------------------------------------------------------------------------

  private encodeText(text: string, original: string): { encoding: string; body: string } {
    this.emitted.push(text);
    const ascii = !/[^\t\n\r\x20-\x7e]/.test(text);
    if (original === "base64") return { encoding: "base64", body: base64Lines(Buffer.from(text)) };
    if (original === "quoted-printable" || !ascii) {
      return { encoding: "quoted-printable", body: qpEncode(text) };
    }
    return { encoding: "7bit", body: text.replace(/\r?\n/g, "\r\n") };
  }

  node(n: MimeNode): string {
    const lines: string[] = [];
    let body: string;
    if (n.children.length > 0) {
      const boundary = `=_fixture_${String(++this.boundaries)}`;
      lines.push(`Content-Type: ${normalizeMultipart(n.type)}; boundary="${boundary}"`);
      body = `--${boundary}\r\n${n.children.map((c) => this.node(c)).join(`\r\n--${boundary}\r\n`)}\r\n--${boundary}--\r\n`;
    } else if (n.type.startsWith("text/")) {
      const decoded = decodeBody(n.body, n.encoding);
      const type = n.type === "text/html" ? "text/html" : "text/plain";
      const out = type === "text/html" ? this.html(decoded) : this.plain(decoded);
      const { encoding, body: encoded } = this.encodeText(out, n.encoding);
      lines.push(`Content-Type: ${type}; charset="utf-8"`);
      lines.push(`Content-Transfer-Encoding: ${encoding}`);
      body = encoded;
    } else {
      const type = normalizeType(n.type);
      const image =
        PLACEHOLDERS[type] ?? (type.startsWith("image/") ? PLACEHOLDERS["image/png"] : undefined);
      this.stats.images += image ? 1 : 0;
      const data = image ?? Buffer.alloc(16);
      const outType = PLACEHOLDERS[type] ? type : image ? "image/png" : "application/octet-stream";
      const ext = outType.startsWith("image/") ? outType.slice(6).replace("jpeg", "jpg") : "bin";
      const cid = /<([^>]*)>/.exec(n.headers.get("content-id") ?? "")?.[1];
      const file = `file-${String(++this.files)}.${ext}`;
      lines.push(`Content-Type: ${outType}; name="${file}"`);
      lines.push("Content-Transfer-Encoding: base64");
      if (cid !== undefined) lines.push(`Content-ID: <${this.fakeCid(cid)}>`);
      const disposition = /^\s*(inline|attachment)/i.exec(
        n.headers.get("content-disposition") ?? "",
      )?.[1];
      if (disposition)
        lines.push(`Content-Disposition: ${disposition.toLowerCase()}; filename="${file}"`);
      body = base64Lines(data);
      this.stats.headersDropped += Math.max(0, n.headers.size - 4);
    }
    return `${lines.join("\r\n")}\r\n\r\n${body}`;
  }
}

function normalizeMultipart(type: string): string {
  const t = normalizeType(type);
  return t.startsWith("multipart/") && t !== "multipart/other" ? t : "multipart/mixed";
}

const SAFE_DATE =
  /^[A-Za-z]{3}, \d{1,2} [A-Za-z]{3} \d{4} \d\d:\d\d:\d\d [+-]\d{4}(?: \([A-Za-z]+\))?$/;

export function redactMessage(
  raw: string,
  options: { template: ReadonlySet<string>; structure?: ReadonlySet<string>; name: string },
): RedactResult {
  const root = parseTree(raw);
  const r = new Redactor(options.template, options.structure ?? new Set(), options.name);

  const date = root.headers.get("date") ?? "";
  const time = Date.parse(date);
  const subject = Number.isNaN(time)
    ? "Daily Digest"
    : `Daily Digest for ${new Date(time).toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric", timeZone: "UTC" })}`;
  const top = [
    "From: Daily Digest <digest@example.com>",
    "To: recipient@example.com",
    `Subject: ${subject}`,
    `Date: ${SAFE_DATE.test(date) ? date : "Mon, 1 Jan 2026 07:00:00 +0000"}`,
    `Message-ID: <${options.name}@example.com>`,
    "MIME-Version: 1.0",
  ];
  r.stats.headersDropped += [...root.headers.keys()].filter(
    (k) => !["content-type", "content-transfer-encoding", "mime-version"].includes(k),
  ).length;
  // Who the message is from and to, and its id. Words that the fake headers reuse don't count.
  const fakeHeaders = top.join(" ").toLowerCase();
  for (const h of ["from", "to", "message-id"]) {
    for (const word of root.headers.get(h)?.match(/[\p{L}\p{N}.@_-]{5,}/gu) ?? []) {
      if (!fakeHeaders.includes(word.toLowerCase())) r.secret(word, "header");
    }
  }
  const eml = `${top.join("\r\n")}\r\n${r.node(root)}`;
  // Everything in the output except tag and attribute names: text, attribute values (class,
  // id and style included) and CSS.
  const content = (html: string): string =>
    html.replace(/<[^>]*>/g, (tag) => [...tag.matchAll(/="([^"]*)"/g)].map((m) => m[1]).join(" "));
  const haystack = `${top.join("\n")}\n${r.emitted.map(content).join("\n")}`.toLowerCase();
  const leakKinds: Record<string, number> = {};
  for (const [value, kind] of r.secrets) {
    if (haystack.includes(value)) leakKinds[kind] = (leakKinds[kind] ?? 0) + 1;
  }
  const leakValues = [...r.secrets.keys()].filter((v) => haystack.includes(v));
  const leaks = leakValues.length;
  return { eml, stats: r.stats, leaks, leakKinds, leakValues };
}

// --- CLI ---------------------------------------------------------------------------------

function formatStats(s: RedactStats): string {
  return [
    `text kept ${String(s.textKept)}, replaced ${String(s.textReplaced)}`,
    `urls ${String(s.urls)}`,
    `emails ${String(s.emails)}`,
    `tracking numbers ${String(s.trackingNumbers)}`,
    `images ${String(s.images)}`,
    `headers dropped ${String(s.headersDropped)}`,
    `comments and scripts dropped ${String(s.commentsAndScripts)}`,
  ].join("; ");
}

/** The template text the maintainer reviewed, or undefined (after saying why) if there is none. */
function reviewedTemplate(dir: string): Set<string> | undefined {
  const path = join(dir, "template-text.txt");
  if (!existsSync(path)) {
    console.error(
      `No ${path}. Run with --list-template, review the file (delete any line that is not template text), then try again.`,
    );
    return undefined;
  }
  return new Set(
    readFileSync(path, "utf8")
      .split("\n")
      .filter((l) => l !== ""),
  );
}

function main(argv: string[]): number {
  const args = argv.filter((a) => !a.startsWith("--"));
  const flag = (f: string): boolean => argv.includes(f);
  const dirIndex = argv.indexOf("--samples");
  const dir = dirIndex >= 0 ? (argv[dirIndex + 1] ?? "samples") : "samples";

  if (flag("--list-template")) {
    const candidates = [...templateTextFrom(loadMessages(dir))].sort();
    const path = join(dir, "template-text.txt");
    if (!existsSync(path)) {
      writeFileSync(path, `${candidates.join("\n")}\n`);
      console.log(
        `Wrote ${String(candidates.length)} lines to ${path}. Review it: delete any line that is not template text.`,
      );
      return 0;
    }
    // The reviewed file is never overwritten: lines it doesn't have yet go in a separate file.
    const reviewed = new Set(readFileSync(path, "utf8").split("\n"));
    const fresh = candidates.filter((c) => !reviewed.has(c));
    const freshPath = join(dir, "template-text.new.txt");
    writeFileSync(freshPath, fresh.length === 0 ? "" : `${fresh.join("\n")}\n`);
    console.log(
      `${path} exists and was left alone. ${String(fresh.length)} candidate lines it doesn't have are in ${freshPath}: review them, and add the ones that are template text to ${path}.`,
    );
    return 0;
  }

  if (flag("--check")) {
    const checkDir = args[0] ?? dir;
    const messages = loadMessages(checkDir);
    const template = reviewedTemplate(checkDir);
    if (template === undefined) return 1;
    const structure = structureWordsFrom(messages);
    let leaky = 0;
    let leaks = 0;
    const kinds: Record<string, number> = {};
    for (const raw of messages) {
      const res = redactMessage(raw, { template, structure, name: "check" });
      if (res.leaks > 0) leaky++;
      leaks += res.leaks;
      for (const [k, n] of Object.entries(res.leakKinds)) kinds[k] = (kinds[k] ?? 0) + n;
    }
    console.log(
      `Checked ${String(messages.length)} samples: ${String(leaky)} would leak (${String(leaks)} values; by kind: ${JSON.stringify(kinds)}); template text lines: ${String(template.size)}`,
    );
    return leaky === 0 ? 0 : 1;
  }

  const [which, name] = args;
  if (which === undefined || name === undefined || !/^[a-z0-9-]+$/.test(name)) {
    console.error("Usage: tsx scripts/redact-sample.ts <n|path> <fixture-name> [--samples dir]");
    return 2;
  }
  const messages = loadMessages(dir);
  const index = /^n?(\d+)$/.exec(which)?.[1];
  const raw =
    index !== undefined ? messages[Number(index) - 1] : readFileSync(which, { encoding: "latin1" });
  if (raw === undefined) {
    console.error(`No sample ${which} (found ${String(messages.length)}).`);
    return 2;
  }
  const template = reviewedTemplate(dir);
  if (template === undefined) return 1;
  const result = redactMessage(raw, {
    template,
    structure: structureWordsFrom(messages),
    name,
  });
  if (result.leaks > 0) {
    console.error(
      `Refusing to write: ${String(result.leaks)} replaced values survive in the output.`,
    );
    return 1;
  }
  const out = join("test", "fixtures", `${name}.eml`);
  if (existsSync(out) && !flag("--force")) {
    console.error(`${out} exists; pass --force to overwrite.`);
    return 1;
  }
  mkdirSync(join("test", "fixtures"), { recursive: true });
  writeFileSync(out, result.eml);
  console.log(`Wrote ${out}: ${formatStats(result.stats)}. Read it by hand before committing.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
