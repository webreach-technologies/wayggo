// Inline field validation for the plain (non-React) forms — HeroQuoteBar and
// QuickQuoteModal — matching the React TourBusBookingForm: a red message
// under each invalid field, cleared as soon as the visitor fixes it.
//
// Markup each field needs:
//   <div data-field="email"> <input name="email"> <p data-field-error hidden></p> </div>
// The container gets the "is-invalid" class while its field has an error
// (used to re-check it as the visitor types; not styled).

/** Returns an error message, or "" when the value is fine. */
export type Rule = (value: string, input: HTMLInputElement | HTMLTextAreaElement | null) => string;

// Same email check as TourBusBookingForm and QuoteForm.
const EMAIL_PATTERN = /\S+@\S+\.\S+/;

export const required = (message: string): Rule => (v) => (v.trim() ? "" : message);

export const validEmail = (message = "Valid email is required"): Rule => (v) =>
  EMAIL_PATTERN.test(v.trim()) ? "" : message;

export const positiveNumber = (message: string): Rule => (v) =>
  v.trim() !== "" && Number(v) >= 1 ? "" : message;

export const maxFileSize = (maxMb: number, message: string): Rule => (_v, input) => {
  const files = input instanceof HTMLInputElement && input.files ? Array.from(input.files) : [];
  return files.some((f) => f.size > maxMb * 1024 * 1024) ? message : "";
};

/** Event DateTimeField fires when a date is picked (see DateTimeField.tsx). */
const PICKER_EVENT = "datetimefield:change";

export function setupFieldValidation(form: HTMLFormElement, rules: Record<string, Rule>) {
  const container = (name: string) => form.querySelector<HTMLElement>(`[data-field="${name}"]`);
  const input = (name: string) =>
    form.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`);

  const show = (name: string, message: string) => {
    const box = container(name);
    if (!box) return;
    box.classList.toggle("is-invalid", message !== "");
    const errorEl = box.querySelector<HTMLElement>("[data-field-error]");
    if (errorEl) {
      errorEl.textContent = message;
      errorEl.hidden = message === "";
    }
  };

  const check = (name: string): string => {
    const el = input(name);
    const message = rules[name](el?.value ?? "", el);
    show(name, message);
    return message;
  };

  // Re-check a field the visitor is fixing, but only once it has shown an error.
  const recheckIfInvalid = (name: string | null | undefined) => {
    if (name && rules[name] && container(name)?.classList.contains("is-invalid")) check(name);
  };
  form.addEventListener("input", (e) => recheckIfInvalid((e.target as HTMLInputElement).name));
  form.addEventListener("change", (e) => recheckIfInvalid((e.target as HTMLInputElement).name));

  // Date pickers update a hidden input after React re-renders, so use the
  // picked value from the event itself.
  window.addEventListener(PICKER_EVENT, (e) => {
    const { name, value } = (e as CustomEvent<{ name: string; value: Date | null }>).detail;
    if (!rules[name] || !form.isConnected) return;
    if (value) show(name, "");
  });

  return {
    /** Checks every field; shows all messages and focuses the first bad field. */
    validateAll(): boolean {
      const invalid = Object.keys(rules).filter((name) => check(name) !== "");
      if (invalid.length === 0) return true;
      const first = container(invalid[0])?.querySelector<HTMLElement>(
        'input:not([type="hidden"]), textarea',
      );
      first?.focus({ preventScroll: false });
      return false;
    },
    /** Clears all messages (e.g. when a form is reset). */
    clear() {
      Object.keys(rules).forEach((name) => show(name, ""));
    },
  };
}
