import { stripLocalePrefix } from "./context/StudioContext.js";
import type { Locale } from "./i18n.js";
import { buildSeoGraph, getRouteSeo, serializeJsonLd } from "./seo-schema.js";

function upsertMeta(attr: "name" | "property", key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertLink(rel: string, href: string, hreflang?: string): void {
  const selector = hreflang
    ? `link[rel="${rel}"][hreflang="${hreflang}"]`
    : `link[rel="${rel}"]:not([hreflang])`;
  let el = document.head.querySelector<HTMLLinkElement>(selector);
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    if (hreflang) el.setAttribute("hreflang", hreflang);
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

export function applyDocumentSeo(pathname: string, locale: Locale): void {
  if (typeof document === "undefined") return;
  const baseRoute = stripLocalePrefix(pathname);
  const { meta, htmlLang, zhUrl, enUrl, canonicalUrl } = getRouteSeo(baseRoute, locale);
  document.documentElement.lang = htmlLang;
  document.title = meta.title;

  upsertMeta("name", "description", meta.description);
  upsertMeta("name", "keywords", meta.keywords);

  upsertLink("canonical", canonicalUrl);
  upsertLink("alternate", zhUrl, "zh-CN");
  upsertLink("alternate", enUrl, "en");
  upsertLink("alternate", zhUrl, "x-default");

  upsertMeta("property", "og:title", meta.title);
  upsertMeta("property", "og:description", meta.description);
  upsertMeta("property", "og:locale", locale === "zh" ? "zh_CN" : "en_US");
  upsertMeta("property", "og:locale:alternate", locale === "zh" ? "en_US" : "zh_CN");
  upsertMeta("property", "og:url", canonicalUrl);

  upsertMeta("name", "twitter:title", meta.title);
  upsertMeta("name", "twitter:description", meta.description);

  const jsonLdEl = document.getElementById("examslice-jsonld");
  if (jsonLdEl) {
    jsonLdEl.textContent = serializeJsonLd(buildSeoGraph(baseRoute, locale, __EXAMSLICE_VERSION__));
  }
}
