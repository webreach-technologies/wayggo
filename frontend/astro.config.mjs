// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from "@tailwindcss/vite";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";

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
    }),
  ],
});
