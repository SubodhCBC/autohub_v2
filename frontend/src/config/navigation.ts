import {
  BadgeCheck,
  ClipboardList,
  FileClock,
  GitCompareArrows,
  LayoutDashboard,
  Plug,
  ReceiptText,
  ScrollText,
  SlidersHorizontal,
  TriangleAlert,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/types/auth";
import { stripPortal } from "@/lib/portal";
import { canOpen } from "@/domain/permissions";

/** Live counts shown as sidebar badges, computed from the shared database. */
export type BadgeKey = "exceptions" | "approvals" | "queue";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Roles whose menu shows this item here (placement). Access itself comes from domain/permissions. */
  roles: Role[];
  badge?: BadgeKey;
};

export type NavSection = { title?: string; items: NavItem[] };

const ALL: Role[] = ["admin", "employee", "finance", "checker"];

/**
 * One navigation for the whole product; each role sees its slice. Shared screens
 * (Orders, Exceptions…) are the same pages for every role — only actions differ.
 * Hrefs are portal-less ("/orders"); links resolve them into the viewer's portal
 * ("/employee/orders") — see lib/portal.
 */
export const NAVIGATION: NavSection[] = [
  {
    items: [
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, roles: ALL },
      { label: "My Work Queue", href: "/queue", icon: FileClock, roles: ["employee", "finance"], badge: "queue" },
      { label: "Approvals", href: "/approvals", icon: BadgeCheck, roles: ["checker"], badge: "approvals" },
    ],
  },
  {
    title: "Operations",
    items: [
      { label: "Orders", href: "/orders", icon: ClipboardList, roles: ALL },
      { label: "Exceptions", href: "/exceptions", icon: TriangleAlert, roles: ALL, badge: "exceptions" },
      { label: "Approvals", href: "/approvals", icon: BadgeCheck, roles: ["admin"], badge: "approvals" },
    ],
  },
  {
    title: "Finance",
    items: [
      { label: "Invoices & Payments", href: "/finance", icon: ReceiptText, roles: ["admin", "finance"] },
      { label: "Reconciliation", href: "/reconciliation", icon: GitCompareArrows, roles: ["admin", "finance"] },
    ],
  },
  {
    title: "Governance",
    items: [
      { label: "Audit Trail", href: "/audit", icon: ScrollText, roles: ["admin", "finance", "checker"] },
      { label: "Users & Roles", href: "/users", icon: Users, roles: ["admin"] },
      { label: "Business Rules", href: "/rules", icon: SlidersHorizontal, roles: ["admin"] },
      { label: "Integrations", href: "/integrations", icon: Plug, roles: ["admin"] },
    ],
  },
];

export function navigationFor(role?: Role): NavSection[] {
  return NAVIGATION.map((section) => ({
    ...section,
    items: section.items.filter((item) => role && item.roles.includes(role) && canOpen(role, item.href)),
  })).filter((section) => section.items.length > 0);
}

/** Title for the header, from the current path (with or without the portal prefix). */
export function titleFor(fullPath: string) {
  const pathname = stripPortal(fullPath);
  for (const s of NAVIGATION) {
    for (const i of s.items) if (pathname === i.href || pathname.startsWith(`${i.href}/`)) return i.label;
  }
  return "Autohub";
}
