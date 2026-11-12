import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { countries, stateName } from "../lib/tourBusBuckets";
import { withTrailingSlash } from "../lib/url";

// /llms.txt — a plain-Markdown summary of the site for AI assistants and LLM
// crawlers (https://llmstxt.org). Tour bus destinations are generated from the
// content collection so the file stays in sync as tours are added.
export const GET: APIRoute = async ({ site }) => {
  const origin = site ?? new URL("https://wayggocharters.com");
  const url = (path: string) => new URL(withTrailingSlash(path), origin).href;
  const link = (label: string, path: string, desc?: string) =>
    `- [${label}](${url(path)})${desc ? `: ${desc}` : ""}`;

  const entries = await getCollection("tourBus");
  const tourBusLines = countries.flatMap((country) => {
    const states = country.states
      .map((code) => ({
        code,
        count: entries.filter((e) => e.data.country === country.code && e.data.state === code).length,
      }))
      .filter((s) => s.count > 0)
      .sort((a, b) => stateName(a.code).localeCompare(stateName(b.code)));
    if (!states.length) return [];
    const total = states.reduce((sum, s) => sum + s.count, 0);
    return [
      link(`${country.label} Tour Buses`, `/tour-bus/${country.slug}`, `${total} tour bus itineraries across ${country.label === "USA" ? "the United States" : "Canada"}`),
      ...states.map((s) =>
        `  ${link(`${stateName(s.code)} Tour Buses`, `/tour-bus/${country.slug}/${s.code.toLowerCase()}`, `${s.count} itineraries`)}`
      ),
    ];
  });

  const body = [
    "# WAYGGO Charters",
    "",
    "> WAYGGO Charters provides reliable bus transportation rental across the USA & Canada for international tour operators, travel agents, and group travel professionals. It connects them to a network of 500+ vetted motorcoach, minibus, and van operators across 21 hub cities in the United States and Canada, coordinated through one transportation relationship.",
    "",
    "Key facts:",
    "",
    "- Founded in 2008 in Toronto, Ontario.",
    "- Serves tour operators and travel agents from more than 40 countries.",
    "- Operators pass a 12-point vetting process (FMCSA licensing, insurance, vehicle inspection records, driver background checks, client references) with a two-year re-certification cycle.",
    "- Vehicles for groups of 6 to 56 passengers: vans, minibuses, mini coaches, and motorcoaches.",
    "- Group types served: sightseeing and city tours, educational and student tours, religious and pilgrimage groups, corporate and convention travel, sports teams and fan groups, weddings and special events.",
    "- Quote requests are answered within 24 hours. Contact: info@wayggocharters.com, +1 (347) 506-1230 (Monday–Friday, 8am–8pm ET), WhatsApp available.",
    "",
    "## Company",
    "",
    link("Home", "/", "Overview of WAYGGO's North American ground transportation network for international tour groups."),
    link("About Us", "/about", "Company story, mission, values, operator vetting, and team."),
    link("Our Network", "/network", "21 hub cities and 500+ vetted operators across the USA and Canada, with coverage map."),
    link("Fleet & Capabilities", "/fleet", "Vehicle types from 6-passenger luxury vans to 56-seat motorcoaches, with capacities and features."),
    link("Contact", "/contact", "Request a ground transportation quote; email, phone, and WhatsApp details; FAQs."),
    "",
    "## Services",
    "",
    link("Services Overview", "/services", "All group transportation service categories."),
    link("Sightseeing & City Tours", "/services/sightseeing", "Motorcoach and minibus sightseeing in New York, Los Angeles, Chicago, San Francisco, Miami, Las Vegas, and more."),
    link("Educational & Student Tours", "/services/educational", "Transportation for student groups, campus visits, museums, and multi-stop educational programs."),
    link("Religious & Pilgrimage Groups", "/services/religious", "Transportation for faith-based groups between places of worship and sacred destinations."),
    link("Corporate & Convention Travel", "/services/corporate", "Delegation and convention transportation between airports, hotels, venues, and events."),
    link("Sports Teams & Fan Group Travel", "/services/sports", "Team charters, game-day transportation, and fan group buses."),
    link("Wedding & Special Events", "/services/weddings", "Guest transportation between hotels, ceremonies, receptions, and event venues."),
    "",
    "## Tour Bus Destinations",
    "",
    link("All Tour Buses", "/tour-bus", "Every tour bus itinerary with duration, group size, and starting price."),
    ...tourBusLines,
    "",
    "## Optional",
    "",
    link("Sitemap", "/sitemap", "Every page on the site, including each individual tour bus itinerary."),
    `- [XML Sitemap](${new URL("sitemap-index.xml", origin).href})`,
    link("Privacy Policy", "/privacy-policy"),
    link("Terms of Service", "/terms-of-service"),
    link("Cookie Policy", "/cookie-policy"),
    "",
  ].join("\n");

  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
