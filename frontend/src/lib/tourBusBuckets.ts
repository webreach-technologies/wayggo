// Pure bucket/URL/SEO logic for the /tour-bus listing pages — no astro:content
// import, so this module is safe to use from astro.config.mjs (which runs
// outside Astro's content-collection runtime) as well as from pages/components.

export const PAGE_SIZE = 9;

export const usStates = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA",
  "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD",
  "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ",
  "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC",
  "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
];

export const caProvinces = [
  "AB", "BC", "MB", "NB", "NL", "NS", "ON", "PE", "QC", "SK", "NT", "NU", "YT",
];

// Full names for the codes above — used in SEO titles, descriptions, and
// breadcrumbs, where "New York" matches what people search for and "NY" doesn't.
const stateNames: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri",
  MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio",
  OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  AB: "Alberta", BC: "British Columbia", MB: "Manitoba", NB: "New Brunswick",
  NL: "Newfoundland and Labrador", NS: "Nova Scotia", ON: "Ontario", PE: "Prince Edward Island",
  QC: "Quebec", SK: "Saskatchewan", NT: "Northwest Territories", NU: "Nunavut", YT: "Yukon",
};

/** Full state/province name for a code, e.g. "NY" -> "New York". Falls back to the code. */
export function stateName(code: string): string {
  return stateNames[code] ?? code;
}

export interface CountryConfig {
  code: "USA" | "Canada";
  slug: string;
  label: string;
  states: string[];
}

export const countries: CountryConfig[] = [
  { code: "USA", slug: "usa", label: "USA", states: usStates },
  { code: "Canada", slug: "canada", label: "Canada", states: caProvinces },
];

// Single-segment route names the pagination system owns: /tour-bus/usa,
// /tour-bus/canada, and /tour-bus/2, /tour-bus/3, ... (page numbers for the
// "all tour bus" bucket). An entry file whose slug matches one of these
// would collide with those routes at build time.
const RESERVED_SLUGS = new Set(countries.map((c) => c.slug));

export function assertNoReservedSlugConflicts(entryIds: string[]) {
  for (const id of entryIds) {
    if (RESERVED_SLUGS.has(id) || /^\d+$/.test(id)) {
      throw new Error(
        `Tour bus file "${id}.md" has a slug that conflicts with a reserved /tour-bus route ` +
          `("usa", "canada", or a plain page number). Rename the file so its slug is more ` +
          `specific, e.g. "${id}-tour.md".`
      );
    }
  }
}

/** Minimal shape needed to bucket/filter entries — satisfied by TourBusCard in tourBus.ts. */
export interface BucketableCard {
  country: string;
  state: string;
}

/** A filter bucket: all tour buses, a country, or a country+state combo. */
export interface Bucket {
  /** URL path relative to /tour-bus, e.g. "", "usa", "usa/ny". */
  basePath: string;
  country: CountryConfig["code"] | null;
  state: string | null;
  /** Human label used in headings/breadcrumbs, e.g. "USA", "USA · NY". */
  label: string;
}

const ALL_BUCKET: Bucket = { basePath: "", country: null, state: null, label: "All Tour Bus" };

/** Every bucket this site paginates: all tour buses, each country, and each state/province within it. */
export function getBuckets(): Bucket[] {
  const buckets: Bucket[] = [ALL_BUCKET];
  for (const country of countries) {
    buckets.push({ basePath: country.slug, country: country.code, state: null, label: country.label });
    for (const state of country.states) {
      buckets.push({
        basePath: `${country.slug}/${state.toLowerCase()}`,
        country: country.code,
        state,
        label: `${country.label} · ${state}`,
      });
    }
  }
  return buckets;
}

/** Great-circle distance between two lat/lng points, in miles (Haversine formula). */
export function distanceMiles(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const EARTH_RADIUS_MILES = 3958.8;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.sqrt(h));
}

export function filterCards<T extends BucketableCard>(cards: T[], bucket: Bucket): T[] {
  return cards.filter((card) => {
    const matchesCountry = !bucket.country || card.country === bucket.country;
    const matchesState = !bucket.state || card.state === bucket.state;
    return matchesCountry && matchesState;
  });
}

export type PaginationToken = number | "ellipsis";

// Bounded pager: page 1, last page, current ± siblingCount, gaps collapsed to "ellipsis" — stays ~7-9 items regardless of totalPages.
export function getPaginationRange(
  current: number,
  totalPages: number,
  siblingCount = 1,
  boundaryCount = 1
): PaginationToken[] {
  if (totalPages <= 0) return [];

  const shown = new Set<number>();
  for (let i = 1; i <= boundaryCount; i++) shown.add(i);
  for (let i = totalPages - boundaryCount + 1; i <= totalPages; i++) shown.add(i);
  for (let i = current - siblingCount; i <= current + siblingCount; i++) shown.add(i);

  const tokens: PaginationToken[] = [];
  let prev = 0;
  for (let page = 1; page <= totalPages; page++) {
    if (!shown.has(page)) continue;
    const gap = page - prev;
    if (gap === 2) tokens.push(prev + 1);
    else if (gap > 2) tokens.push("ellipsis");
    tokens.push(page);
    prev = page;
  }
  return tokens;
}

/** Site-relative URL for a given bucket + 1-based page number. */
export function bucketPageHref(bucket: Bucket, page: number): string {
  const segments = [bucket.basePath, page > 1 ? String(page) : null].filter(
    (s): s is string => !!s
  );
  return segments.length === 0 ? "/tour-bus" : `/tour-bus/${segments.join("/")}`;
}

export function bucketSeo(bucket: Bucket, page: number, totalInBucket: number) {
  const pageSuffix = page > 1 ? ` — Page ${page}` : "";
  const plural = (n: number) => (n === 1 ? "" : "es");

  if (!bucket.country) {
    return {
      title: `Group Tour Bus — USA & Canada${pageSuffix} — WAYGGO Charters`,
      description:
        "Ready-to-book group tour bus itineraries for international travelers across the USA and Canada. Motorcoaches, buses, and vans included.",
      badge: `${totalInBucket} Ready-to-Book Tour Bus${plural(totalInBucket)}`,
    };
  }
  if (!bucket.state) {
    return {
      title: `${bucket.country} Group Tour Bus${pageSuffix} — WAYGGO Charters`,
      description: `Ready-to-book group tour bus itineraries in ${bucket.country} for international travelers. Motorcoaches, buses, and vans included.`,
      badge: `${totalInBucket} ${bucket.country} Tour Bus${plural(totalInBucket)}`,
    };
  }
  return {
    title: `${stateName(bucket.state)} Group Tour Bus${pageSuffix} — WAYGGO Charters`,
    description: `Ready-to-book group tour bus itineraries in ${stateName(bucket.state)}, ${bucket.country} for international travelers. Motorcoaches, buses, and vans included.`,
    badge: `${totalInBucket} ${bucket.country} · ${stateName(bucket.state)} Tour Bus${plural(totalInBucket)}`,
  };
}

export function bucketBreadcrumbs(bucket: Bucket): { name: string; path: string }[] {
  const crumbs = [{ name: "Tour Bus", path: "/tour-bus" }];
  if (bucket.country) {
    const country = countries.find((c) => c.code === bucket.country)!;
    crumbs.push({ name: country.label, path: `/tour-bus/${country.slug}` });
    if (bucket.state) {
      crumbs.push({ name: stateName(bucket.state), path: `/tour-bus/${country.slug}/${bucket.state.toLowerCase()}` });
    }
  }
  return crumbs;
}
