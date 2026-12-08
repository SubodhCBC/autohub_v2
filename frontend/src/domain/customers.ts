/**
 * Customer accounts — the buyer's own login to the Customer portal.
 *
 * A buyer never signs up. The account is created with the first order an employee captures
 * for them and a temporary password is emailed to the address on that order; the buyer signs
 * in with it, is made to choose their own password straight away, and from then on sees the
 * orders placed for them and nothing else.
 *
 * The link between an account and its orders is the **email address on the order**: a buyer
 * exists only on the orders placed for them (there is no customer table), and the email is
 * what they sign in with. Every customer-facing screen reads `ordersForCustomer`, so one
 * buyer can never reach another's order — by URL or otherwise.
 *
 * Prototype notes, both called out where they are used:
 * - The temporary password is kept in the clear on the account (like `inviteToken` for staff)
 *   so the employee who captured the order can read it back out until it is used. It is
 *   deleted the moment the buyer sets their own password. The MVP emails it and stores
 *   nothing but the hash.
 * - Passwords are hashed with SHA-256 in the browser (see lib/crypto); the API uses a slow KDF.
 */
import type { Actor } from "./workflow";
import { notify } from "./workflow";
import type { Customer, CustomerRegistration, Database, Order, StaffUser } from "@/types/domain";
import type { SessionUser } from "@/types/auth";

/** A customer account and its orders are matched on this. */
const key = (email: string) => email.trim().toLowerCase();

/** The customer account for an email address, if one exists. */
export function customerAccountFor(db: Database, email: string): StaffUser | undefined {
  const wanted = key(email);
  return db.users.find((u) => u.role === "customer" && key(u.email) === wanted);
}

/** Is this account a buyer's rather than a member of staff? */
export const isCustomerUser = (user: Pick<SessionUser, "role">) => user.role === "customer";

/**
 * The orders a buyer may see: the ones placed for their email address, newest first.
 * The single gate for every customer screen — nothing else may read `db.orders` for them.
 */
export function ordersForCustomer(db: Database, email: string): Order[] {
  const wanted = key(email);
  return db.orders.filter((o) => key(o.customer.email ?? "") === wanted).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** One order, only if it belongs to this buyer. */
export function customerOrder(db: Database, email: string, orderId: string): Order | undefined {
  return ordersForCustomer(db, email).find((o) => o.id === orderId);
}

/** Next customer reference, e.g. "CUS-1001" (the account `id` stays internal). */
function nextCustomerRef(db: Database) {
  const max = Math.max(1000, ...db.users.map((u) => Number(/^CUS-(\d+)$/.exec(u.employeeId ?? "")?.[1] ?? 0)));
  return `CUS-${max + 1}`;
}

/**
 * A temporary password that can be read out over the phone: no look-alike characters,
 * and the shape of a one-time code rather than a password worth keeping.
 */
export function newTempPassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const pick = (n: number) =>
    Array.from(crypto.getRandomValues(new Uint8Array(n)))
      .map((b) => alphabet[b % alphabet.length])
      .join("");
  return `AH-${pick(4)}-${pick(4)}`;
}

/** What `ensureCustomerAccount` did, so the employee can be shown the new sign-in details once. */
export type CustomerAccountCreated = { email: string; tempPassword: string; reference: string };

/**
 * Give the buyer on a new order a way in: if there is no account for their email yet, create
 * one with a temporary password and email it to them. Returns the details when an account was
 * created, so Create order can show them to the employee; returns nothing when the buyer
 * already has a login (their existing password keeps working).
 *
 * Mutates `draft` — called from inside `createOrder`, which owns the draft.
 */
export function ensureCustomerAccount(draft: Database, actor: Actor, customer: Customer, orderId: string): CustomerAccountCreated | undefined {
  const email = customer.email?.trim();
  // No email on the order: nothing to send the password to, so no account (the employee can
  // add the address with Edit order, and the next order for that buyer opens the account).
  if (!email) return undefined;
  if (customerAccountFor(draft, email)) return undefined;

  const account = buildCustomerAccount(draft, actor, { name: customer.contact?.trim() || customer.name, email, company: customer.name, phone: customer.phone });
  draft.users.push(account);
  notify(draft, orderId, email, "email", `Your Autohub order ${orderId} — your customer portal sign-in details`);
  return { email, tempPassword: account.tempPassword!, reference: account.employeeId };
}

/** The details an admin types to open a buyer's account by hand (Users & roles › Invite a user). */
export type NewCustomerAccount = { name: string; email: string; company?: string; phone?: string };

/**
 * A Customer portal account with a temporary password, ready to be pushed onto the database.
 * The one place an account is shaped, so an order opening one and an admin inviting one
 * produce exactly the same thing: active straight away, signing in on the temporary password,
 * and made to choose their own before the portal opens.
 */
export function buildCustomerAccount(db: Database, actor: Actor, input: NewCustomerAccount): StaffUser {
  const email = input.email.trim();
  return {
    id: `usr_cus_${crypto.randomUUID().slice(0, 8)}`,
    employeeId: nextCustomerRef(db),
    name: input.name.trim() || email,
    email,
    role: "customer",
    title: input.company?.trim() || input.name.trim() || "Customer",
    phone: input.phone?.trim() || undefined,
    status: "active",
    mfa: false,
    // Held in the clear until it is used — see the note at the top of this file.
    tempPassword: newTempPassword(),
    mustChangePassword: true,
    invitedAt: new Date().toISOString(),
    invitedBy: actor.id,
  };
}

/**
 * Lost or never arrived: issue a fresh temporary password for a buyer. Whatever password they
 * had stops working, and they choose a new one of their own at their next sign-in.
 */
export function resetCustomerAccess(account: StaffUser): string {
  const tempPassword = newTempPassword();
  Object.assign(account, { tempPassword, passwordHash: undefined, mustChangePassword: true, status: "active" });
  return tempPassword;
}

/* --------------------------------------------------------- Self-registration */

/** Why a registration couldn't go ahead, in words the person reading them can act on. */
export type RegisterRefusal = { reason: "exists"; message: string };

export type RegisterResult = {
  account: StaffUser;
  /** Orders Autohub had already placed for this email — in their portal from the first sign-in. */
  existingOrders: number;
};

/**
 * A buyer registering themselves from the sign-in screen (domain/registration holds the form).
 *
 * The account is the same one Create order or an admin invite would open — `buildCustomerAccount`
 * shapes all three — so it lands active, on a temporary password, with their own password still
 * to choose. Registering with the address Autohub already has on their orders means those orders
 * are in the portal from the first sign-in, because `ordersForCustomer` matches on email.
 *
 * Mutates `draft`; returns the refusal instead when that email already has a login.
 */
export function registerCustomer(draft: Database, input: CustomerRegistration): RegisterResult | RegisterRefusal {
  const email = input.email.trim();
  if (customerAccountFor(draft, email)) {
    return { reason: "exists", message: "That email already has an Autohub portal account — sign in instead, or ask us to re-send your access." };
  }
  // Staff sign in on the same screen; one address can't be two accounts.
  if (draft.users.some((u) => key(u.email) === key(email))) {
    return { reason: "exists", message: "That email is already in use at Autohub. Sign in with it, or register with a different address." };
  }

  const actor: Actor = { id: "system", role: "customer" };
  const account = buildCustomerAccount(draft, actor, {
    name: `${input.firstName} ${input.lastName}`.trim(),
    email,
    company: input.company,
    phone: input.mobile || input.phone,
  });
  account.registration = input;
  account.address = input.physical;
  draft.users.push(account);
  notify(draft, "", email, "email", `Welcome to Autohub — your customer portal is ready (${account.employeeId})`);
  return { account, existingOrders: ordersForCustomer(draft, email).length };
}

/* ------------------------------------------------------- What the buyer sees */

/**
 * The buyer's view of where their order has got to.
 *
 * Derived from the one order status (domain/workflow), so it can never drift from what the
 * teams see — but named for someone who is waiting for a car, not running the process: the
 * price breakdown, the PO, the Checker and the ledger are Autohub's business, not theirs.
 */
export type CustomerStage = { key: string; label: string; caption: string; step: number; tone: "neutral" | "info" | "warning" | "violet" | "success" };

/** The buyer's milestones, in order — the progress strip on their order. */
export const CUSTOMER_STEPS = ["Order received", "Invoice", "Payment", "Final checks", "Released"] as const;

export function customerStage(statusKey: string): CustomerStage {
  switch (statusKey) {
    case "draft":
    case "pricing":
      return { key: "received", label: "Order received", caption: "We’re preparing your order.", step: 0, tone: "neutral" };
    case "invoice_pending":
      return { key: "invoice", label: "Invoice on its way", caption: "Your invoice is being raised and will be emailed to you.", step: 1, tone: "info" };
    case "awaiting_payment":
    case "payment_hold":
      return { key: "payment", label: "Awaiting your payment", caption: "Your invoice has been sent — payment is due in full.", step: 2, tone: "warning" };
    case "payment_received":
    case "under_clearance":
    case "clearance_hold":
      return { key: "checks", label: "Final checks", caption: "Payment received. We’re completing the final checks on your vehicle.", step: 3, tone: "violet" };
    case "cleared":
      return { key: "ready", label: "Ready for release", caption: "All clear — your vehicle is being released.", step: 4, tone: "success" };
    case "released":
      return { key: "released", label: "Released", caption: "Your vehicle has been released.", step: 4, tone: "success" };
    default:
      return { key: "received", label: "Order received", caption: "We’re preparing your order.", step: 0, tone: "neutral" };
  }
}

/**
 * The buyer has chosen their own password: store it and retire the temporary one.
 * Returns the change to apply to the account record.
 */
export function passwordSet(passwordHash: string): Partial<StaffUser> {
  return { passwordHash, tempPassword: undefined, mustChangePassword: false, status: "active" };
}
