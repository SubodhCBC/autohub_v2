import {
  BadgeCheck,
  CarFront,
  ClipboardList,
  FileClock,
  ImageOff,
  Images,
  LayoutDashboard,
  ReceiptText,
  ScrollText,
  TriangleAlert,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/types/auth";
import { stripPortal } from "@/lib/portal";
import { canOpen } from "@/domain/permissions";

/** Live counts shown as sidebar badges, computed from the shared database. */
export type BadgeKey = "exceptions" | "approvals" | "queue" | "missing_images" | "covered_images";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Roles whose menu shows this item here (placement). Access itself comes from domain/permissions. */
  roles: Role[];
  badge?: BadgeKey;
};

export type NavSection = { title?: string; items: NavItem[] };

/** Autohub staff — "everyone" for a menu item means every team, not the buyer. */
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
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, roles: [...ALL, "customer"] },
      { label: "My work queue", href: "/queue", icon: FileClock, roles: ["employee", "finance"], badge: "queue" },
      { label: "Approvals", href: "/approvals", icon: BadgeCheck, roles: ["checker"], badge: "approvals" },
      // The buyer's whole menu, beside Dashboard: the orders placed for them.
      { label: "My orders", href: "/orders", icon: CarFront, roles: ["customer"] },
    ],
  },
  {
    // The Checker's approved vehicles are orders, not requests: once it signs one off the vehicle is
    // Cleared for release and then Released, so the list belongs here and carries no count — nothing
    // in it is waiting for the Checker.
    title: "Order",
    items: [{ label: "Approved vehicles", href: "/orders", icon: BadgeCheck, roles: ["checker"] }],
  },
  {
    title: "Operations",
    items: [
      // The checker works from Approvals (Pending approvals), like the other roles' work queue.
      { label: "Orders", href: "/orders", icon: ClipboardList, roles: ["admin", "employee", "finance"] },
      { label: "Exceptions", href: "/exceptions", icon: TriangleAlert, roles: ALL, badge: "exceptions" },
    ],
  },
  {
    title: "Finance",
    items: [
      // Finance works from My work queue (Generate invoice · Awaiting payment · Clear payment).
      { label: "Invoices & payments", href: "/invoices", icon: ReceiptText, roles: ["admin"] },
    ],
  },
  {
    title: "Governance",
    items: [
      { label: "Audit trail", href: "/audit", icon: ScrollText, roles: ALL },
      { label: "Missing Images", href: "/orders/images?tab=missing", icon: ImageOff, roles: ALL, badge: "missing_images" },
      { label: "Orders with Images", href: "/orders/images?tab=covered", icon: Images, roles: ALL, badge: "covered_images" },
    ],
  },
  {
    title: "Setup",
    items: [
      { label: "Users & roles", href: "/users", icon: Users, roles: ["admin"] },
    ],
  },
];

export function navigationFor(role?: Role): NavSection[] {
  return NAVIGATION.map((section) => ({
    ...section,
    items: section.items.filter((item) => role && item.roles.includes(role) && canOpen(role, item.href)),
  })).filter((section) => section.items.length > 0);
}

/**
 * Title for the header, from the current path (with or without the portal prefix). Pass the role
 * where one path is named differently per role (/orders is "Approved vehicles" for the Checker).
 */
export function titleFor(fullPath: string, role?: Role) {
  const pathname = stripPortal(fullPath).split("?")[0];
  if (pathname === "/orders/images" || pathname.startsWith("/orders/images/")) return "Bulk upload images";
  const sections = role ? navigationFor(role) : NAVIGATION;
  for (const s of sections) {
    for (const i of s.items) {
      const base = i.href.split("?")[0];
      if (pathname === base || pathname.startsWith(`${base}/`)) return i.label;
    }
  }
  return "Autohub";
}
