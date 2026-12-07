/**
 * What each role sees on an order's overview page (`/{portal}/orders/AH-…`).
 *
 * The overview is a read-only brief, not the whole file: it carries the stages that
 * role is involved in, the depth of detail that role is entitled to, and only the
 * controls that role may use. Detail owned by another role is left to that role —
 * Finance's payment records don't follow the order into the employee's view, and the
 * vehicle spec sheet doesn't follow it into Finance's.
 *
 * Page access lives in ./permissions and workflow steps in ./workflow; this is the
 * single source of truth for section-level visibility on the order, so the NestJS
 * service can apply the same list when it serves an order to a role.
 *
 * Role briefs
 * - Employee: the order they own — the details they entered, the price and PO they
 *   produced, the shipping they add for the release, and anything blocking them.
 *   Finance's payment ledger is summarised to "billed / paid / cleared".
 * - Finance:  the money only — who is billed, the PO the invoice is raised from, the
 *   invoice and every payment against it. No vehicle specs, no freight, no clearance.
 * - Checker:  what it signs off — the vehicle's identity, the shipping on the release
 *   request and the clearance decision.
 * - Admin:    oversight — where the order is, what is stuck, the priced breakdown and
 *   the money, with the complete file in one section so nothing is out of reach.
 */
import type { Role } from "@/types/auth";
import { STEP_GROUPS, type OrderFieldSection } from "./orderFields";

/**
 * A section of the order overview. Every one but `requests` and `file` is a lifecycle
 * stage from ORDER_TABS (./queue), so the accordion reads as the order's own flow.
 */
export type OrderSectionId =
  | "requests"
  | "order"
  | "documents"
  | "pricing"
  | "payment"
  | "release_request"
  | "clearance"
  | "release"
  /** Admin only: the complete order file (every field, the PO, the payments, the release). */
  | "file";

/**
 * A column of the Orders list, after the order number (which every role gets).
 * `money` is the invoice number with what's billed and still owed — Finance's
 * reason for being on the page; `voyage` is the vessel and its route.
 */
export type OrderColumnId = "vehicle" | "customer" | "voyage" | "money" | "stage" | "payment" | "people";

/** A banner above the detail — a hold, an open request or a blocker. */
export type OrderBannerId = "blockers" | "change" | "payment_hold" | "clearance_hold" | "risk" | "stock";

export type OrderViewPolicy = {
  /** Sections this role sees, in the order they appear. */
  sections: readonly OrderSectionId[];
  /**
   * Which Create order groups the "order" section carries, by their STEP_GROUPS heading
   * (Buyer · Identification · Specifications · Carrier · Route & dates · Documents · Note —
   * headings are unique across the steps). "all" is every group; [] leaves the section out.
   */
  orderGroups: "all" | readonly string[];
  /** The after-creation source-record fields (system refs, codes, inspection) come with the order section. */
  record: boolean;
  /** Finance's payment records — each payment's reference, who took it and its proof. */
  ledger: boolean;
  /** Banners this role is shown. */
  banners: readonly OrderBannerId[];
  /** Columns of the Orders list for this role. */
  columns: readonly OrderColumnId[];
  /** Controls offered on the hero: open the order in this role's work list, and edit the order. */
  controls: { work: boolean; edit: boolean };
};

const ALL_BANNERS = ["blockers", "change", "payment_hold", "clearance_hold", "risk", "stock"] as const;

const POLICY: Record<Role, OrderViewPolicy> = {
  employee: {
    sections: ["requests", "order", "pricing", "payment", "release_request", "clearance", "release"],
    orderGroups: "all",
    record: false,
    ledger: false,
    banners: ALL_BANNERS,
    columns: ["vehicle", "customer", "voyage", "stage", "payment", "people"],
    controls: { work: true, edit: true },
  },
  finance: {
    sections: ["requests", "order", "pricing", "payment"],
    // Who the invoice is billed to: the buyer, and the document consignee printed on it.
    orderGroups: ["Buyer", "Documents"],
    record: false,
    ledger: true,
    // Clearance, risk checks and stock checks are the Checker's and the employee's business.
    banners: ["blockers", "change", "payment_hold"],
    // The money, not the voyage: what's billed, what's owed and where the payment stands.
    columns: ["vehicle", "customer", "money", "stage", "payment"],
    controls: { work: true, edit: false },
  },
  checker: {
    sections: ["requests", "order", "documents", "release_request", "clearance"],
    // What it verifies against the vehicle in front of it.
    orderGroups: ["Identification", "Specifications"],
    record: true,
    ledger: false,
    banners: ["blockers", "change", "clearance_hold", "risk", "stock"],
    columns: ["vehicle", "customer", "stage", "people"],
    controls: { work: true, edit: false },
  },
  // The buyer sees their order on the Customer portal's own screens, not the staff overview.
  customer: {
    sections: [],
    orderGroups: [],
    record: false,
    ledger: false,
    banners: [],
    columns: ["vehicle", "stage"],
    controls: { work: false, edit: false },
  },
  admin: {
    // Oversight: what's stuck, what it was priced at, where the money is — then the whole file.
    sections: ["requests", "pricing", "payment", "file"],
    // Nothing inline — the whole record is the "file" section below.
    orderGroups: [],
    record: true,
    ledger: true,
    banners: ALL_BANNERS,
    // The full register: oversight needs the money beside the stage and who is on it.
    columns: ["vehicle", "customer", "money", "stage", "payment", "people"],
    // Admin views every order and runs no workflow step on it.
    controls: { work: false, edit: false },
  },
};

export const orderViewPolicy = (role: Role): OrderViewPolicy => POLICY[role];

/** Does this role see this section of an order? */
export const showsSection = (role: Role, id: OrderSectionId) => POLICY[role].sections.includes(id);

/** Does this role see this banner? */
export const showsBanner = (role: Role, id: OrderBannerId) => POLICY[role].banners.includes(id);

/** Does this role get this column on the Orders list? */
export const showsColumn = (role: Role, id: OrderColumnId) => POLICY[role].columns.includes(id);

/**
 * The Create order field keys a role sees in one step — `null` when it sees the whole step.
 * Used to narrow a step's fields to the groups in the role's brief (Finance: Shipping › Documents
 * without the carrier and the route).
 */
export function orderGroupKeys(role: Role, section: OrderFieldSection): Set<string> | null {
  const groups = POLICY[role].orderGroups;
  if (groups === "all") return null;
  return new Set((STEP_GROUPS[section] ?? []).filter((g) => groups.includes(g.title)).flatMap((g) => g.keys));
}
