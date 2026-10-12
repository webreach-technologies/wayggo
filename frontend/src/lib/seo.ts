// Sitewide search-engine switch. While false, every page carries
// "noindex, nofollow" (see BaseLayout.astro) and robots.txt blocks all
// crawling. Set to true to open the site to search engines — pages that pass
// their own `noindex` (pagination, the request form, 404) stay excluded.
export const ALLOW_INDEXING = false;
