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
  printable,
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

function eml(opts: {
  date: string;
  images: number;
  extra?: string;
  unreferenced?: number;
  type?: string;
}): string {
  const imgs = Array.from(
    { length: opts.images },
    (_, i) =>
      `--rel\r\nContent-Type: image/jpeg\r\nContent-Transfer-Encoding: base64\r\nContent-ID: <img${String(i)}>\r\n\r\nAAAA\r\n`,
  ).join("");
  const unused = Array.from(
    { length: opts.unreferenced ?? 0 },
    (_, i) =>
      `--rel\r\nContent-Type: image/jpeg\r\nContent-Transfer-Encoding: base64\r\nContent-ID: <unused${String(i)}>\r\n\r\nAAAA\r\n`,
  ).join("");
  const scans = Array.from(
    { length: opts.images },
    (_, i) => `<img src="cid:img${String(i)}">`,
  ).join("");
  const html = `<html><body><table class="mail-wrap" id="main"><tr><td class="piece" align="center">Zelda Zebra</td></tr></table>${scans}${opts.extra ?? ""}</body></html>`;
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
    `Content-Type: ${opts.type ?? "text/html"}`,
    "Content-Transfer-Encoding: quoted-printable",
    "",
    html.replace(/=/g, "=3D"),
    imgs + unused + "--rel--",
    "--alt--",
    "An epilogue, which is not a part.",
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

  it("ignores the epilogue and unreferenced images", () => {
    const f = factsFor(
      eml({ date: "Mon, 11 May 2026 07:00:00 +0000", images: 2, unreferenced: 9 }),
    );
    expect(f.cidImages).toBe(2);
    expect(f.shape).not.toContain("text/plain(7bit)]");
    expect(casesOf(f)).not.toContain("10+ pieces");
  });

  it("maps unknown content types to a fixed category", () => {
    const f = factsFor(
      eml({
        date: "Mon, 11 May 2026 07:00:00 +0000",
        images: 1,
        type: "application/x-zelda-zebra",
      }),
    );
    expect(f.shape).toContain("application/other(quoted-printable)");
    expect(f.shape).not.toContain("zelda");
  });

  it("never prints identifier-like tokens, even when shared", () => {
    expect(printable("id=8888888888888888888888")).toBe(false);
    expect(printable("id=Pkg8888abcd12")).toBe(false);
    expect(printable("id=awaiting_section")).toBe(true);
    expect(printable("class=expected_1-2_days")).toBe(true);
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
        eml({
          date: `Mon, ${String(11 + i)} May 2026 07:00:00 +0000`,
          images: i + 1,
          extra: '<div id="8888888888888888888888" class="Pkg8888abcd12"></div>',
        }),
        "latin1",
      );
    }
    const out = surveyDir(dir);
    expect(out).toContain("Samples: 4; variants: 1");
    expect(out).toContain("2026-05-11 to 2026-05-14");
    expect(out).toContain("class=piece");
    for (const secret of [...SECRETS, "8888888888888888888888", "Pkg8888abcd12"])
      expect(out).not.toContain(secret);
    expect(out).not.toContain("survey-");
  });
});
