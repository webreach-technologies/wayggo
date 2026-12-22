// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from "@tailwindcss/vite";
import react from "@astrojs/react";
import sitemap, { ChangeFreqEnum } from "@astrojs/sitemap";

// Date each group of pages last had a real content change. Update only the
// group you edited, and only for visible content (text, prices, new pages) —
// not for code fixes, styling, or re-uploads. Accurate dates are the only
// reason Google trusts `lastmod`.
const SITEMAP_LASTMOD = {
  main: "2026-11-23", // home, about, contact, fleet, network, HTML sitemap
  services: "2026-11-23", // /services/ and its sub-pages
  tourBus: "2026-11-23", // /tour-bus/ and everything under it
  legal: "2026-11-23", // privacy, terms, cookie policy
};

const KEY_PAGES = ["/about/", "/contact/", "/fleet/", "/network/"];
const LEGAL_PAGES = ["/privacy-policy/", "/terms-of-service/", "/cookie-policy/"];

/** Sitemap lastmod, changefreq and priority for a page path like "/about/". */
function sitemapDetails(path) {
  const { WEEKLY, MONTHLY, YEARLY } = ChangeFreqEnum;
  if (path === "/") return { lastmod: SITEMAP_LASTMOD.main, changefreq: WEEKLY, priority: 1.0 };
  if (path.startsWith("/services/")) return { lastmod: SITEMAP_LASTMOD.services, changefreq: WEEKLY, priority: 0.9 };
  if (path === "/tour-bus/") return { lastmod: SITEMAP_LASTMOD.tourBus, changefreq: WEEKLY, priority: 0.9 };
  if (path.startsWith("/tour-bus/")) return { lastmod: SITEMAP_LASTMOD.tourBus, changefreq: MONTHLY, priority: 0.7 };
  if (KEY_PAGES.includes(path)) return { lastmod: SITEMAP_LASTMOD.main, changefreq: MONTHLY, priority: 0.8 };
  if (LEGAL_PAGES.includes(path)) return { lastmod: SITEMAP_LASTMOD.legal, changefreq: YEARLY, priority: 0.3 };
  return { lastmod: SITEMAP_LASTMOD.main, changefreq: YEARLY, priority: 0.3 }; // HTML sitemap
}

// https://astro.build/config
export default defineConfig({
  site: "https://wayggocharters.com",
  // Canonical URLs, the sitemap, internal links (see withBase() in
  // src/lib/url.ts), and Astro.url all end in a trailing slash (e.g. /about/,
  // not /about) to match this setting.
  trailingSlash: "always",

  vite: {
    plugins: [tailwindcss()],
    resolve: {
      dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
    },
  },

  integrations: [
    react(),
    // Portal pages are a login-gated dashboard with mock data — excluded from
    // the public sitemap, along with the noindex'd tour-bus-request and
    // thank-you pages.
    // Matches "/portal/" itself and any "/portal/..." sub-path.
    //
    // Every /tour-bus bucket (all / country / country+state) is indexable on
    // its own page 1 — /tour-bus, /tour-bus/usa, /tour-bus/usa/ny, and
    // individual entry pages (/tour-bus/nyc-icons) all stay in. Only page 2+
    // of any bucket is excluded, since it's a duplicate re-slice of content
    // that's already indexed elsewhere — see the `noindex` logic in
    // TourBusListingPage.astro. Those paginated URLs always end in a plain
    // numeric segment ("/2", "/usa/2", "/usa/ny/3", ...), which real slugs
    // can never collide with (see assertNoReservedSlugConflicts in
    // tourBusBuckets.ts), so matching on that trailing segment is safe.
    sitemap({
      filter: (page) =>
        !/\/portal(\/|$)/.test(page) &&
        !page.includes("/tour-bus/request") &&
        !page.includes("/thank-you") &&
        !/\/tour-bus\/(?:[^/]+\/)*\d+\/?$/.test(page),
      serialize: (item) => ({ ...item, ...sitemapDetails(new URL(item.url).pathname) }),
    }),
  ],
});
