import type { APIRoute } from "astro";
import { ALLOW_INDEXING } from "../lib/seo";

export const GET: APIRoute = ({ site }) => {
  const body = ALLOW_INDEXING
    ? [
        "User-agent: *",
        "Allow: /",
        "Disallow: /portal/",
        "Disallow: /api/",
        "",
        `Sitemap: ${new URL("sitemap-index.xml", site ?? "https://wayggocharters.com").href}`,
        "",
      ].join("\n")
    : "User-agent: *\nDisallow: /\n";

  return new Response(body, {
    headers: { "Content-Type": "text/plain" },
  });
};
