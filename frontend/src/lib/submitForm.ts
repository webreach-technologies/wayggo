import { withBase } from "./url";

// Shared submit logic for every form on the site. Sends the form to the PHP
// handler (public/api/send-form.php), which emails it through SendGrid, then
// moves the visitor to the thank-you page.

export type FormType = "hero-quote" | "contact" | "quick-quote" | "tour-bus-booking";

/** Hidden "honeypot" field: invisible to people, often filled in by spam bots. */
export const HONEYPOT_FIELD = "website";

export const MAX_UPLOAD_MB = 20;

/** sessionStorage key the thank-you page reads to fire the GA conversion once. */
export const LEAD_STORAGE_KEY = "wayggo:lead";

const ENDPOINT = withBase("/api/send-form.php");
const THANK_YOU_URL = withBase("/thank-you");

const GENERIC_ERROR =
  "Sorry, we couldn't send your request right now. Please try again, or email us at info@wayggocharters.com.";

export function totalBytes(files: File[]): number {
  return files.reduce((sum, f) => sum + f.size, 0);
}

/** "Sat, Nov 14, 2026, 9:00 AM" in the visitor's own time zone (the one they picked the time in). */
export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString("en-US", {
    weekday: "short", month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit",
  });
}

/**
 * Sends the form. On success the browser goes to the thank-you page and this
 * never resolves with a value worth reading; on failure it returns a message
 * to show the visitor.
 */
export async function submitLead(
  formType: FormType,
  fields: Record<string, string>,
  files: File[] = [],
  honeypot = "",
): Promise<string | null> {
  if (totalBytes(files) > MAX_UPLOAD_MB * 1024 * 1024) {
    return `Attachments can be up to ${MAX_UPLOAD_MB}MB in total. Please remove a file and try again.`;
  }

  const body = new FormData();
  body.append("form_type", formType);
  body.append(HONEYPOT_FIELD, honeypot);
  body.append("page_url", window.location.href);
  body.append("page_title", document.title);
  for (const [key, value] of Object.entries(fields)) body.append(key, value.trim());
  for (const file of files) body.append("attachments[]", file, file.name);

  let res: Response;
  try {
    res = await fetch(ENDPOINT, { method: "POST", body, headers: { Accept: "application/json" } });
  } catch {
    return "We couldn't reach our server. Please check your connection and try again.";
  }

  let json: { ok?: boolean; error?: string; ref?: string } | null = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok || !json?.ok) return json?.error || GENERIC_ERROR;

  try {
    sessionStorage.setItem(LEAD_STORAGE_KEY, JSON.stringify({ form: formType, ref: json.ref ?? "" }));
  } catch {
    // Private mode etc. — the thank-you page still shows, just without the reference number.
  }
  window.location.assign(THANK_YOU_URL);
  return null;
}
