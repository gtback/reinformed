// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  casesOf,
  factsFor,
  htmlTokens,
  splitMbox,
  surveyDir,
} from "../../scripts/survey-samples.ts";

// Obviously fake tokens that must never reach the output.
const SECRETS = [
  "Zelda Zebra",
  "zelda@example.com",
  "9400 1000 0000 0000 0000 00",
  "Subject Secret",
];

function eml(opts: { date: string; images: number; extra?: string }): string {
  const imgs = Array.from(
    { length: opts.images },
    (_, i) =>
      `--rel\r\nContent-Type: image/jpeg\r\nContent-Transfer-Encoding: base64\r\nContent-ID: <img${String(i)}>\r\n\r\nAAAA\r\n`,
  ).join("");
  const html = `<html><body><table class="mail-wrap" id="main"><tr><td class="piece" align="center">Zelda Zebra</td></tr></table>${opts.extra ?? ""}</body></html>`;
  return [
    "From: zelda@example.com",
    "Subject: Subject Secret",
    `Date: ${opts.date}`,
    "MIME-Version: 1.0",
    'Content-Type: multipart/alternative; boundary="alt"',
    "",
    "--alt",
    "Content-Type: text/plain",
    "Content-Transfer-Encoding: 7bit",
    "",
    "Tracking 9400 1000 0000 0000 0000 00",
    "--alt",
    'Content-Type: multipart/related; boundary="rel"',
    "",
    "--rel",
    "Content-Type: text/html",
    "Content-Transfer-Encoding: quoted-printable",
    "",
    html.replace(/=/g, "=3D"),
    imgs + "--rel--",
    "--alt--",
    "",
  ].join("\r\n");
}

describe("survey-samples", () => {
  const dir = mkdtempSync(join(tmpdir(), "survey-"));
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads MIME shape, images, date and tokens", () => {
    const f = factsFor(eml({ date: "Mon, 11 May 2026 07:00:00 +0000", images: 3 }));
    expect(f.shape).toBe(
      "multipart/alternative[text/plain(7bit),multipart/related[text/html(quoted-printable)]]",
    );
    expect(f.cidImages).toBe(3);
    expect(f.date).toBe("2026-05-11");
    expect(f.tokens).toContain("class=piece");
    expect(f.tokens).toContain("<td align class>");
    expect(f.words.packages).toBe(true);
  });

  it("extracts class and id values but not text", () => {
    const t = htmlTokens('<p class="a b" id="c">Secret words</p>');
    expect([...t].sort()).toEqual(["<p class id>", "<p>", "class=a", "class=b", "id=c"]);
  });

  it("proposes fixture cases", () => {
    const none = factsFor(eml({ date: "Mon, 11 May 2026 07:00:00 +0000", images: 0 }));
    expect(casesOf(none)).toContain("packages only");
    const many = factsFor(eml({ date: "Mon, 11 May 2026 07:00:00 +0000", images: 12 }));
    expect(casesOf(many)).toContain("10+ pieces");
  });

  it("splits an mbox", () => {
    expect(
      splitMbox("From a@b Mon\nSubject: 1\n\nx\nFrom a@b Tue\nSubject: 2\n\ny\n"),
    ).toHaveLength(2);
  });

  it("prints structure only: no input token survives", () => {
    for (let i = 0; i < 4; i++) {
      writeFileSync(
        join(dir, `${SECRETS[3] ?? ""} ${String(i)}.eml`),
        eml({ date: `Mon, ${String(11 + i)} May 2026 07:00:00 +0000`, images: i }),
        "latin1",
      );
    }
    const out = surveyDir(dir);
    expect(out).toContain("Samples: 4; variants: 1");
    expect(out).toContain("2026-05-11 to 2026-05-14");
    expect(out).toContain("class=piece");
    for (const secret of SECRETS) expect(out).not.toContain(secret);
    expect(out).not.toContain("survey-");
  });
});
