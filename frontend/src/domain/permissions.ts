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
 * - Admin:         oversight and configuration. Sees everything, manages users,
 *                  rules and integrations; runs no order workflow step itself.
 * - Employee:      operations. Captures and validates orders, prices them, sends
 *                  invoice instructions, requests release, issues delivery.
 * - Finance:       invoices, payments, reconciliation.
 * - Maker-Checker: second sign-off on charge overrides and vehicle releases.
 *
 * Evidence documents: every role can open them (`evidence.view`) — checkers
 * need them to sign off releases, finance for billing and remittances, admin
 * for oversight. Only employees and finance attach them (`attach_evidence`).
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
  | "exceptions.view"
  | "evidence.view"
  | "approvals.view"
  | "approvals.decide"
  | "finance.view"
  | "finance.export"
  | "reconciliation.view"
  | "reconciliation.run"
  | "reconciliation.export"
  | "audit.view"
  | "audit.export"
  | "users.manage"
  | "rules.manage"
  | "integrations.manage";

const MATRIX: Record<Role, readonly Permission[]> = {
  admin: [
    "dashboard.view",
    "orders.view",
    "orders.export",
    "exceptions.view",
    "evidence.view",
    "approvals.view",
    "finance.view",
    "finance.export",
    "reconciliation.view",
    "reconciliation.export",
    "audit.view",
    "audit.export",
    "users.manage",
    "rules.manage",
    "integrations.manage",
  ],
  employee: ["dashboard.view", "queue.view", "orders.view", "orders.capture", "orders.edit", "orders.import", "orders.export", "exceptions.view", "evidence.view"],
  finance: [
    "dashboard.view",
    "queue.view",
    "orders.view",
    "orders.export",
    "exceptions.view",
    "evidence.view",
    "finance.view",
    "finance.export",
    "reconciliation.view",
    "reconciliation.run",
    "reconciliation.export",
    "audit.view",
    "audit.export",
  ],
  checker: ["dashboard.view", "orders.view", "orders.export", "exceptions.view", "evidence.view", "approvals.view", "approvals.decide", "audit.view", "audit.export"],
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
 * Page access by path (portal prefix removed). Longest matching prefix wins;
 * a path with no entry is open to every signed-in role.
 */
const ROUTES: { path: string; permission: Permission }[] = [
  { path: "/dashboard", permission: "dashboard.view" },
  { path: "/queue", permission: "queue.view" },
  { path: "/orders", permission: "orders.view" },
  { path: "/orders/new", permission: "orders.capture" },
  { path: "/orders/import", permission: "orders.import" },
  { path: "/exceptions", permission: "exceptions.view" },
  { path: "/approvals", permission: "approvals.view" },
  { path: "/finance", permission: "finance.view" },
  { path: "/reconciliation", permission: "reconciliation.view" },
  { path: "/audit", permission: "audit.view" },
  { path: "/users", permission: "users.manage" },
  { path: "/rules", permission: "rules.manage" },
  { path: "/integrations", permission: "integrations.manage" },
];

export function permissionForPath(path: string): Permission | undefined {
  let best: (typeof ROUTES)[number] | undefined;
  for (const r of ROUTES) {
    if ((path === r.path || path.startsWith(`${r.path}/`)) && (!best || r.path.length > best.path.length)) best = r;
  }
  return best?.permission;
}

export function canOpen(role: Role | undefined, path: string): boolean {
  const permission = permissionForPath(path);
  return !permission || can(role, permission);
}
