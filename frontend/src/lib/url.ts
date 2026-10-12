// Page URLs on this site end in a trailing slash ("/about/"), matching the
// canonical URLs and `trailingSlash: "always"` in astro.config.mjs. Adds the
// slash to a root-relative path, ahead of any "?query" or "#hash". Paths to
// files ("/favicon.svg") are left alone.
export function withTrailingSlash(path: string): string {
  const splitAt = path.search(/[?#]/);
  const pathname = splitAt === -1 ? path : path.slice(0, splitAt);
  const suffix = splitAt === -1 ? "" : path.slice(splitAt);
  const lastSegment = pathname.slice(pathname.lastIndexOf("/") + 1);
  if (pathname.endsWith("/") || lastSegment.includes(".")) return path;
  return `${pathname}/${suffix}`;
}

// Every internal link goes through here: gives page links their trailing
// slash, and prefixes Astro's `base` path if one is ever configured (it isn't
// — the site is served from the domain root, so the prefix is a no-op).
export function withBase(path: string): string {
  const target = withTrailingSlash(path);
  const base = import.meta.env.BASE_URL;
  if (base === "/" || base === "") return target;
  return base.endsWith("/") ? base + target.replace(/^\//, "") : base + target;
}
