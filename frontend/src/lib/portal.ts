import type { Role } from "@/types/auth";

/**
 * Each role has its own portal, the first URL segment:
 *   /admin/dashboard, /employee/orders/AH-24990, /finance/reconciliation, /checker/approvals,
 *   /customer/orders …
 * The pages are shared; the portal decides whose workspace you are in. The customer portal is
 * the buyer's own: it reuses the same routes but every screen reads only their orders
 * (domain/customers).
 */
export const PORTALS = ["admin", "employee", "finance", "checker", "customer"] as const satisfies readonly Role[];

export function isPortal(value: unknown): value is Role {
  return typeof value === "string" && (PORTALS as readonly string[]).includes(value);
}

/** Paths that live outside the portals. */
const PUBLIC = ["/login", "/register"];

/** Prefix an in-app path with the portal: ("/orders/AH-1", "employee") → "/employee/orders/AH-1". */
export function portalHref(path: string, portal: Role | undefined): string {
  if (!portal || !path.startsWith("/") || path.startsWith("//")) return path;
  if (PUBLIC.some((p) => path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}?`))) return path;
  const first = path.split(/[/?#]/)[1];
  if (isPortal(first)) return path;
  return `/${portal}${path === "/" ? "" : path}`;
}

/** Drop the portal segment: "/employee/orders/AH-1" → "/orders/AH-1". */
export function stripPortal(pathname: string): string {
  const first = pathname.split("/")[1];
  if (!isPortal(first)) return pathname;
  return pathname.slice(first.length + 1) || "/";
}

/** Home page of a portal. */
export function portalHome(role: Role) {
  return `/${role}/dashboard`;
}
