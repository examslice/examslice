// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { version } from "../../../packages/examslice/package.json";
import { applyDocumentSeo } from "../src/seo.js";
import routes from "../src/seo-routes.json";
import { buildSeoGraph, getFaq, SITE_ORIGIN, serializeJsonLd } from "../src/seo-schema.js";

it("round-trips replacement tokens and markup inside a single script", () => {
  const value = { text: "</sCript><script>$& $' \u2028 \u2029" };
  const json = serializeJsonLd(value);
  expect(json).not.toMatch(/[<\u2028\u2029]/);
  document.head.innerHTML = `<script type="application/ld+json">${json}</script>`;
  expect(document.head.querySelectorAll("script")).toHaveLength(1);
  expect(JSON.parse(document.head.querySelector("script")!.textContent!)).toEqual(value);
});

for (const route of Object.keys(routes) as Array<keyof typeof routes>) {
  for (const prefix of ["", "/en", "/zh-CN"]) {
    const locale = prefix === "/en" ? "en" : "zh";
    const path = prefix + route;
    const canonicalPath = route === "/" ? "/" : `${route}/`;
    const canonical = SITE_ORIGIN + (locale === "en" ? "/en" : "") + canonicalPath;
    const meta = routes[route][locale];
    it(`maintains localized graph and canonical metadata for ${path}`, () => {
      const graph = buildSeoGraph(route, locale, version);
      const entities = graph["@graph"];
      const software = { "@id": `${SITE_ORIGIN}/#software` };
      expect(entities[0]).toMatchObject({
        ...software,
        "@type": "SoftwareApplication",
        url: `${SITE_ORIGIN}/`,
        softwareVersion: version,
        subjectOf: { "@id": `${SITE_ORIGIN}/#source-code` },
      });
      expect(entities[0]).not.toHaveProperty("codeRepository");
      expect(entities[0]).not.toHaveProperty("programmingLanguage");
      expect(entities[1]).toMatchObject({
        "@type": "SoftwareSourceCode",
        targetProduct: software,
        codeRepository: "https://github.com/examslice/examslice",
        programmingLanguage: ["TypeScript", "JavaScript"],
      });
      expect(entities[2]).toMatchObject({
        "@type": "WebPage",
        url: canonical,
        name: meta.title,
        description: meta.description,
        inLanguage: locale === "zh" ? "zh-CN" : "en",
        about: software,
      });
      expect(entities.filter((e) => e["@type"] === "FAQPage")).toHaveLength(
        route === "/docs" ? 1 : 0,
      );
      if (route === "/docs")
        expect(entities[3]).toMatchObject({
          mainEntity: getFaq(locale).map(({ q, a }) => ({ name: q, acceptedAnswer: { text: a } })),
        });
      document.head.innerHTML =
        '<script id="examslice-jsonld" type="application/ld+json"></script>';
      const check = () => {
        expect(document.title).toBe(meta.title);
        expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
          canonical,
        );
        expect(document.querySelectorAll("#examslice-jsonld")).toHaveLength(1);
        expect(JSON.parse(document.getElementById("examslice-jsonld")!.textContent!)).toEqual(
          graph,
        );
      };
      if (process.env.CHECK_STUDIO_DIST) {
        const html = readFileSync(join(import.meta.dirname, "../dist", path, "index.html"), "utf8");
        document.head.innerHTML = html
          .split("<head>")[1]!
          .split("</head>")[0]!
          .replace(/<script [^>]*src=[^>]*><\/script>|<link [^>]*rel="stylesheet"[^>]*>/g, "");
        check();
        for (const lang of ["zh-CN", "en", "x-default"]) {
          expect(document.querySelector(`link[hreflang="${lang}"]`)?.getAttribute("href")).toBe(
            SITE_ORIGIN + (lang === "en" ? "/en" : "") + canonicalPath,
          );
        }
        expect(html).toContain('<main data-prerender="examslice"');
        expect(html).toContain("<h1>");
        if (locale === "zh") {
          expect(html).toContain("试题分割");
          expect(html).toContain("试卷切题");
          expect(html).toContain("试卷拆录");
        }
      }
      applyDocumentSeo("/compare", "zh");
      applyDocumentSeo(path, locale);
      check();
    });
  }
}

it("includes @examslice/elements across SEO schema, FAQ, route metadata, and LLM reference files", () => {
  for (const locale of ["en", "zh"] as const) {
    const graph = buildSeoGraph("/docs", locale, version);
    const software = graph["@graph"][0] as { featureList: string[]; sameAs: string[] };
    expect(software.sameAs).toContain("https://www.npmjs.com/package/@examslice/elements");
    expect(software.featureList.join(" ")).toContain("@examslice/elements");
    const faqText = getFaq(locale)
      .map((item) => `${item.q} ${item.a}`)
      .join(" ");
    expect(faqText).toContain("@examslice/elements");
    expect(faqText).toContain("<exam-slice-canvas>");
    expect(routes["/"][locale].description).toContain("@examslice/elements");
    expect(routes["/"][locale].keywords).toContain("@examslice/elements");
    expect(routes["/docs"][locale].description).toContain("@examslice/elements");
    expect(routes["/docs"][locale].keywords).toContain("@examslice/elements");
  }
  const llms = readFileSync(join(import.meta.dirname, "../public/llms.txt"), "utf8");
  const llmsFull = readFileSync(join(import.meta.dirname, "../public/llms-full.txt"), "utf8");
  expect(llms.split("\n")[2]).toContain("@examslice/elements");
  expect(llmsFull.split("\n")[2]).toContain("@examslice/elements");
  expect(llmsFull).toContain("`@examslice/elements` + SVG editor");
});

it("keeps sitemap.xml aligned with trailing-slash canonical URLs to avoid 308 redirect loops", () => {
  const sitemap = readFileSync(join(import.meta.dirname, "../public/sitemap.xml"), "utf8");
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? "");
  expect(locs.length).toBeGreaterThanOrEqual(11);
  for (const loc of locs) {
    expect(loc.endsWith("/")).toBe(true);
  }
  for (const route of Object.keys(routes)) {
    const canonicalPath = route === "/" ? "/" : `${route}/`;
    expect(locs).toContain(`${SITE_ORIGIN}${canonicalPath}`);
    expect(locs).toContain(`${SITE_ORIGIN}/en${canonicalPath}`);
  }
});
