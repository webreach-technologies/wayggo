// Google Places address suggestions for the site's address fields (hero quote
// bar pickup/destination, booking form pickup). Uses the Places API (New) on
// the same key as the coverage map (PUBLIC_GOOGLE_MAPS_API_KEY).
//
// - Google's script loads only when a visitor first focuses an address field.
// - Suggestions are limited to the USA and Canada.
// - Picking one fills the full address and reports the city / state / country,
//   which the forms send along for the lead email (and a future dashboard).
// - If the key is missing or Google fails, the field stays a normal text input.

export type AddressDetails = {
  address: string;
  city: string;
  state: string;
  country: string;
};

type Options = {
  /** A suggestion was picked. */
  onSelect: (details: AddressDetails) => void;
  /** The visitor edited the text after picking, so the details no longer match. */
  onClear?: () => void;
};

const API_KEY = import.meta.env.PUBLIC_GOOGLE_MAPS_API_KEY as string | undefined;
const REGION_CODES = ["us", "ca"];
const MIN_CHARS = 3;
const MAX_RESULTS = 5;
const DEBOUNCE_MS = 250;

// ---------------------------------------------------------------------------
// Loading Google Maps (once per page, shared with the coverage map)
// ---------------------------------------------------------------------------

type GoogleMapsGlobal = {
  maps?: { importLibrary?: (name: string) => Promise<unknown>; __ib__?: () => void };
};

let disabled = !API_KEY;
let placesPromise: Promise<google.maps.PlacesLibrary> | null = null;

/**
 * Google's recommended "dynamic library import" bootstrap. If the coverage map
 * (or anything else) already set up google.maps.importLibrary, reuse it.
 */
function ensureImportLibrary(): void {
  const w = window as unknown as { google?: GoogleMapsGlobal };
  const g = (w.google ??= {});
  const maps = (g.maps ??= {});
  if (maps.importLibrary) return;

  const libraries = new Set<string>();
  let scriptPromise: Promise<void> | null = null;
  const loadScript = () =>
    (scriptPromise ??= new Promise<void>((resolve, reject) => {
      const params = new URLSearchParams({
        key: API_KEY!,
        v: "weekly",
        libraries: [...libraries].join(","),
        callback: "google.maps.__ib__",
      });
      maps.__ib__ = () => resolve();
      const script = document.createElement("script");
      script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
      script.async = true;
      script.onerror = () => reject(new Error("Google Maps could not load."));
      document.head.append(script);
    }));

  // Replaced by the real importLibrary once Google's script runs.
  maps.importLibrary = (name: string) => {
    libraries.add(name);
    return loadScript().then(() => maps.importLibrary!(name));
  };
}

function loadPlaces(): Promise<google.maps.PlacesLibrary> {
  if (!placesPromise) {
    ensureImportLibrary();
    placesPromise = google.maps.importLibrary("places") as Promise<google.maps.PlacesLibrary>;
    placesPromise.catch(() => disable("Google Places could not load"));
  }
  return placesPromise;
}

function disable(reason: unknown) {
  if (disabled) return;
  disabled = true;
  console.warn("[address search] Turned off — fields work as plain text.", reason);
}

// ---------------------------------------------------------------------------
// Dropdown styles (the list lives in <body>, outside component styles)
// ---------------------------------------------------------------------------

const STYLE_ID = "addr-ac-styles";
function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .addr-ac { position: absolute; z-index: 1000; background: #fff; border: 1px solid #E5E7EB;
      border-radius: 12px; box-shadow: 0 12px 32px rgba(13,17,38,0.16); overflow: hidden;
      font-family: inherit; }
    .addr-ac[hidden] { display: none; }
    .addr-ac-item { display: block; width: 100%; text-align: left; padding: 0.65rem 0.9rem;
      border: 0; background: #fff; cursor: pointer; line-height: 1.35; font: inherit; }
    .addr-ac-item + .addr-ac-item { border-top: 1px solid #F3F4F6; }
    .addr-ac-item[aria-selected="true"], .addr-ac-item:hover { background: #F9F7F2; }
    .addr-ac-main { display: block; color: #1A2744; font-weight: 700; font-size: 0.875rem; }
    .addr-ac-sub { display: block; color: #6B7280; font-size: 0.75rem; margin-top: 1px; }
    .addr-ac-attr { padding: 0.35rem 0.9rem; text-align: right; font-size: 0.6875rem;
      color: #9CA3AF; background: #fff; border-top: 1px solid #F3F4F6;
      font-family: Roboto, Arial, sans-serif; }
  `;
  document.head.append(style);
}

// ---------------------------------------------------------------------------
// Address details from Google's result
// ---------------------------------------------------------------------------

function component(place: google.maps.places.Place, types: string[], short = false): string {
  const parts = place.addressComponents ?? [];
  for (const type of types) {
    const match = parts.find((c) => c.types.includes(type));
    if (match) return (short ? match.shortText : match.longText) ?? "";
  }
  return "";
}

function detailsFrom(place: google.maps.places.Place, mainText: string): AddressDetails {
  const formatted = place.formattedAddress ?? mainText;
  // Places like "Toronto Pearson International Airport" aren't part of their
  // street address — keep the name in front so the team sees what was picked.
  const address = mainText && !formatted.includes(mainText) ? `${mainText}, ${formatted}` : formatted;
  return {
    address,
    city: component(place, [
      "locality", "postal_town", "sublocality_level_1", "sublocality",
      "administrative_area_level_3", "administrative_area_level_2",
    ]),
    state: component(place, ["administrative_area_level_1"], true),
    country: component(place, ["country"]),
  };
}

// ---------------------------------------------------------------------------
// The widget
// ---------------------------------------------------------------------------

let uid = 0;

/** Adds address suggestions to an input. Returns a cleanup function. */
export function attachAddressAutocomplete(input: HTMLInputElement, options: Options): () => void {
  if (disabled) return () => {};
  injectStyles();

  const listId = `addr-ac-${++uid}`;
  const list = document.createElement("div");
  list.className = "addr-ac";
  list.id = listId;
  list.setAttribute("role", "listbox");
  list.hidden = true;
  document.body.append(list);

  input.setAttribute("autocomplete", "off");
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", listId);
  input.setAttribute("aria-expanded", "false");

  let predictions: google.maps.places.PlacePrediction[] = [];
  let active = -1;
  let token: google.maps.places.AutocompleteSessionToken | null = null;
  let requestId = 0;
  let debounce: number | undefined;
  let picked = false; // the current text came from a picked suggestion
  let ignoreInput = false;

  const position = () => {
    const r = input.getBoundingClientRect();
    list.style.left = `${r.left + window.scrollX}px`;
    list.style.top = `${r.bottom + window.scrollY + 6}px`;
    // At least 360px wide when the screen has room, so place names don't wrap as much.
    const room = document.documentElement.clientWidth - r.left - 16;
    list.style.width = `${Math.max(r.width, Math.min(360, room))}px`;
  };

  const close = () => {
    list.hidden = true;
    active = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  };

  const highlight = (index: number) => {
    active = index;
    list.querySelectorAll<HTMLElement>(".addr-ac-item").forEach((el, i) => {
      el.setAttribute("aria-selected", String(i === index));
    });
    if (index >= 0) input.setAttribute("aria-activedescendant", `${listId}-${index}`);
    else input.removeAttribute("aria-activedescendant");
  };

  const render = () => {
    list.replaceChildren();
    if (predictions.length === 0) return close();
    predictions.forEach((p, i) => {
      const item = document.createElement("button");
      item.type = "button";
      item.tabIndex = -1;
      item.className = "addr-ac-item";
      item.id = `${listId}-${i}`;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", "false");
      const main = document.createElement("span");
      main.className = "addr-ac-main";
      main.textContent = p.mainText?.text ?? p.text.text;
      const sub = document.createElement("span");
      sub.className = "addr-ac-sub";
      sub.textContent = p.secondaryText?.text ?? "";
      item.append(main, sub);
      // mousedown (not click) so the input doesn't lose focus and close the list first.
      item.addEventListener("mousedown", (e) => {
        e.preventDefault();
        void pick(i);
      });
      list.append(item);
    });
    const attribution = document.createElement("div");
    attribution.className = "addr-ac-attr";
    attribution.textContent = "Google Maps";
    list.append(attribution);
    position();
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    active = -1;
  };

  const search = async (query: string) => {
    const id = ++requestId;
    try {
      const places = await loadPlaces();
      token ??= new places.AutocompleteSessionToken();
      const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: query,
        sessionToken: token,
        includedRegionCodes: REGION_CODES,
      });
      if (id !== requestId || document.activeElement !== input) return; // stale or left the field
      predictions = suggestions
        .map((s) => s.placePrediction)
        .filter((p): p is google.maps.places.PlacePrediction => !!p)
        .slice(0, MAX_RESULTS);
      render();
    } catch (err) {
      close();
      disable(err);
    }
  };

  const pick = async (index: number) => {
    const prediction = predictions[index];
    if (!prediction) return;
    close();
    const mainText = prediction.mainText?.text ?? "";
    let details: AddressDetails = { address: prediction.text.text, city: "", state: "", country: "" };
    try {
      const place = prediction.toPlace();
      await place.fetchFields({ fields: ["formattedAddress", "addressComponents"] });
      details = detailsFrom(place, mainText);
    } catch (err) {
      console.warn("[address search] Could not load place details.", err);
    }
    token = null; // a pick ends the billing session
    picked = true;
    ignoreInput = true;
    input.value = details.address;
    // Let form validation see the new value (plain forms re-check on "input").
    input.dispatchEvent(new Event("input", { bubbles: true }));
    ignoreInput = false;
    options.onSelect(details);
  };

  const onInput = () => {
    if (ignoreInput) return;
    if (picked) {
      picked = false;
      options.onClear?.();
    }
    window.clearTimeout(debounce);
    const query = input.value.trim();
    if (query.length < MIN_CHARS) {
      requestId++;
      predictions = [];
      return close();
    }
    debounce = window.setTimeout(() => void search(query), DEBOUNCE_MS);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (list.hidden || predictions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      highlight((active + 1) % predictions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      highlight(active <= 0 ? predictions.length - 1 : active - 1);
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault(); // pick the suggestion instead of submitting the form
      void pick(active);
    } else if (e.key === "Escape") {
      close();
    }
  };

  const onFocus = () => void loadPlaces().catch(() => {}); // warm up on first focus
  const onBlur = () => window.setTimeout(close, 150);
  const onViewportChange = () => { if (!list.hidden) position(); };

  input.addEventListener("input", onInput);
  input.addEventListener("keydown", onKeyDown);
  input.addEventListener("focus", onFocus);
  input.addEventListener("blur", onBlur);
  window.addEventListener("resize", onViewportChange);
  window.addEventListener("scroll", onViewportChange, true);

  return () => {
    window.clearTimeout(debounce);
    input.removeEventListener("input", onInput);
    input.removeEventListener("keydown", onKeyDown);
    input.removeEventListener("focus", onFocus);
    input.removeEventListener("blur", onBlur);
    window.removeEventListener("resize", onViewportChange);
    window.removeEventListener("scroll", onViewportChange, true);
    list.remove();
  };
}
