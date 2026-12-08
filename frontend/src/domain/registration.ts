/**
 * Customer registration — the Autohub importer registration form, as data.
 *
 * One list of sections and fields, mirroring the published form section for section, so the
 * form, its validation and the record kept on the account can never drift apart (the same
 * approach as ./orderFields for Create order).
 *
 * Sections: Contact details · Company & physical address · Car delivery address ·
 * Billing address · Finish. The two address sections can be taken from the company's physical
 * address with a tick, exactly as Create order takes the document consignee from the buyer.
 */
import type { StaffAddress } from "@/types/domain";

export type RegFieldType = "text" | "email" | "tel" | "url" | "select" | "textarea";

export type RegField = {
  key: string;
  label: string;
  required?: boolean;
  type?: RegFieldType;
  options?: string[];
  placeholder?: string;
  hint?: string;
  /** Takes the whole row rather than half of it. */
  full?: boolean;
};

export type RegSectionId = "contact" | "company" | "delivery" | "billing" | "finish";

export type RegSection = {
  id: RegSectionId;
  /** Step label, e.g. "Contact details". */
  title: string;
  /** The published form's own heading, e.g. "Section 1: Contact details". */
  heading: string;
  caption: string;
  fields: RegField[];
};

/* ------------------------------------------------------------------ Options */

/** Countries Autohub ships to, most common first; "Other" keeps the list honest. */
export const COUNTRIES = [
  "New Zealand",
  "Australia",
  "Fiji",
  "Cook Islands",
  "Papua New Guinea",
  "Samoa",
  "Solomon Islands",
  "Tonga",
  "Vanuatu",
  "New Caledonia",
  "Japan",
  "Singapore",
  "United Kingdom",
  "Other",
];

/** Importer types — the two the registration form offers, in its own order. */
export const IMPORTER_TYPES = ["Private importer", "Registered Motor Trader"];

/** "What prompted you to choose Autohub?" — the form's own list, in its own order. */
export const HEARD_FROM = ["Word of Mouth", "Salesman Visit", "Advertising", "Recommendation From Other", "Internet Search", "Facebook"];

/* ------------------------------------------------------------------ Fields */

/** The address block, repeated for the physical, car delivery and billing addresses. */
const addressFields = (prefix: string, label: string, required: boolean, streetHint?: string): RegField[] => [
  { key: `${prefix}Country`, label: `${label} country`, required, type: "select", options: COUNTRIES, placeholder: "Select country" },
  { key: `${prefix}Street`, label: `${label} street`, required, type: "textarea", placeholder: "Enter a location", hint: streetHint, full: true },
  { key: `${prefix}Suburb`, label: `${label} suburb`, required, full: true },
  { key: `${prefix}City`, label: `${label} city`, required },
  { key: `${prefix}Postcode`, label: `${label} postcode`, required },
];

export const REG_SECTIONS: RegSection[] = [
  {
    id: "contact",
    title: "Contact details",
    heading: "Section 1: Contact details",
    caption: "Who Autohub deals with day to day.",
    fields: [
      { key: "firstName", label: "First name", required: true, placeholder: "e.g. Ben" },
      { key: "lastName", label: "Last name", required: true, placeholder: "e.g. Harris" },
      { key: "jobTitle", label: "Job title", placeholder: "e.g. Purchasing Manager", full: true },
      { key: "email", label: "Email", required: true, type: "email", placeholder: "name@company.test", hint: "Your sign-in, and where we send order updates." },
      { key: "mobile", label: "Mobile", required: true, type: "tel", placeholder: "+64 21 555 0142" },
      { key: "phone", label: "Phone", required: true, type: "tel", placeholder: "09 555 0142" },
      { key: "fax", label: "Fax", type: "tel", placeholder: "Optional" },
    ],
  },
  {
    id: "company",
    title: "Company & address",
    heading: "Section 2: Company & physical address details",
    caption: "Your business, and where it actually is.",
    fields: [
      { key: "importerType", label: "Type of importer", required: true, type: "select", options: IMPORTER_TYPES, placeholder: "Select one", full: true },
      { key: "motorTraderRef", label: "Motor trader registration", placeholder: "Registration Ref/ID", hint: "If you're a Registered Motor Trader, supply your registration.", full: true },
      { key: "company", label: "Your company / account name", required: true, placeholder: "e.g. Harbourview Motors", full: true },
      ...addressFields("physical", "Physical", true),
      { key: "website", label: "Website", type: "url", placeholder: "https://" },
      { key: "co2Number", label: "CO2 number", placeholder: "Enter your CO2 number", hint: "NZ customers only." },
    ],
  },
  {
    id: "delivery",
    title: "Car delivery",
    heading: "Section 3: Car delivery address",
    caption: "Where your vehicles — and the export certificate — are sent.",
    fields: [
      { key: "deliveryCompany", label: "Car delivery company", placeholder: "If different from your company", full: true },
      ...addressFields("delivery", "Car delivery", true, "Must be a physical address — not a PO box."),
    ],
  },
  {
    id: "billing",
    title: "Billing",
    heading: "Section 4: Billing address",
    caption: "Where invoices go.",
    fields: addressFields("billing", "Billing", true),
  },
  {
    id: "finish",
    title: "Finish",
    heading: "Finish",
    caption: "Check your details, agree to the terms of trade, and you're done.",
    fields: [{ key: "heardFrom", label: "What prompted you to choose Autohub?", type: "select", options: HEARD_FROM, placeholder: "Select one", full: true }],
  },
];

/** Every field, by key. */
export const REG_FIELDS: Record<string, RegField> = Object.fromEntries(REG_SECTIONS.flatMap((s) => s.fields.map((f) => [f.key, f])));

/** The address sections that can be taken from the company's physical address with a tick. */
export const SAME_AS_PHYSICAL: Record<"delivery" | "billing", { key: string; label: string }> = {
  delivery: { key: "deliverySameAsPhysical", label: "Car delivery address is the same as the company's physical address" },
  billing: { key: "billingSameAsPhysical", label: "Billing address is the same as the company's physical address" },
};

/** Physical-address field keys, paired with the delivery / billing field they fill. */
export const addressMirror = (prefix: "delivery" | "billing"): [from: string, to: string][] =>
  ["Country", "Street", "Suburb", "City", "Postcode"].map((part) => [`physical${part}`, `${prefix}${part}`]);

/* -------------------------------------------------------------- Validation */

const EMAIL_RE = /^\S+@\S+\.\S+$/;
const PHONE_RE = /^\+?[\d\s()-]{7,20}$/;

export type RegValues = Record<string, string>;

/** Is this field being asked for at all? A mirrored address section asks for nothing. */
export function fieldShown(key: string, values: RegValues): boolean {
  for (const [prefix, { key: tick }] of Object.entries(SAME_AS_PHYSICAL)) {
    if (key.startsWith(prefix) && key !== `${prefix}Company` && values[tick] === "yes") return false;
  }
  return true;
}

/** Field → message for anything wrong, for the fields currently being asked for. */
export function regErrors(values: RegValues): Record<string, string> {
  const out: Record<string, string> = {};
  const v = (k: string) => (values[k] ?? "").trim();
  for (const section of REG_SECTIONS) {
    for (const f of section.fields) {
      if (!fieldShown(f.key, values)) continue;
      const value = v(f.key);
      if (f.required && !value) {
        out[f.key] = `${f.label} is required`;
        continue;
      }
      if (!value) continue;
      if (f.type === "email" && !EMAIL_RE.test(value)) out[f.key] = "Enter a valid email address";
      if (f.type === "tel" && !PHONE_RE.test(value)) out[f.key] = "Enter a valid number";
      if (f.type === "url" && !/^https?:\/\/\S+\.\S+/.test(value)) out[f.key] = "Start with http:// or https://";
    }
  }
  return out;
}

/** The errors on one step, so Next can stop on the step that has them. */
export const sectionErrors = (section: RegSection, errors: Record<string, string>) => section.fields.filter((f) => errors[f.key]).length;

/** An address block out of the form's values. */
export const addressOf = (values: RegValues, prefix: string): StaffAddress => ({
  street: (values[`${prefix}Street`] ?? "").trim(),
  suburb: (values[`${prefix}Suburb`] ?? "").trim() || undefined,
  city: (values[`${prefix}City`] ?? "").trim(),
  postcode: (values[`${prefix}Postcode`] ?? "").trim(),
  country: (values[`${prefix}Country`] ?? "").trim(),
});
