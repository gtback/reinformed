// SPDX-FileCopyrightText: 2026 Greg Back <git@gregback.net>
// SPDX-License-Identifier: MIT

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  decodeEntities,
  htmlLabels,
  redactMessage,
  structureWordsFrom,
  templateTextFrom,
} from "../../scripts/redact-sample.ts";
import { scanText } from "../../scripts/check-sensitive.ts";
import { factsFor, parseMime, splitMessage, type Part } from "../../scripts/survey-samples.ts";

// Obviously fake values, built at run time where they would trip the tracking-number check.
const TRACKING = ["9400", "1118", "9922", "3344", "5566", "77"].join("");
// A long digit run used as an id, built at run time like the tracking number.
const LONG_ID = ["9400", "0000", "0000", "0000", "0000", "99"].join("");
const NAME = "Zelda Zebra";
const SENDER = "Quagga Savings Bank";
const STREET = "742 Evergreen Terrace";
const IMAGE_MARKER = "ZEBRAIMAGEBYTES";

// Every one of these is "input" that must not survive. Lowercase.
const TOKENS = [
  NAME,
  SENDER,
  STREET,
  TRACKING,
  "zelda@zebra-corp.test",
  "owner@quagga-mail.test",
  "zebra-corp.test",
  "quagga-mail.test",
  "abc123secret",
  "secretparam",
  "secret subject",
  "secret comment",
  "203.0.113.9",
  "dkim-secret-signature",
  "orig-image-1",
  IMAGE_MARKER,
  "+15551234567",
].map((t) => t.toLowerCase());

const IMG = (marker: string): string =>
  Buffer.from(`\xff\xd8\xff${marker}`, "latin1").toString("base64");

function sample(extra = ""): string {
  const html = [
    '<html><head><title>Secret Title</title><meta name="viewport" content="width=device-width">',
    '<meta name="author" content="Zelda Zebra">',
    "<style>.piece { color: #333 } .x { background: url(https://fonts.zebra-corp.test/f.png) }</style>",
    "<script>var secret = 'Zelda Zebra';</script></head>",
    '<body class="custom-doc"><!-- Secret Comment -->',
    '<table id="main" align="center"><tr><td class="greeting">Your Daily Digest</td>',
    '<td class="date">Monday, May 11</td><td id="bg-total-mailpieces">3</td></tr>',
    `<tr><td class="sender">${SENDER}</td><td>${NAME} at ${STREET}</td></tr>`,
    '<tr><td><img src="cid:orig-image-1@zebra-corp.test" alt="Letter from Quagga Savings Bank" title="Zelda Zebra">',
    '<img src="cid:orig-image-2@zebra-corp.test"><img src="https://pixel.zebra-corp.test/p.gif" width="1" height="1"></td></tr>',
    `<tr><td class="tracking-number">${TRACKING}</td><td><a href="https://mail.zebra-corp.test/r/abc?u=secretparam&t=${TRACKING}">Track</a></td></tr>`,
    `<tr><td><a href="https://mail.zebra-corp.test/dash" data-name="Zelda Zebra" id="${LONG_ID}" class="Pkg8888abcd12 piece">View Dashboard</a></td></tr>`,
    '<tr><td><a href="mailto:owner@quagga-mail.test">Email</a> <a href="tel:+15551234567">Call</a></td></tr>',
    `</table>${extra}</body></html>`,
  ].join("\r\n");
  const plain = `Your Daily Digest\r\n${SENDER}\r\n${NAME} ${TRACKING}\r\nhttps://mail.zebra-corp.test/dash\r\n`;
  const qp = (s: string): string => s.replace(/=/g, "=3D");
  return [
    "Received: from mx.zebra-corp.test (mx.zebra-corp.test [203.0.113.9]) by quagga-mail.test",
    "DKIM-Signature: v=1; a=rsa-sha256; d=zebra-corp.test; s=dkim-secret-signature; b=AAAA",
    "ARC-Seal: i=1; a=rsa-sha256; d=quagga-mail.test",
    "Authentication-Results: quagga-mail.test; dkim=pass header.d=zebra-corp.test",
    "From: Zelda Zebra <zelda@zebra-corp.test>",
    "To: owner@quagga-mail.test",
    "Subject: Secret Subject for Mon, 5/11",
    "Date: Mon, 11 May 2026 07:00:00 +0000",
    "Message-ID: <abc123secret@mx.zebra-corp.test>",
    "MIME-Version: 1.0",
    'Content-Type: multipart/related; boundary="rel"',
    "",
    "--rel",
    'Content-Type: multipart/alternative; boundary="alt"',
    "",
    "--alt",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: quoted-printable",
    "",
    qp(plain),
    "--alt",
    "Content-Type: text/html; charset=utf-8",
    "Content-Transfer-Encoding: quoted-printable",
    "",
    qp(html),
    "--alt--",
    "--rel",
    "Content-Type: image/jpeg",
    "Content-Transfer-Encoding: base64",
    "Content-ID: <orig-image-1@zebra-corp.test>",
    "Content-Disposition: inline; filename=zelda-scan.jpg",
    "",
    IMG(IMAGE_MARKER),
    "--rel",
    "Content-Type: image/png",
    "Content-Transfer-Encoding: base64",
    "Content-ID: <orig-image-2@zebra-corp.test>",
    "",
    Buffer.from(`\x89PNG${IMAGE_MARKER}`, "latin1").toString("base64"),
    "--rel--",
    "",
  ].join("\r\n");
}

const TEMPLATE = new Set(["Your Daily Digest", "View Dashboard", "Track", "Email", "Call"]);

function redact(raw = sample()): ReturnType<typeof redactMessage> {
  return redactMessage(raw, { template: TEMPLATE, name: "ordinary-day" });
}

function texts(part: Part): string[] {
  return [part.text ?? "", ...part.children.flatMap(texts)];
}

/** Everything a reader of the fixture could see: headers and decoded text parts. */
function visible(eml: string): string {
  return `${splitMessage(eml).head}\n${texts(parseMime(eml).part).join("\n")}`.toLowerCase();
}

describe("redact-sample", () => {
  it("lets no input token survive", () => {
    const { eml } = redact();
    const seen = visible(eml);
    for (const token of TOKENS) expect(seen).not.toContain(token);
    // Raw bytes too: the encoded parts and the image data.
    expect(eml).not.toContain(Buffer.from(IMAGE_MARKER).toString("base64").slice(0, 12));
    expect(eml.toLowerCase()).not.toContain("zebra");
    expect(eml.toLowerCase()).not.toContain("quagga");
  });

  it("reports no leaks, and an output the sensitive-data check accepts", () => {
    const res = redact();
    expect(res.leakValues).toEqual([]);
    expect(scanText("test/fixtures/ordinary-day.eml", res.eml)).toEqual([]);
  });

  it("keeps the MIME structure and the template", () => {
    const input = factsFor(sample());
    const out = factsFor(redact().eml);
    expect(out.shape).toBe(input.shape);
    expect(out.cidImages).toBe(input.cidImages);
    expect(out.cidImages).toBe(2);
    for (const token of [
      "class=greeting",
      "class=tracking-number",
      "id=bg-total-mailpieces",
      "<img>",
    ]) {
      expect(out.tokens).toContain(token);
    }
    expect(out.date).toBe("2026-05-11");
  });

  it("keeps template text, counts and dates, and replaces the rest", () => {
    const seen = visible(redact().eml);
    expect(seen).toContain("your daily digest");
    expect(seen).toContain("view dashboard");
    expect(seen).toContain("monday, may 11");
    expect(seen).toMatch(/id="bg-total-mailpieces"[^>]*>3</);
    expect(seen).toContain("text 1");
  });

  it("replaces tracking numbers with fake ones, the same way everywhere", () => {
    const seen = visible(redact().eml);
    const fakes = [...seen.matchAll(/\b94\d{18,24}\b/g)].map((m) => m[0]);
    expect(fakes.length).toBeGreaterThanOrEqual(3); // html text, html link, plain text
    expect(new Set(fakes).size).toBe(1);
    expect(fakes[0]).toMatch(/^940+\d\d$/);
    expect(fakes[0]).toHaveLength(TRACKING.length);
  });

  it("rewrites every URL and address to example.com", () => {
    const seen = visible(redact().eml);
    const hosts = [...seen.matchAll(/https?:\/\/([^/\s"')]+)/g)].map((m) => m[1]);
    expect(hosts.length).toBeGreaterThan(0);
    expect(new Set(hosts)).toEqual(new Set(["example.com"]));
    expect(seen).toContain("mailto:person-1@example.com");
    expect(seen).toContain("tel:+15555550100");
    expect(seen).toContain("cid:image-1@example.com");
  });

  it("drops delivery headers, comments, scripts and unknown attribute values", () => {
    const { eml, stats } = redact();
    const head = splitMessage(eml).head;
    for (const dropped of ["Received", "DKIM-Signature", "ARC-", "Authentication-Results"]) {
      expect(head).not.toContain(dropped);
    }
    expect(head).toContain("Message-ID: <ordinary-day@example.com>");
    expect(head).toContain("From: Daily Digest <digest@example.com>");
    const seen = visible(eml);
    expect(seen).not.toContain("<!--");
    expect(seen).not.toContain("<script");
    expect(seen).toContain('data-name="x"');
    expect(seen).toContain(`name="author" content="x"`);
    expect(stats.headersDropped).toBeGreaterThanOrEqual(4);
    expect(stats.commentsAndScripts).toBe(2);
  });

  it("renames identifier-like class and id values", () => {
    const seen = visible(redact().eml);
    expect(seen).not.toContain(LONG_ID);
    expect(seen).not.toContain("pkg8888abcd12");
    expect(seen).toMatch(/id="x-\d+"/);
    expect(seen).toContain("piece"); // an ordinary class beside it is kept
  });

  it("replaces images with tiny generated ones of the same type", () => {
    const { eml, stats } = redact();
    expect(stats.images).toBe(2);
    const bodies = eml
      .split(/\r\n--=_fixture_\d+(?:--)?\r\n/)
      .filter((p) => /^Content-Type: image\//.test(p));
    expect(bodies).toHaveLength(2);
    const [jpeg, png] = bodies.map((p) =>
      Buffer.from(splitMessage(p).body.replace(/\s/g, ""), "base64"),
    );
    expect(jpeg?.subarray(0, 3).toString("hex")).toBe("ffd8ff");
    expect(png?.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(jpeg?.length).toBeLessThan(200);
    expect(png?.length).toBeLessThan(200);
    expect(bodies[0]).toContain("Content-Type: image/jpeg");
    expect(bodies[1]).toContain("Content-Type: image/png");
  });

  it("takes template text from what most samples share", () => {
    const messages = [1, 2, 3, 4].map((i) =>
      sample(`<p>Person${String(i)} Surname${String(i)}</p><p>Your Daily Digest</p>`),
    );
    const template = templateTextFrom(messages);
    expect(template.has("Your Daily Digest")).toBe(true);
    expect(template.has("View Dashboard")).toBe(true);
    expect([...template].some((t) => t.includes("Surname"))).toBe(false);
    expect([...template].some((t) => t.includes(NAME))).toBe(true); // the same in every sample: the reviewer removes it
  });

  it("reports a leak when a replaced value survives in the output", () => {
    // A fragment link is kept as it is, so the sender name in it survives.
    const res = redact(sample('<p><a href="#quagga-bank">x</a></p>'));
    expect(res.leaks).toBeGreaterThan(0);
    expect(res.leakValues).toContain("quagga");
  });

  it("judges entity-encoded text by what it renders as", () => {
    expect(decodeEntities("&#90;&#101;&#x6c;&#100;&#97; &amp; &nbsp;")).toBe("Zelda & \u00a0");
    const seen = visible(redact(sample("<p>&#90;&#101;&#108;&#100;&#97; Q&#117;agga</p>")).eml);
    expect(seen).not.toContain("&#90;");
    expect(seen).not.toContain("zelda");
    expect(seen).not.toMatch(/q(&#117;|u)agga/);
    // Invisible entities are still kept.
    expect(visible(redact(sample("<p>&nbsp;&#8203;&zwnj;</p>")).eml)).toContain("&#8203;");
  });

  it("registers query values and fragments, so a survivor is caught", () => {
    const extra =
      '<a href="https://x.zebra-corp.test/p?token=queryonlysecret">a</a><a href="#queryonlysecret">b</a>';
    const res = redact(sample(extra));
    expect(res.leakValues).toContain("queryonlysecret");
    expect(visible(res.eml)).not.toContain("token");
  });

  it("strips CSS comments from style blocks and inline styles", () => {
    const extra =
      '<style>/* Zelda Zebra */ .a { color: red }</style><p style="color: red /* Zelda Zebra */">x</p>';
    const seen = visible(redact(sample(extra)).eml);
    expect(seen).not.toContain("zelda");
    expect(seen).not.toContain("/*");
    expect(seen).toContain(".a { color: red }");
  });

  it("counts class, id and style values as survivors", () => {
    const extra = '<p class="kiwiclass" style="font-family: Kiwifont">Kiwiclass Kiwifont</p>';
    const res = redact(sample(extra));
    expect(res.leakValues).toEqual(expect.arrayContaining(["kiwiclass", "kiwifont"]));
    // Vocabulary the template shares across messages is not a survivor.
    const shared = new Set(["kiwiclass", "kiwifont"]);
    const clean = redactMessage(sample(extra), {
      template: TEMPLATE,
      structure: shared,
      name: "x",
    });
    expect(clean.leakValues).toEqual([]);
    const messages = [1, 2, 3].map(() => sample(extra));
    expect(structureWordsFrom(messages).has("kiwiclass")).toBe(true);
    expect(structureWordsFrom([sample(extra), sample(), sample()]).has("kiwiclass")).toBe(false);
  });

  it("handles uppercase and mixed-case style and script tags", () => {
    const extra =
      '<STYLE>.a { color: red }</STYLE><ScRiPt>var x = "Zelda Zebra"</ScRiPt><P CLASS="Piece">x</P>';
    const res = redact(sample(extra));
    const seen = visible(res.eml);
    expect(seen).not.toContain("script");
    expect(seen).not.toContain("var x");
    expect(seen).toContain("<style>.a { color: red }</style>");
    expect(seen).toContain('<p class="piece">');
    expect(res.stats.commentsAndScripts).toBe(3);
  });

  it("treats alt and title labels shared by most samples as template text", () => {
    const messages = [1, 2, 3, 4].map(() =>
      sample('<img alt="Piece Label" title="Zelda Zebra" src="cid:orig-image-1@zebra-corp.test">'),
    );
    expect(htmlLabels('<img alt="A &amp; B" title="" src="x">')).toEqual(["A & B"]);
    // Bare and single-quoted values count; comments, scripts, styles and text do not.
    expect(htmlLabels("<img alt=campaign title='Info Icon' src=x><a TITLE=Link>")).toEqual([
      "campaign",
      "Info Icon",
      "Link",
    ]);
    expect(
      htmlLabels(
        '<!-- <img alt="In Comment"> --><script>var s = \'<img alt="In Script">\';</script>' +
          '<style>.a::after { content: "alt=In Style" }</style><p>text alt="In Text"</p>',
      ),
    ).toEqual([]);
    const template = templateTextFrom(messages);
    expect(template.has("Piece Label")).toBe(true);
    const extra =
      '<img alt="Piece Label" title="Other Words" src="cid:orig-image-1@zebra-corp.test">';
    const seen = visible(redactMessage(sample(extra), { template, name: "x" }).eml);
    expect(seen).toContain('alt="piece label"');
    expect(seen).not.toContain("other words");
  });

  it("falls back to a generic subject and date", () => {
    const { eml } = redact(
      sample().replace("Date: Mon, 11 May 2026 07:00:00 +0000", "Date: nonsense"),
    );
    const head = splitMessage(eml).head;
    expect(head).toContain("Subject: Daily Digest\r\n");
    expect(head).toContain("Date: Mon, 1 Jan 2026 07:00:00 +0000");
  });

  describe("command line", () => {
    const dir = mkdtempSync(join(tmpdir(), "redact-"));
    afterAll(() => {
      rmSync(dir, { recursive: true, force: true });
    });
    const run = (...args: string[]): { code: number; out: string } => {
      try {
        const out = execFileSync("npx", ["tsx", "scripts/redact-sample.ts", ...args], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        });
        return { code: 0, out };
      } catch (e) {
        const err = e as { status: number; stderr: string; stdout: string };
        return { code: err.status, out: err.stderr + err.stdout };
      }
    };

    it("checks against the reviewed template, and fails without one", () => {
      for (const i of [1, 2, 3]) writeFileSync(join(dir, `s${String(i)}.eml`), sample());
      const missing = run("--check", dir);
      expect(missing.code).toBe(1);
      expect(missing.out).toContain("--list-template");

      expect(run("--list-template", "--samples", dir).code).toBe(0);
      // The reviewer deletes the line that is not template text.
      const ok = run("--check", dir);
      expect(ok.code).toBe(0);
      expect(ok.out).toContain("Checked 3 samples: 0 would leak");
    }, 30_000);

    it("never overwrites the reviewed template, and lists only new candidates", () => {
      const d = mkdtempSync(join(tmpdir(), "redact-keep-"));
      for (const i of [1, 2, 3]) writeFileSync(join(d, `s${String(i)}.eml`), sample());
      expect(run("--list-template", "--samples", d).code).toBe(0);
      const path = join(d, "template-text.txt");
      // The reviewer removes a line.
      const reviewed = readFileSync(path, "utf8")
        .split("\n")
        .filter((l) => l !== "Track");
      writeFileSync(path, `${reviewed.join("\n")}\n`);
      const res = run("--list-template", "--samples", d);
      expect(res.out).toContain("left alone");
      expect(readFileSync(path, "utf8")).toBe(`${reviewed.join("\n")}\n`);
      expect(readFileSync(join(d, "template-text.new.txt"), "utf8")).toBe("Track\n");
      rmSync(d, { recursive: true, force: true });
    }, 30_000);

    it("refuses to write a fixture without a reviewed template", () => {
      const empty = mkdtempSync(join(tmpdir(), "redact-empty-"));
      writeFileSync(join(empty, "s1.eml"), sample());
      const res = run("1", "should-not-exist", "--samples", empty);
      rmSync(empty, { recursive: true, force: true });
      expect(res.code).toBe(1);
      expect(res.out).toContain("--list-template");
    }, 30_000);
  });
});
