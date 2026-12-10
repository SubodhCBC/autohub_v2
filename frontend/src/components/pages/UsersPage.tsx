"use client";

import { motion } from "framer-motion";
import { cardSurface } from "@/lib/surfaces";
import { maybeCountUp } from "@/components/motion/CountUp";
import { can, PermissionError, type Permission } from "@/domain/permissions";
import { useMemo, useState, type ReactNode } from "react";
import {
  BadgeCheck,
  Briefcase,
  CarFront,
  KeyRound,
  Shield,
  Trash2,
  Users,
  Check,
  Copy,
  Link2,
  Mail,
  MailCheck,
  MapPin,
  Pencil,
  Phone,
  RotateCcw,
  ShieldCheck,
  User,
  UserPlus,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Input } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/domain/ConfirmDialogs";
import { toast } from "@/components/ui/Toast";
import { RoleBadge, UserStatusBadge } from "@/components/domain/badges";
import { NoAccess } from "./NoAccess";
import { ACTIONS, WorkflowError } from "@/domain/workflow";
import { nextEmployeeId } from "@/domain/selectors";
import { removeUser, update } from "@/store/db";
import { dateTime, relative } from "@/lib/format";
import Link from "@/components/layout/PortalLink";
import { useSearchParams } from "next/navigation";
import { usePortalRouter } from "@/hooks/usePortal";
import { SIGN_IN_ROLES, ROLE_LABELS, type Role, type SessionUser } from "@/types/auth";
import { buildCustomerAccount, resetCustomerAccess } from "@/domain/customers";
import type { Database, StaffUser } from "@/types/domain";

/**
 * Admins invite operational roles; admin accounts are provisioned separately. A buyer can be
 * invited too — Create order opens their account automatically, so this is for the buyer whose
 * order carried no email, or who needs their access sent again.
 */
const INVITABLE: Role[] = ["employee", "finance", "checker", "customer"];

/** A buyer's account: no staff number, no work address, and a temporary password instead of a link. */
const isBuyer = (role: Role) => role === "customer";

const ROLE_CARDS: Record<string, { icon: ReactNode; blurb: string }> = {
  admin: { icon: <Shield />, blurb: "Oversees the workspace — users, rules, orders and deletions" },
  employee: { icon: <Briefcase />, blurb: "Captures orders and works the queue" },
  finance: { icon: <Wallet />, blurb: "Invoices, payments and payment clearing" },
  checker: { icon: <BadgeCheck />, blurb: "Risk checks before the PO and release clearance" },
  customer: { icon: <CarFront />, blurb: "A buyer — follows the orders placed for them, nothing else" },
};

const EMPTY_INVITE = {
  name: "",
  email: "",
  phone: "",
  role: "employee" as Role,
  title: "",
  street: "",
  suburb: "",
  city: "",
  region: "",
  postcode: "",
  country: "New Zealand",
};

const EMAIL_RE = /^\S+@\S+\.\S+$/;
const PHONE_RE = /^\+?[\d\s()-]{7,20}$/;

/** The user's fields — one form for Invite a user and Edit user, so both always ask for the same things. */
type UserForm = typeof EMPTY_INVITE;

/**
 * Staff — name, a valid work email and phone, street, city, postcode and country.
 * A buyer is not an employee: all Autohub needs is who they are and where to email them.
 */
const userFormValid = (v: UserForm) =>
  isBuyer(v.role)
    ? !!v.name.trim() && EMAIL_RE.test(v.email.trim()) && (!v.phone.trim() || PHONE_RE.test(v.phone.trim()))
    : !!v.name.trim() && EMAIL_RE.test(v.email.trim()) && PHONE_RE.test(v.phone.trim()) && !!v.street.trim() && !!v.city.trim() && !!v.postcode.trim() && !!v.country.trim();

/** A saved user as form values (Edit user starts from these). */
const formOf = (u: StaffUser): UserForm => ({
  name: u.name,
  email: u.email,
  phone: u.phone ?? "",
  role: u.role,
  title: u.title,
  street: u.address?.street ?? "",
  suburb: u.address?.suburb ?? "",
  city: u.address?.city ?? "",
  region: u.address?.region ?? "",
  postcode: u.address?.postcode ?? "",
  country: u.address?.country ?? "New Zealand",
});

/** The dialogs' cool-grey canvas behind the white section cards (bleeds to the modal edges). */
const CANVAS = "-mx-5 -my-6 space-y-4 bg-[#f2f4f7] px-4 py-5 sm:-mx-7 sm:px-6";

/** A white section card with an icon header — the same look in Invite, Edit and View user. */
function UserSection({ icon, title, caption, aside, children, className }: { icon: ReactNode; title: string; caption?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04),0_4px_12px_-8px_rgb(16_24_40/0.08)]", className)}>
      <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-ink-600 ring-1 ring-slate-200 ring-inset [&_svg]:size-4">{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold text-ink-900">{title}</p>
          {caption && <p className="text-caption">{caption}</p>}
        </div>
        {aside}
      </header>
      <div className="px-4 py-4 sm:px-5">{children}</div>
    </section>
  );
}

/** A role as a card: tone icon tile, name and what the role does. */
function RoleCard({ role, active, locked, onClick }: { role: Role; active: boolean; locked?: boolean; onClick?: () => void }) {
  const tone = ROLE_TONE[role];
  const body = (
    <>
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl [&_svg]:size-[18px]", tone.chip)}>{ROLE_CARDS[role]?.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-semibold text-ink-900">{ROLE_LABELS[role]}</span>
        <span className="text-caption mt-0.5 block">{ROLE_CARDS[role]?.blurb}</span>
      </span>
      {locked ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-ink-500">
          <KeyRound className="size-3" /> Fixed
        </span>
      ) : (
        <span
          aria-hidden
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded-full ring-1 ring-inset transition-colors duration-200",
            active ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-transparent ring-slate-300 group-hover:ring-slate-400",
          )}
        >
          <Check className="size-3" strokeWidth={3} />
        </span>
      )}
    </>
  );
  const cls = cn(
    "group relative flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-[border-color,box-shadow,background-color] duration-200",
    active ? "border-brand-300 bg-white shadow-[0_0_0_3px_rgb(229_39_26/0.08),0_6px_16px_-10px_rgb(16_24_40/0.2)]" : "border-slate-200 bg-white hover:border-slate-300 hover:shadow-[0_6px_16px_-10px_rgb(16_24_40/0.18)]",
  );
  return locked ? (
    <div className={cls}>{body}</div>
  ) : (
    <button type="button" role="radio" aria-checked={active} onClick={onClick} className={cn(cls, "active:scale-[0.99]")}>
      {body}
    </button>
  );
}

/**
 * Role · Personal & contact · Address — the same section cards, fields and order in Invite and Edit user.
 * `lockedRole` (Edit user): only the user's own role, as in the listing; it isn't changed here.
 */
function UserFormFields({ value, onChange, lockedRole }: { value: UserForm; onChange: (v: UserForm) => void; lockedRole?: boolean }) {
  const set = (k: keyof UserForm) => (e: { target: { value: string } }) => onChange({ ...value, [k]: e.target.value });
  const buyer = isBuyer(value.role);
  return (
    <>
      <UserSection icon={<Shield />} title="Role" caption={lockedRole ? "Set when the user was invited" : "What they can do in Autohub"}>
        {lockedRole ? (
          <RoleCard role={value.role} active locked />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label="Role">
            {INVITABLE.map((r) => (
              <RoleCard key={r} role={r} active={value.role === r} onClick={() => onChange({ ...value, role: r })} />
            ))}
          </div>
        )}
      </UserSection>

      <UserSection icon={<User />} title={buyer ? "Buyer & contact" : "Personal & contact"} caption={buyer ? "Who they are, and where their sign-in details go" : "How the team reaches them"}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={buyer ? "Contact name" : "Full name"} required>
            <Input leftIcon={<User />} value={value.name} onChange={set("name")} placeholder={buyer ? "e.g. Ben Harris" : "e.g. Kahu Mitchell"} autoComplete="name" />
          </Field>
          <Field label={buyer ? "Company" : "Job title"} hint={buyer ? "Shown as the buyer on their orders." : undefined}>
            <Input leftIcon={<Briefcase />} value={value.title} onChange={set("title")} placeholder={buyer ? "e.g. Harbourview Motors" : "e.g. Logistics Coordinator"} />
          </Field>
          <Field label={buyer ? "Email" : "Work email"} required hint={buyer ? "The address on their orders — it's what they sign in with." : undefined}>
            <Input leftIcon={<Mail />} type="email" value={value.email} onChange={set("email")} placeholder={buyer ? "orders@buyer.test" : "name@autohub.test"} autoComplete="email" />
          </Field>
          <Field label="Phone" required={!buyer}>
            <Input leftIcon={<Phone />} type="tel" value={value.phone} onChange={set("phone")} placeholder="+64 21 555 0142" autoComplete="tel" />
          </Field>
        </div>
      </UserSection>

      {/* A buyer's address belongs on their order, not on their login. */}
      {!buyer && (
      <UserSection icon={<MapPin />} title="Address" caption="Work address">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Street address" required className="sm:col-span-2 lg:col-span-3">
            <Input leftIcon={<MapPin />} value={value.street} onChange={set("street")} placeholder="e.g. 24 Quay Street, Level 3" autoComplete="street-address" />
          </Field>
          <Field label="Suburb">
            <Input value={value.suburb} onChange={set("suburb")} placeholder="e.g. Auckland CBD" />
          </Field>
          <Field label="City" required>
            <Input value={value.city} onChange={set("city")} placeholder="e.g. Auckland" autoComplete="address-level2" />
          </Field>
          <Field label="Region">
            <Input value={value.region} onChange={set("region")} placeholder="e.g. Auckland" autoComplete="address-level1" />
          </Field>
          <Field label="Postcode" required>
            <Input value={value.postcode} onChange={set("postcode")} placeholder="e.g. 1010" autoComplete="postal-code" inputMode="numeric" />
          </Field>
          <Field label="Country" required>
            <Input value={value.country} onChange={set("country")} autoComplete="country-name" />
          </Field>
        </div>
      </UserSection>
      )}
    </>
  );
}

/** Who the dialog is about: avatar, name, title, employee ID and badges. */
function UserIdentity({ u, me }: { u: StaffUser; me?: SessionUser }) {
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_4px_12px_-8px_rgb(16_24_40/0.08)] sm:p-5">
      <Avatar name={u.name} size="lg" />
      <div className="min-w-0 flex-1">
        <p className="font-display text-[18px] leading-tight font-bold tracking-[-0.02em] text-ink-900">
          {u.name} {me && u.id === me.id && <span className="text-caption font-sans font-normal">(you)</span>}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-500">
          {u.title}
          <span className="rounded-md bg-slate-100 px-1.5 py-px font-mono text-[11px] font-semibold text-ink-600">{u.employeeId}</span>
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <RoleBadge role={u.role} />
          <UserStatusBadge status={u.status} />
          {u.mfa ? (
            <Badge variant="success" icon={<ShieldCheck />}>
              MFA enrolled
            </Badge>
          ) : (
            <Badge variant="neutral">MFA pending</Badge>
          )}
        </div>
      </div>
    </div>
  );
}

/** Areas shown in the access table — read straight from domain/permissions. */
const AREA_ROWS: [string, Permission][] = [
  ["Work queue", "queue.view"],
  ["Capture orders", "orders.capture"],
  ["Delete orders & media", "orders.delete"],
  ["View approvals", "approvals.view"],
  ["Decide approvals", "approvals.decide"],
  ["Invoices & payments", "finance.view"],
  ["Delete invoices & payments", "finance.delete"],
  ["Delete exceptions", "exceptions.delete"],
  ["Audit trail", "audit.view"],
  ["Users & roles", "users.manage"],
  ["Delete users", "users.delete"],
];

export function UsersPage() {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "users.manage")) return <NoAccess />;
  return <UsersView db={db} me={user} />;
}

function UsersView({ db, me }: { db: Database; me: SessionUser }) {
  // Two tabs: Users (the people) and Roles (what each role can do). Kept in the URL (?tab=roles).
  const router = usePortalRouter();
  const tab: "users" | "roles" = useSearchParams().get("tab") === "roles" ? "roles" : "users";
  const setTab = (t: "users" | "roles") => router.replace(t === "roles" ? "/users?tab=roles" : "/users");
  const [filter, setFilter] = useState<Role | "all">("all");
  const [q, setQ] = useState("");
  const [inviting, setInviting] = useState(false);
  const [form, setForm] = useState(EMPTY_INVITE);
  const inviteValid = userFormValid(form);
  const [invited, setInvited] = useState<StaffUser | null>(null);
  const [editing, setEditing] = useState<StaffUser | null>(null);
  /** The user whose details are open (click a row). */
  const [viewing, setViewing] = useState<StaffUser | null>(null);
  const [deleting, setDeleting] = useState<StaffUser | null>(null);
  const [edit, setEdit] = useState<UserForm>(EMPTY_INVITE);

  const actor = { id: me.id, role: me.role };
  const canDeleteUsers = can(me.role, "users.delete");
  const activeAdmins = db.users.filter((u) => u.role === "admin" && u.status === "active").length;
  const canDeleteTarget = (u: StaffUser) => canDeleteUsers && u.id !== me.id && !(u.role === "admin" && u.status === "active" && activeAdmins <= 1);
  const lastActive = (id: string) => db.audit.find((e) => e.actorId === id)?.at;

  const staff = db.users;

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return staff
      .filter((u) => filter === "all" || u.role === filter)
      .filter((u) => !term || [u.name, u.email, u.title, u.employeeId ?? ""].some((v) => v.toLowerCase().includes(term)));
  }, [staff, filter, q]);
  const paged = usePaged(rows);

  function invite() {
    const email = form.email.trim().toLowerCase();
    if (db.users.some((u) => u.email === email)) {
      toast.error("Already a user", email);
      return;
    }
    // A buyer's account is the same one Create order opens: active, on a temporary password,
    // and made to choose their own at their first sign-in (domain/customers).
    if (isBuyer(form.role)) {
      const buyer = buildCustomerAccount(db, actor, { name: form.name, email, company: form.title, phone: form.phone });
      update(actor, "Customer portal access sent", `${buyer.title} · ${buyer.email}`, (d) => d.users.push(buyer), "users.manage");
      setInviting(false);
      setForm(EMPTY_INVITE);
      setInvited(buyer);
      return;
    }
    const newUser: StaffUser = {
      id: `usr_${crypto.randomUUID().slice(0, 8)}`,
      employeeId: nextEmployeeId(db),
      name: form.name.trim(),
      email,
      role: form.role,
      title: form.title.trim() || ROLE_LABELS[form.role],
      phone: form.phone.trim(),
      address: {
        street: form.street.trim(),
        suburb: form.suburb.trim() || undefined,
        city: form.city.trim(),
        region: form.region.trim() || undefined,
        postcode: form.postcode.trim(),
        country: form.country.trim(),
      },
      status: "invited",
      mfa: false,
      inviteToken: crypto.randomUUID().replace(/-/g, ""),
      invitedAt: new Date().toISOString(),
      invitedBy: me.id,
    };
    update(actor, "User invited", `${newUser.name} · ${ROLE_LABELS[newUser.role]}`, (d) => d.users.push(newUser), "users.manage");
    setInviting(false);
    setForm(EMPTY_INVITE);
    setInvited(newUser);
  }

  const inviteLink = (u: StaffUser) => `${typeof window === "undefined" ? "" : window.location.origin}/login/activate?token=${u.inviteToken}`;

  /** Buyer lost their password (or never got the email): issue a new temporary one. */
  function resendAccess(u: StaffUser) {
    let next: StaffUser | undefined;
    update(actor, "Customer portal access re-sent", `${u.title} · ${u.email}`, (d) => {
      const account = d.users.find((x) => x.id === u.id);
      if (!account) return;
      resetCustomerAccess(account);
      next = account;
    }, "users.manage");
    if (next) setInvited({ ...next });
  }

  function copyLink(u: StaffUser) {
    navigator.clipboard?.writeText(inviteLink(u)).then(
      () => toast.success("Activation link copied", u.email),
      () => toast.error("Couldn't copy", "Copy the link from the dialog instead."),
    );
  }

  function revoke(u: StaffUser) {
    update(actor, "Invitation revoked", `${u.name} · ${u.email}`, (d) => {
      d.users = d.users.filter((x) => x.id !== u.id);
    }, "users.manage");
    toast.success("Invitation revoked", u.email);
  }

  function openEdit(u: StaffUser) {
    setEdit(formOf(u));
    setEditing(u);
  }

  function saveEdit() {
    if (!editing) return;
    const email = edit.email.trim().toLowerCase();
    if (email !== editing.email && db.users.some((u) => u.id !== editing.id && u.email === email)) {
      toast.error("Email already in use", email);
      return;
    }
    const before = formOf(editing);
    const after: UserForm = { ...edit, email };
    const LABEL: Record<keyof UserForm, string> = {
      name: "name", email: "email", phone: "phone", role: "role", title: "title",
      street: "street", suburb: "suburb", city: "city", region: "region", postcode: "postcode", country: "country",
    };
    const changes = (Object.keys(LABEL) as (keyof UserForm)[])
      .filter((k) => String(after[k]).trim() !== String(before[k]).trim())
      .map((k) => (k === "role" ? `role ${ROLE_LABELS[before.role]} → ${ROLE_LABELS[after.role]}` : `${LABEL[k]} → ${String(after[k]).trim() || "—"}`));
    if (!changes.length) {
      setEditing(null);
      return;
    }
    update(actor, after.role !== before.role ? "Role changed" : "User updated", `${editing.name}: ${changes.join(", ")}`, (d) => {
      const t = d.users.find((x) => x.id === editing.id);
      if (!t) return;
      Object.assign(t, {
        name: after.name.trim(),
        email,
        title: after.title.trim() || ROLE_LABELS[after.role],
        role: after.role,
        phone: after.phone.trim(),
        address: {
          street: after.street.trim(),
          suburb: after.suburb.trim() || undefined,
          city: after.city.trim(),
          region: after.region.trim() || undefined,
          postcode: after.postcode.trim(),
          country: after.country.trim(),
        },
      });
    }, "users.manage");
    toast.success("User updated", changes.length > 3 ? `${changes.length} changes saved` : changes.join(" · "));
    setEditing(null);
  }

  function resetMfa(u: StaffUser) {
    update(actor, "MFA reset", `${u.name} must re-enrol an authenticator at next sign-in`, (d) => {
      const t = d.users.find((x) => x.id === u.id);
      if (t) t.mfa = false;
    }, "users.manage");
    toast.success("Authenticator reset", `${u.name} will scan a new QR code at next sign-in.`);
    setEditing(null);
  }

  function setStatus(u: StaffUser, status: StaffUser["status"]) {
    update(actor, status === "suspended" ? "User suspended" : "User reactivated", u.name, (d) => {
      const t = d.users.find((x) => x.id === u.id);
      if (t) t.status = status;
    }, "users.manage");
    toast.success(status === "suspended" ? "Access suspended" : "Access restored", u.name);
  }

  return (
    <>
      <PageIntro
        title="Users & roles"
        actions={
          <Button leftIcon={<UserPlus />} onClick={() => setInviting(true)}>
            Invite user
          </Button>
        }
      />

      {/* Users · Roles — a segmented control: a soft tray with a raised white panel that slides to the active tab */}
      <div
        role="tablist"
        aria-label="Users and roles"
        className="mb-6 inline-flex w-full gap-1 rounded-2xl bg-slate-100/80 p-1.5 ring-1 ring-slate-200/70 ring-inset sm:w-auto"
      >
        {(
          [
            { id: "users", label: "Users", sub: "People & access", icon: <Users />, count: staff.length },
            { id: "roles", label: "Roles", sub: "Permissions by role", icon: <KeyRound />, count: SIGN_IN_ROLES.length },
          ] as const
        ).map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={cn(
                "group relative flex flex-1 items-center gap-3 rounded-xl px-3.5 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 sm:min-w-[232px] sm:flex-none sm:px-4",
                !active && "transition-colors duration-200 hover:bg-white/60",
              )}
            >
              {active && (
                <motion.span
                  layoutId="users-roles-tab"
                  aria-hidden
                  className="absolute inset-0 rounded-xl bg-white shadow-[0_1px_2px_rgb(16_24_40/0.06),0_6px_16px_-6px_rgb(16_24_40/0.14)] ring-1 ring-slate-200/80"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                />
              )}
              <span
                className={cn(
                  "relative flex size-9 shrink-0 items-center justify-center rounded-[10px] transition-all duration-200 [&_svg]:size-[17px]",
                  active
                    ? "bg-brand-600 text-white shadow-[0_4px_10px_-3px_rgb(229_39_26/0.45)]"
                    : "bg-white text-ink-400 ring-1 ring-slate-200 ring-inset group-hover:text-ink-700",
                )}
              >
                {t.icon}
              </span>
              <span className="relative min-w-0 flex-1">
                <span className="flex items-center justify-between gap-3">
                  <span className={cn("text-[14px] font-semibold tracking-[-0.01em] transition-colors duration-200", active ? "text-ink-900" : "text-ink-500 group-hover:text-ink-800")}>
                    {t.label}
                  </span>
                  <span
                    className={cn(
                      "min-w-6 rounded-md px-1.5 text-center text-[11px] leading-[20px] font-semibold tabular-nums transition-colors duration-200",
                      active ? "bg-slate-900 text-white" : "bg-slate-200/70 text-ink-500",
                    )}
                  >
                    {t.count}
                  </span>
                </span>
                <span className={cn("hidden text-[11.5px] transition-colors duration-200 sm:block", active ? "text-ink-500" : "text-ink-400")}>{t.sub}</span>
              </span>
            </button>
          );
        })}
      </div>

      {tab === "roles" ? (
        <RolesTab db={db} />
      ) : (
      <div className="space-y-6">
        <div>
          <TableCard
            tabs={
<StatusTabs
                value={filter}
                onChange={(v) => {
                  setFilter(v);
                  paged.setPage(1);
                }}
                items={[{ value: "all", label: "All", count: staff.length }, ...SIGN_IN_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r], count: staff.filter((u) => u.role === r).length }))]}
              />
            }
            toolbar={
              <>
                <TableSearch value={q} onChange={setQ} placeholder="Search name, email, title…" />
              </>
            }
            footer={<Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="users" />}
          >
            <Table>
              <THead>
                <tr>
                  <TH>User</TH>
                  <TH>Role</TH>
                  <TH>MFA</TH>
                  <TH>Status</TH>
                  <TH>Last active</TH>
                  <TH align="right">Access</TH>
                </tr>
              </THead>
              <TBody>
                {paged.items.map((u) => {
                  const seen = lastActive(u.id);
                  return (
                    <TR key={u.id} interactive onClick={() => setViewing(u)} className="cursor-pointer">
                      <TD>
                        <div className="flex items-center gap-3">
                          <Avatar name={u.name} size="md" />
                          <div className="min-w-0">
                            <p className="font-medium text-ink-800">
                              {u.name} {u.id === me.id && <span className="text-caption">(you)</span>}
                            </p>
                            <p className="text-caption truncate">
                              <span className="font-mono text-[11.5px] text-ink-600">{u.employeeId}</span> · {u.title} · {u.email}
                            </p>
                          </div>
                        </div>
                      </TD>
                      <TD>
                        <RoleBadge role={u.role} />
                      </TD>
                      <TD>{u.mfa ? <Badge variant="success" icon={<ShieldCheck />}>Enrolled</Badge> : <Badge variant="neutral">Pending</Badge>}</TD>
                      <TD>
                        <UserStatusBadge status={u.status} />
                      </TD>
                      <TD className="whitespace-nowrap">{seen ? relative(seen) : "—"}</TD>
                      <TD align="right" onClick={(e) => e.stopPropagation()}>
                        {u.id === me.id ? null : u.status === "invited" ? (
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="secondary" leftIcon={<Link2 />} onClick={() => copyLink(u)}>
                              Copy link
                            </Button>
                            <Button size="sm" variant="secondary" className="text-red-600 hover:text-red-700" onClick={() => revoke(u)}>
                              Revoke
                            </Button>
                          </div>
                        ) : u.status === "suspended" ? (
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="secondary" onClick={() => setStatus(u, "active")}>
                              Reactivate
                            </Button>
                            {canDeleteTarget(u) && (
                              <Button
                                size="sm"
                                variant="ghost"
                                leftIcon={<Trash2 />}
                                aria-label={`Delete ${u.name}`}
                                onClick={() => setDeleting(u)}
                                className="text-red-600 hover:bg-red-50 hover:text-red-700"
                              >
                                Delete
                              </Button>
                            )}
                          </div>
                        ) : (
                          <div className="flex justify-end gap-1.5">
                            {isBuyer(u.role) && (
                              <Button size="sm" variant="secondary" leftIcon={<KeyRound />} onClick={() => resendAccess(u)}>
                                Re-send access
                              </Button>
                            )}
                            <Button size="sm" variant="secondary" leftIcon={<Pencil />} onClick={() => openEdit(u)}>
                              Edit
                            </Button>
                            <Button size="sm" variant="secondary" className="text-red-600 hover:text-red-700" onClick={() => setStatus(u, "suspended")}>
                              Suspend
                            </Button>
                            {canDeleteTarget(u) && (
                              <Button
                                size="sm"
                                variant="ghost"
                                leftIcon={<Trash2 />}
                                aria-label={`Delete ${u.name}`}
                                onClick={() => setDeleting(u)}
                                className="text-red-600 hover:bg-red-50 hover:text-red-700"
                              >
                                Delete
                              </Button>
                            )}
                          </div>
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableCard>
        </div>

      </div>
      )}

      <UserDetails
        db={db}
        user={viewing ? (db.users.find((x) => x.id === viewing.id) ?? viewing) : null}
        me={me}
        onClose={() => setViewing(null)}
        onEdit={(u) => {
          setViewing(null);
          openEdit(u);
        }}
        canDelete={viewing ? canDeleteTarget(viewing) : false}
        onDelete={(u) => {
          setViewing(null);
          setDeleting(u);
        }}
      />

      {deleting && (
        <ConfirmDialog
          open
          onClose={() => setDeleting(null)}
          onYes={() => {
            try {
              removeUser(actor, deleting.id);
              toast.success("User deleted", `${deleting.name} · ${deleting.email}`);
              setDeleting(null);
            } catch (e) {
              toast.error("Couldn't delete user", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
            }
          }}
          icon={<Trash2 />}
          tone="danger"
          title={`Delete user ${deleting.name}?`}
          body="This permanently removes their portal account and sign-in access. Existing orders and audit entries remain recorded."
          facts={[
            { label: "Name", value: deleting.name },
            { label: "Email", value: deleting.email },
            { label: "Role", value: ROLE_LABELS[deleting.role] },
            { label: "ID", value: deleting.employeeId, mono: true },
          ]}
          yesLabel="Delete user"
        />
      )}

      <Modal
        open={inviting}
        onClose={() => setInviting(false)}
        title="Invite a user"
        description="They'll get a one-time activation link to set a password and enrol MFA."
        icon={<UserPlus />}
        size="xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setInviting(false)}>
              Cancel
            </Button>
            <Button leftIcon={<MailCheck />} onClick={invite} disabled={!inviteValid}>
              Send invitation
            </Button>
          </>
        }
      >
        <div className={CANVAS}>
          <UserFormFields value={form} onChange={setForm} />
        </div>
      </Modal>

      {/* Invitation created */}
      <Modal
        open={!!invited}
        onClose={() => setInvited(null)}
        title={invited && isBuyer(invited.role) ? "Portal access ready" : "Invitation ready"}
        description={invited ? `${invited.name} · ${ROLE_LABELS[invited.role]}` : undefined}
        icon={<MailCheck />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setInvited(null)}>
              Done
            </Button>
            {invited &&
              (isBuyer(invited.role) ? (
                <Button
                  leftIcon={<Copy />}
                  onClick={() =>
                    navigator.clipboard?.writeText(invited.tempPassword ?? "").then(
                      () => toast.success("Temporary password copied", invited.email),
                      () => toast.error("Couldn't copy", "Copy it from the dialog instead."),
                    )
                  }
                >
                  Copy password
                </Button>
              ) : (
                <Button leftIcon={<Copy />} onClick={() => copyLink(invited)}>
                  Copy activation link
                </Button>
              ))}
          </>
        }
      >
        {/* A buyer signs in with a temporary password emailed to them — there is no activation link. */}
        {invited && isBuyer(invited.role) && (
          <div className="space-y-4">
            <p className="text-[13px] leading-relaxed text-ink-700">
              We&apos;ve emailed <span className="font-semibold text-ink-900">{invited.email}</span> their sign-in details. They sign in on the Customer tab and choose their own password straight away.
            </p>
            <div className="flex items-center gap-3 rounded-xl border border-sage-200 bg-sage-50/60 p-3">
              <KeyRound className="size-4 shrink-0 text-sage-700" />
              <div className="min-w-0">
                <p className="text-[11.5px] font-semibold tracking-[0.06em] text-sage-800 uppercase">Temporary password</p>
                <code className="font-mono text-[14px] font-semibold tracking-wide text-ink-900">{invited.tempPassword}</code>
              </div>
            </div>
            <ul className="space-y-1.5 text-[12.5px] text-ink-500">
              <li>• It stops working as soon as they set their own password.</li>
              <li>• They&apos;ll see the orders placed for {invited.email} — nothing else.</li>
              <li>• Lost it? Use &ldquo;Re-send access&rdquo; on their row for a new one.</li>
            </ul>
          </div>
        )}
        {invited && !isBuyer(invited.role) && (
          <div className="space-y-4">
            <p className="text-[13px] leading-relaxed text-ink-700">
              Send this one-time link to <span className="font-semibold text-ink-900">{invited.email}</span>. They&apos;ll set a password and enrol an authenticator app, then sign in on the {ROLE_LABELS[invited.role]} tab.
            </p>
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 pl-3">
              <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink-700">{inviteLink(invited)}</code>
              <a href={inviteLink(invited)} target="_blank" rel="noreferrer" className="shrink-0 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold text-brand-600 hover:bg-white">
                Open
              </a>
            </div>
            <ul className="space-y-1.5 text-[12.5px] text-ink-500">
              <li>• The link works once and can be revoked from this page.</li>
              <li>• Access starts only after MFA enrolment.</li>
            </ul>
          </div>
        )}
      </Modal>

      {/* Edit user — the same form as Invite a user, plus Security */}
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title="Edit user"
        description={editing ? `${editing.employeeId} · ${editing.email}` : undefined}
        icon={<Pencil />}
        size="xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button leftIcon={<Check />} onClick={saveEdit} disabled={!userFormValid(edit)}>
              Save changes
            </Button>
          </>
        }
      >
        {editing && (
          <div className={CANVAS}>
            <UserIdentity u={editing} />
            <UserFormFields value={edit} onChange={setEdit} lockedRole />
            <UserSection icon={<KeyRound />} title="Security" caption="Sign-in and authenticator">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className={cn("flex size-9 items-center justify-center rounded-full", editing.mfa ? "bg-sage-50 text-sage-600" : "bg-slate-100 text-ink-400")}>
                    <ShieldCheck className="size-[18px]" />
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold text-ink-900">Authenticator</p>
                    <p className="text-caption">{editing.mfa ? "Enrolled. Reset if the device is lost or replaced." : "Not enrolled yet."}</p>
                  </div>
                </div>
                <Button size="sm" variant="secondary" leftIcon={<RotateCcw />} onClick={() => resetMfa(editing)} disabled={!editing.mfa}>
                  Reset MFA
                </Button>
              </div>
            </UserSection>
          </div>
        )}
      </Modal>
    </>
  );
}

/**
 * Users & roles › a user's details: who they are, how to reach them, their account (status, MFA,
 * invited by and when, last active), what they've done in the workflow and their latest activity.
 */
function UserDetails({ db, user: u, me, onClose, onEdit, canDelete, onDelete }: { db: Database; user: StaffUser | null; me: SessionUser; onClose: () => void; onEdit: (u: StaffUser) => void; canDelete?: boolean; onDelete?: (u: StaffUser) => void }) {
  if (!u) return <Modal open={false} onClose={onClose} title="">{null}</Modal>;
  const events = db.audit.filter((e) => e.actorId === u.id);
  const last = u.lastActiveAt ?? events[0]?.at;
  const created = db.orders.filter((o) => o.ownerId === u.id);
  const exceptionsRaised = db.exceptions.filter((e) => e.raisedBy === u.id).length;
  const decided = db.approvals.filter((a) => a.decidedBy === u.id).length;
  const paymentsRecorded = db.orders.flatMap((o) => o.invoice?.payments ?? []).filter((x) => x.by === u.id).length;
  const addr = u.address ? [u.address.street, u.address.suburb, u.address.city, u.address.region, u.address.postcode, u.address.country].filter(Boolean).join(", ") : "";
  const facts: { label: string; value: number }[] =
    u.role === "employee"
      ? [
          { label: "Orders created", value: created.length },
          { label: "In progress", value: created.filter((o) => o.stage !== "released").length },
          { label: "Released", value: created.filter((o) => o.stage === "released").length },
        ]
      : u.role === "finance"
        ? [
            { label: "Invoices sent", value: db.orders.filter((o) => o.invoice?.postedBy === u.id).length },
            { label: "Payments recorded", value: paymentsRecorded },
            { label: "Exceptions raised", value: exceptionsRaised },
          ]
        : u.role === "checker"
          ? [
              { label: "Requests decided", value: decided },
              { label: "Approved", value: db.approvals.filter((a) => a.decidedBy === u.id && a.status === "approved").length },
              { label: "Exceptions raised", value: exceptionsRaised },
            ]
          : [
              { label: "Actions logged", value: events.length },
              { label: "Users invited", value: db.users.filter((x) => x.invitedBy === u.id).length },
              { label: "Exceptions raised", value: exceptionsRaised },
            ];
  const row = (label: string, value: ReactNode, mono?: boolean) => (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-[13px] text-ink-400">{label}</dt>
      <dd className={cn("min-w-0 text-right text-[13.5px] break-words text-ink-800", mono && "font-mono text-[12.5px] tracking-tight")}>{value}</dd>
    </div>
  );
  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title="User details"
      description={`${u.employeeId} · ${ROLE_LABELS[u.role]}`}
      icon={<User />}
      footer={
        <>
          {canDelete && onDelete && (
            <Button
              variant="secondary"
              leftIcon={<Trash2 />}
              onClick={() => onDelete(u)}
              className="mr-auto text-red-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
            >
              Delete user
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {u.id !== me.id && u.status === "active" && (
            <Button leftIcon={<Pencil />} onClick={() => onEdit(u)}>
              Edit user
            </Button>
          )}
        </>
      }
    >
      <div className={CANVAS}>
        {/* Who */}
        <UserIdentity u={u} me={me} />

        {/* Workflow at a glance */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {facts.map((f) => (
            <div key={f.label} className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-[border-color,box-shadow] duration-200 hover:border-slate-300 hover:shadow-[0_6px_16px_-10px_rgb(16_24_40/0.18)]">
              <p className="text-[10.5px] font-semibold tracking-[0.08em] text-ink-400 uppercase">{f.label}</p>
              <p className="font-display mt-1.5 text-[24px] leading-none font-bold tracking-[-0.02em] text-ink-900 tabular-nums">{maybeCountUp(f.value)}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <UserSection icon={<Mail />} title="Contact">
            <dl className="-my-1 divide-y divide-slate-100">
              {row("Employee ID", u.employeeId, true)}
              {row("Email", u.email)}
              {row("Phone", u.phone || <span className="text-ink-300">—</span>)}
              {row("Address", addr || <span className="text-ink-300">—</span>)}
            </dl>
          </UserSection>
          <UserSection icon={<KeyRound />} title="Account">
            <dl className="-my-1 divide-y divide-slate-100">
              {row("Role", <RoleBadge role={u.role} />)}
              {row("Status", <UserStatusBadge status={u.status} />)}
              {row("Invited", u.invitedAt ? `${dateTime(u.invitedAt)}${u.invitedBy ? ` · by ${db.users.find((x) => x.id === u.invitedBy)?.name ?? "—"}` : ""}` : <span className="text-ink-300">Set up with the workspace</span>)}
              {row("Last active", last ? `${dateTime(last)} · ${relative(last)}` : <span className="text-ink-300">Not yet</span>)}
            </dl>
          </UserSection>
        </div>

        {/* Latest activity */}
        <UserSection
          icon={<Users />}
          title="Latest activity"
          aside={
            events.length > 0 ? (
              <Link href="/audit" className="shrink-0 text-[12.5px] font-semibold text-brand-600 hover:text-brand-700">
                Audit trail →
              </Link>
            ) : undefined
          }
        >
          {events.length === 0 ? (
            <p className="text-[13px] text-ink-400">No activity yet.</p>
          ) : (
            <ol className="relative space-y-3 before:absolute before:top-1.5 before:bottom-1.5 before:left-[4px] before:w-px before:bg-slate-200">
              {events.slice(0, 6).map((e, i) => (
                <li key={e.id} className="relative flex items-start gap-3 pl-5">
                  <span className={cn("absolute top-1.5 left-0 size-[9px] rounded-full ring-2 ring-white", i === 0 ? "bg-brand-500" : "bg-slate-300")} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink-800">
                      {e.action}
                      {e.orderId && <span className="font-normal text-ink-500"> · {e.orderId}</span>}
                    </p>
                    {e.detail && <p className="truncate text-[12px] text-ink-400">{e.detail}</p>}
                  </div>
                  <span className="shrink-0 text-[12px] text-ink-400" title={dateTime(e.at)}>
                    {relative(e.at)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </UserSection>
      </div>
    </Modal>
  );
}

/** Some action labels read as audit-trail entries; on the Roles tab they're things the role does. */
const DOING: Record<string, string> = { save_shipping: "Save shipping details", mark_high_risk: "Mark highest risk" };

/** Each role's tone: icon chip and accents. */
const ROLE_TONE: Record<Role, { chip: string; ring: string }> = {
  // Buyers aren't staff — their accounts are opened by Create order, not invited here.
  customer: { chip: "bg-slate-50 text-ink-600", ring: "ring-slate-200" },
  admin: { chip: "bg-ink-800 text-white", ring: "hover:border-ink-300" },
  employee: { chip: "bg-sky-50 text-sky-700 ring-1 ring-sky-100 ring-inset", ring: "hover:border-sky-200" },
  finance: { chip: "bg-amber-50 text-amber-700 ring-1 ring-amber-100 ring-inset", ring: "hover:border-amber-200" },
  checker: { chip: "bg-violet-50 text-violet-700 ring-1 ring-violet-100 ring-inset", ring: "hover:border-violet-200" },
};

/**
 * Users & roles › Roles: one card per role — who holds it, what they can do in the workflow and
 * which areas they can open (read straight from ACTIONS and domain/permissions).
 */
function RolesTab({ db }: { db: Database }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {SIGN_IN_ROLES.map((r) => {
          const members = db.users.filter((u) => u.role === r);
          const active = members.filter((u) => u.status === "active").length;
          const invited = members.filter((u) => u.status === "invited").length;
          const suspended = members.filter((u) => u.status === "suspended").length;
          const actions = Object.entries(ACTIONS).filter(([, a]) => a.roles.includes(r)).map(([id, a]) => DOING[id] ?? a.label);
          const areas = AREA_ROWS.filter(([, perm]) => can(r, perm)).map(([label]) => label);
          return (
            <section key={r} className={cn(cardSurface, "flex flex-col p-5 sm:p-6", ROLE_TONE[r].ring)}>
              <div className="flex items-start gap-4">
                <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl [&_svg]:size-5", ROLE_TONE[r].chip)}>{ROLE_CARDS[r]?.icon}</span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-ink-900">{ROLE_LABELS[r]}</h3>
                  <p className="mt-0.5 text-[13px] text-ink-500">{ROLE_CARDS[r]?.blurb}</p>
                </div>
                <div className="text-right">
                  <p className="text-[22px] leading-none font-semibold tracking-[-0.02em] text-ink-900 tabular-nums">{maybeCountUp(members.length)}</p>
                  <p className="text-caption mt-1">{members.length === 1 ? "member" : "members"}</p>
                </div>
              </div>

              {/* Who holds it */}
              <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-slate-50/80 px-3.5 py-2.5 ring-1 ring-slate-100 ring-inset">
                <div className="flex -space-x-2">
                  {members.slice(0, 5).map((u) => (
                    <span key={u.id} title={u.name} className="rounded-full ring-2 ring-white">
                      <Avatar name={u.name} size="sm" />
                    </span>
                  ))}
                  {members.length > 5 && <span className="flex size-7 items-center justify-center rounded-full bg-white text-[11px] font-semibold text-ink-600 ring-2 ring-white">+{members.length - 5}</span>}
                  {!members.length && <span className="text-[12.5px] text-ink-400">No one yet</span>}
                </div>
                <p className="flex flex-wrap justify-end gap-x-3 text-[12px] text-ink-500 tabular-nums">
                  <span>
                    <span className="font-semibold text-sage-700">{active}</span> active
                  </span>
                  {invited > 0 && (
                    <span>
                      <span className="font-semibold text-sky-700">{invited}</span> invited
                    </span>
                  )}
                  {suspended > 0 && (
                    <span>
                      <span className="font-semibold text-ink-700">{suspended}</span> suspended
                    </span>
                  )}
                </p>
              </div>

              {/* What they can do */}
              <div className="mt-4 grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-overline mb-2">Workflow actions</p>
                  {actions.length ? (
                    <ul className="space-y-1.5">
                      {actions.map((a) => (
                        <li key={a} className="flex items-start gap-2 text-[13px] text-ink-700">
                          <Check className="mt-0.5 size-3.5 shrink-0 text-sage-600" strokeWidth={2.75} />
                          {a}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[13px] text-ink-400">
                      {r === "admin" ? "Oversight, rules & deletions — no workflow steps" : "None — view only"}
                    </p>
                  )}
                </div>
                <div>
                  <p className="text-overline mb-2">Areas</p>
                  <div className="flex flex-wrap gap-1.5">
                    {areas.map((a) => (
                      <span key={a} className="rounded-md bg-slate-50 px-2 py-1 text-[12px] font-medium text-ink-700 ring-1 ring-slate-200/80 ring-inset">
                        {a}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
