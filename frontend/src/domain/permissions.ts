/**
 * Role permissions — the single source of truth for what each role may see and do.
 *
 * - Areas (pages) and non-workflow operations are listed here.
 * - Order workflow steps (validate, approve release…) live in `ACTIONS` in
 *   ./workflow, which also enforces stage and segregation-of-duties rules.
 *
 * Navigation, page access, buttons and the data store all read this matrix, so a
 * role can't reach by URL what it can't see in the menu. The NestJS API applies
 * the same matrix in its guards.
 *
 * Role intent
 * - Admin:         oversight, configuration and deletions. Sees everything, manages users
 *                  and rules, and can remove erroneous orders, invoices, payments,
 *                  exceptions, images, or user accounts; runs no workflow step itself.
 * - Employee:      operations. Creates and confirms orders, sets the price breakdown,
 *                  generates the PO, requests and performs the release.
 * - Finance:       checks and clears payments (ledger + invoice), reconciliation.
 * - Checker:       release clearance (approve / put on hold) and order-change sign-off.
 * - Customer:      the buyer. Sees the orders placed for them and how far each one has got,
 *                  and nothing else — no queues, no exceptions, no other buyer's orders.
 *                  The data itself is narrowed in domain/customers.
 */
import type { Role } from "@/types/auth";

export type Permission =
  | "dashboard.view"
  | "queue.view"
  | "orders.view"
  | "orders.capture"
  | "orders.edit"
  | "orders.import"
  | "orders.export"
  | "orders.delete"
  | "exceptions.view"
  | "exceptions.delete"
  | "approvals.view"
  | "approvals.decide"
  | "finance.view"
  | "finance.export"
  | "finance.delete"
  | "reconciliation.view"
  | "reconciliation.run"
  | "reconciliation.export"
  | "audit.view"
  | "audit.export"
  | "users.manage"
  | "users.delete"
  | "rules.manage";

const MATRIX: Record<Role, readonly Permission[]> = {
  admin: [
    "dashboard.view",
    "orders.view",
    "orders.export",
    "orders.delete",
    "exceptions.view",
    "exceptions.delete",
    "finance.view",
    "finance.export",
    "finance.delete",
    "reconciliation.view",
    "reconciliation.export",
    "audit.view",
    "audit.export",
    "users.manage",
    "users.delete",
    "rules.manage",
  ],
  employee: ["dashboard.view", "queue.view", "orders.view", "orders.capture", "orders.edit", "orders.import", "orders.export", "exceptions.view", "audit.view", "audit.export"],
  finance: [
    "dashboard.view",
    "queue.view",
    "orders.view",
    "orders.export",
    "exceptions.view",
    "finance.view",
    "finance.export",
    "reconciliation.view",
    "reconciliation.run",
    "reconciliation.export",
    "audit.view",
    "audit.export",
  ],
  checker: ["dashboard.view", "orders.view", "orders.export", "exceptions.view", "approvals.view", "approvals.decide", "audit.view", "audit.export"],
  // The buyer: their own orders only. "orders.view" opens /orders and /orders/AH-… for them;
  // which orders those are is decided by domain/customers, never by this matrix.
  customer: ["dashboard.view", "orders.view"],
};

export function can(role: Role | undefined, permission: Permission): boolean {
  return !!role && MATRIX[role].includes(permission);
}

/** Every permission a role holds (for the Users & roles screen and tests). */
export function permissionsOf(role: Role): readonly Permission[] {
  return MATRIX[role];
}

export class PermissionError extends Error {}

/** Throw unless the role holds the permission — used by the data store. */
export function assertCan(role: Role | undefined, permission: Permission) {
  if (!can(role, permission)) throw new PermissionError("Your role can't do this.");
}

/**
 * Page access by path (portal prefix removed). The most specific matching prefix
 * wins (`*` stands for one segment, e.g. an order id); a path with no entry is
 * open to every signed-in role.
 */
const ROUTES: { path: string; permission: Permission }[] = [
  { path: "/dashboard", permission: "dashboard.view" },
  { path: "/queue", permission: "queue.view" },
  { path: "/orders", permission: "orders.view" },
  { path: "/orders/new", permission: "orders.capture" },
  { path: "/orders/images", permission: "orders.view" },
  { path: "/orders/import", permission: "orders.import" },
  { path: "/orders/*/edit", permission: "orders.edit" },
  { path: "/exceptions", permission: "exceptions.view" },
  { path: "/approvals", permission: "approvals.view" },
  { path: "/invoices", permission: "finance.view" },
  { path: "/audit", permission: "audit.view" },
  { path: "/users", permission: "users.manage" },
];

const segments = (p: string) => p.split(/[?#]/)[0].split("/").filter(Boolean);

export function permissionForPath(path: string): Permission | undefined {
  const parts = segments(path);
  let best: { permission: Permission; depth: number } | undefined;
  for (const r of ROUTES) {
    const pattern = segments(r.path);
    if (pattern.length > parts.length) continue;
    // A literal segment beats `*` at the same depth ("/orders/new" over "/orders/*/…").
    if (!pattern.every((s, i) => s === "*" || s === parts[i])) continue;
    const depth = pattern.length * 2 - pattern.filter((s) => s === "*").length;
    if (!best || depth > best.depth) best = { permission: r.permission, depth };
  }
  return best?.permission;
}

export function canOpen(role: Role | undefined, path: string): boolean {
  const permission = permissionForPath(path);
  return !permission || can(role, permission);
}
