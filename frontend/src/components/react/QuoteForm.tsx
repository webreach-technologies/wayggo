import { useState } from "react";
import { Send } from "lucide-react";
import { submitLead, HONEYPOT_FIELD } from "../../lib/submitForm";

type FormData = {
  name: string;
  email: string;
  phone: string;
  agencyName: string;
  message: string;
};

const blank: FormData = {
  name: "", email: "", phone: "", agencyName: "", message: "",
};

const inputStyle: React.CSSProperties = {
  display: "block",
  width: "100%",
  padding: "0.8rem 1rem",
  border: "2px solid #E5E7EB",
  borderRadius: 10,

  fontSize: "0.9375rem",
  color: "#0D0D0D",
  background: "white",
  outline: "none",
  boxSizing: "border-box",
  transition: "border-color 0.2s",
};

const labelStyle: React.CSSProperties = {
  display: "block",

  fontWeight: 600,
  fontSize: "0.8125rem",
  color: "#1A2744",
  marginBottom: "0.35rem",
  letterSpacing: "0.02em",
};

const hintStyle: React.CSSProperties = {
  color: "#9CA3AF",
  fontSize: "0.75rem",
  marginTop: "0.35rem",
  lineHeight: 1.4,
};

const errorStyle: React.CSSProperties = {
  color: "#EF4444",
  fontSize: "0.75rem",
  marginTop: "0.25rem",

};

// Spam trap — kept off-screen so people never see or fill it.
const honeypotStyle: React.CSSProperties = {
  position: "absolute", left: -10000, width: 1, height: 1, overflow: "hidden",
};

function Field({
  label, hint, error, children,
}: {
  label: string; hint?: string; error?: string; children: React.ReactNode;
}) {
  return (
    <div>
      <label style={labelStyle}>{label}</label>
      {children}
      {hint && <p style={hintStyle}>{hint}</p>}
      {error && <p style={errorStyle}>{error}</p>}
    </div>
  );
}

function Input({
  value, onChange, type = "text", placeholder,
}: {
  value: string; onChange: (v: string) => void;
  type?: string; placeholder?: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        ...inputStyle,
        borderColor: focused ? "#1A2744" : "#E5E7EB",
        boxShadow: focused ? "0 0 0 3px rgba(26,39,68,0.08)" : "none",
      }}
    />
  );
}

function Textarea({
  value, onChange, placeholder, rows = 4,
}: {
  value: string; onChange: (v: string) => void; placeholder?: string; rows?: number;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={rows}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        ...inputStyle,
        resize: "vertical",
        borderColor: focused ? "#1A2744" : "#E5E7EB",
        boxShadow: focused ? "0 0 0 3px rgba(26,39,68,0.08)" : "none",
      }}
    />
  );
}

export default function QuoteForm() {
  const [data, setData] = useState<FormData>(blank);
  const [errors, setErrors] = useState<Partial<FormData>>({});
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");

  const update = (field: keyof FormData, value: string) => {
    setData((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: "" }));
  };

  const validate = (): boolean => {
    const e: Partial<FormData> = {};
    if (!data.name.trim()) e.name = "Your name is required";
    if (!data.email.trim() || !/\S+@\S+\.\S+/.test(data.email))
      e.email = "Valid email is required";
    if (!data.phone.trim()) e.phone = "Phone number is required";
    if (!data.message.trim()) e.message = "Please tell us about your request";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (sending || !validate()) return;
    const honeypot = String(new window.FormData(ev.currentTarget).get(HONEYPOT_FIELD) ?? "");
    setSendError("");
    setSending(true);
    const error = await submitLead("contact", { ...data }, [], honeypot);
    if (error) {
      setSendError(error);
      setSending(false);
    }
  };

  return (
    <form onSubmit={submit} method="post" noValidate>
      <div style={honeypotStyle} aria-hidden="true">
        <label htmlFor="qf-website">Website</label>
        <input id="qf-website" type="text" name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" />
      </div>
      <p style={{ color: "#6B7280", fontSize: "0.9375rem", marginBottom: "1.25rem" }}>
        Use the form to send us the basic information about your group and journey.
      </p>
      <div style={{ display: "grid", gap: "1rem" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
          <Field label="Your Name *" hint="Tell us who we should contact about the transportation request." error={errors.name}>
            <Input value={data.name} onChange={(v) => update("name", v)} placeholder="Jane Smith" />
          </Field>
          <Field label="Email *" hint="Provide the best email address for your quote or follow-up." error={errors.email}>
            <Input value={data.email} onChange={(v) => update("email", v)} type="email" placeholder="you@agency.com" />
          </Field>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
          <Field label="Phone / WhatsApp *" hint="Include a phone number or WhatsApp contact so the team can reach you." error={errors.phone}>
            <Input value={data.phone} onChange={(v) => update("phone", v)} type="tel" placeholder="+44 20 7946 0123" />
          </Field>
          <Field label="Agency / Company Name" hint="Tell us which organization you're representing.">
            <Input value={data.agencyName} onChange={(v) => update("agencyName", v)} placeholder="e.g. Sunrise Tours Ltd." />
          </Field>
        </div>
        <Field label="Trip Details *" hint="Include as much information as you currently have." error={errors.message}>
          <Textarea
            value={data.message}
            onChange={(v) => update("message", v)}
            placeholder="Tell us about your group size, cities, travel dates, and vehicle needs..."
            rows={5}
          />
        </Field>
      </div>

      <div style={{ marginTop: "2rem", paddingTop: "1.5rem", borderTop: "1px solid #F3F4F6" }}>
        {sendError && (
          <p role="alert" style={{ color: "#B91C1C", fontSize: "0.875rem", fontWeight: 600, marginBottom: "1rem" }}>
            {sendError}
          </p>
        )}
        <button
          type="submit"
          disabled={sending}
          style={{
            display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
            width: "100%",
            padding: "0.8rem 1.75rem", borderRadius: 99,
            border: "none", background: "#1A2744",
            color: "white", fontSize: "0.9375rem", fontWeight: 700,
            cursor: sending ? "wait" : "pointer", opacity: sending ? 0.7 : 1,
            transition: "transform 0.15s, box-shadow 0.15s",
          }}
          onMouseEnter={(e) => {
            const btn = e.currentTarget as HTMLButtonElement;
            btn.style.transform = "translateY(-2px)";
            btn.style.boxShadow = "0 8px 20px rgba(26,39,68,0.25)";
          }}
          onMouseLeave={(e) => {
            const btn = e.currentTarget as HTMLButtonElement;
            btn.style.transform = "translateY(0)";
            btn.style.boxShadow = "none";
          }}
        >
          {sending ? "Sending…" : "Send Transportation Request"}
          <Send size={16} strokeWidth={2} fill="currentColor" />
        </button>
      </div>
    </form>
  );
}
