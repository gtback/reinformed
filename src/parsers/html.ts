// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

/**
 * Minimal HTML reading for the parsers: find an element by id and read its text and
 * attributes. No DOM (the parsers must run anywhere, ADR 0004). It reads only what the
 * allowlist names; it never builds output from the markup it passes over.
 */

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeEntities(s: string): string {
  return s.replace(
    /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g,
    (all: string, dec?: string, hex?: string, name?: string) => {
      const code = dec !== undefined ? Number(dec) : hex !== undefined ? parseInt(hex, 16) : NaN;
      if (!Number.isNaN(code)) return code <= 0x10ffff ? String.fromCodePoint(code) : all;
      return NAMED[(name ?? "").toLowerCase()] ?? all;
    },
  );
}

export interface Element {
  tag: string;
  /** The opening tag, for reading attributes. */
  open: string;
  inner: string;
  /** Index of the opening tag in the source, and just past the closing tag. */
  start: number;
  end: number;
}

const idPattern = (id: string): RegExp =>
  new RegExp(
    `<([a-zA-Z][a-zA-Z0-9]*)\\b[^>]*?\\sid\\s*=\\s*(["'])${escapeRegExp(id)}\\2[^>]*>`,
    "g",
  );

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Elements that never have a closing tag, so there is nothing to look for. */
const VOID = new Set(
  "area base br col embed hr img input link meta param source track wbr".split(" "),
);

/** The element at a given opening tag, closed by matching tags of the same name. */
function elementAt(html: string, tag: string, start: number, open: string): Element {
  if (VOID.has(tag)) return { tag, open, inner: "", start, end: start + open.length };
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = start + open.length;
  let depth = 1;
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    depth += m[1] ? -1 : /\/>$/.test(m[0]) ? 0 : 1;
    if (depth === 0) {
      return {
        tag,
        open,
        inner: html.slice(start + open.length, m.index),
        start,
        end: m.index + m[0].length,
      };
    }
  }
  // Unclosed: take the rest, so a truncated message still reads.
  return { tag, open, inner: html.slice(start + open.length), start, end: html.length };
}

/** Every element carrying this id, in document order (ids repeat in some templates). */
export function elementsById(html: string, id: string): Element[] {
  const found: Element[] = [];
  for (const m of html.matchAll(idPattern(id))) {
    found.push(elementAt(html, (m[1] ?? "").toLowerCase(), m.index, m[0]));
  }
  return found;
}

export function elementById(html: string, id: string): Element | undefined {
  return elementsById(html, id)[0];
}

export function attr(open: string, name: string): string | undefined {
  const m = new RegExp(`\\s${escapeRegExp(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(open);
  const value = m?.[1] ?? m?.[2];
  return value === undefined ? undefined : decodeEntities(value);
}

/** Visible text of a fragment: tags, styles and scripts removed, entities decoded. */
export function textOf(fragment: string): string {
  return decodeEntities(
    fragment
      .replace(/<(style|script)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

/** Opening tags of a fragment that carry a class (any of the space-separated names). */
export function countClass(html: string, className: string): number {
  const re = new RegExp(
    `\\sclass\\s*=\\s*(["'])(?:[^"']*\\s)?${escapeRegExp(className)}(?:\\s[^"']*)?\\1`,
    "g",
  );
  return [...html.matchAll(re)].length;
}
