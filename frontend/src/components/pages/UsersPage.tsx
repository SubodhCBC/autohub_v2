"use client";

import { can, type Permission } from "@/domain/permissions";
import { useMemo, useState, type ReactNode } from "react";
import {
  BadgeCheck,
  Briefcase,
  KeyRound,
  Shield,
  Users,
  Check,
  Copy,
  Link2,
  Mail,
  MailCheck,
  MapPin,
  Minus,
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
import { PageIntro, Panel, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, FormSection, Input, Select } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { toast } from "@/components/ui/Toast";
import { RoleBadge, UserStatusBadge } from "@/components/domain/badges";
import { NoAccess } from "./NoAccess";
import { ACTIONS } from "@/domain/workflow";
import { nextEmployeeId } from "@/domain/selectors";
import { update } from "@/store/db";
import { dateTime, relative } from "@/lib/format";
import Link from "@/components/layout/PortalLink";
import { useSearchParams } from "next/navigation";
import { usePortalRouter } from "@/hooks/usePortal";
import { ROLES, ROLE_LABELS, type Role, type SessionUser } from "@/types/auth";
import type { Database, StaffUser } from "@/types/domain";

/** Admins invite operational roles; admin accounts are provisioned separately. */
const INVITABLE: Role[] = ["employee", "finance", "checker"];

const ROLE_CARDS: Record<string, { icon: ReactNode; blurb: string }> = {
  admin: { icon: <Shield />, blurb: "Oversees the workspace — users, rules and every order, view only" },
  employee: { icon: <Briefcase />, blurb: "Captures orders and works the queue" },
  finance: { icon: <Wallet />, blurb: "Invoices, payments and payment clearing" },
  checker: { icon: <BadgeCheck />, blurb: "Risk checks before the PO and release clearance" },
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

/** Areas shown in the access table — read straight from domain/permissions. */
const AREA_ROWS: [string, Permission][] = [
  ["Work queue", "queue.view"],
  ["Capture orders", "orders.capture"],
  ["View approvals", "approvals.view"],
  ["Decide approvals", "approvals.decide"],
  ["Invoices & payments", "finance.view"],
  ["Audit trail", "audit.view"],
  ["Users & roles", "users.manage"],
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
  const setField = (k: keyof typeof EMPTY_INVITE) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const inviteValid =
    !!form.name.trim() &&
    EMAIL_RE.test(form.email.trim()) &&
    PHONE_RE.test(form.phone.trim()) &&
    !!form.street.trim() &&
    !!form.city.trim() &&
    !!form.postcode.trim() &&
    !!form.country.trim();
  const [invited, setInvited] = useState<StaffUser | null>(null);
  const [editing, setEditing] = useState<StaffUser | null>(null);
  /** The user whose details are open (click a row). */
  const [viewing, setViewing] = useState<StaffUser | null>(null);
  const [edit, setEdit] = useState({ name: "", title: "", role: "employee" as Role });

  const actor = { id: me.id, role: me.role };
  const lastActive = (id: string) => db.audit.find((e) => e.actorId === id)?.at;

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return db.users
      .filter((u) => filter === "all" || u.role === filter)
      .filter((u) => !term || [u.name, u.email, u.title, u.employeeId ?? ""].some((v) => v.toLowerCase().includes(term)));
  }, [db, filter, q]);
  const paged = usePaged(rows);

  function invite() {
    const email = form.email.trim().toLowerCase();
    if (db.users.some((u) => u.email === email)) {
      toast.error("Already a user", email);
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
    setEdit({ name: u.name, title: u.title, role: u.role });
    setEditing(u);
  }

  function saveEdit() {
    if (!editing) return;
    const changes = [
      edit.role !== editing.role && `role ${ROLE_LABELS[editing.role]} → ${ROLE_LABELS[edit.role]}`,
      edit.title.trim() !== editing.title && `title → ${edit.title.trim()}`,
      edit.name.trim() !== editing.name && `name → ${edit.name.trim()}`,
    ].filter(Boolean);
    if (!changes.length) {
      setEditing(null);
      return;
    }
    update(actor, edit.role !== editing.role ? "Role changed" : "User updated", `${editing.name}: ${changes.join(", ")}`, (d) => {
      const t = d.users.find((x) => x.id === editing.id);
      if (t) Object.assign(t, { name: edit.name.trim(), title: edit.title.trim(), role: edit.role });
    }, "users.manage");
    toast.success("User updated", changes.join(" · "));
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

      {/* Users · Roles */}
      <div role="tablist" aria-label="Users and roles" className="mb-5 inline-flex rounded-xl bg-slate-100/80 p-1 ring-1 ring-slate-200/70 ring-inset">
        {(
          [
            { id: "users", label: "Users", icon: <Users />, count: db.users.length },
            { id: "roles", label: "Roles", icon: <KeyRound />, count: ROLES.length },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-lg px-4 text-[13.5px] font-semibold transition-all [&_svg]:size-4",
              tab === t.id ? "bg-white text-ink-900 shadow-[0_1px_2px_rgb(16_24_40/0.08),0_4px_12px_-6px_rgb(16_24_40/0.18)]" : "text-ink-500 hover:text-ink-800",
            )}
          >
            {t.icon}
            {t.label}
            <span className={cn("rounded-md px-1.5 text-[11px] leading-[18px] tabular-nums", tab === t.id ? "bg-brand-50 text-brand-700" : "bg-white/70 text-ink-500")}>{t.count}</span>
          </button>
        ))}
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
                items={[{ value: "all", label: "All", count: db.users.length }, ...ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r], count: db.users.filter((u) => u.role === r).length }))]}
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
                          <Button size="sm" variant="secondary" onClick={() => setStatus(u, "active")}>
                            Reactivate
                          </Button>
                        ) : (
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="secondary" leftIcon={<Pencil />} onClick={() => openEdit(u)}>
                              Edit
                            </Button>
                            <Button size="sm" variant="secondary" className="text-red-600 hover:text-red-700" onClick={() => setStatus(u, "suspended")}>
                              Suspend
                            </Button>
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
      />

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
        <div className="space-y-6">
          <FormSection title="Role">
            <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3" role="radiogroup" aria-label="Role">
              {INVITABLE.map((r) => {
                const active = form.role === r;
                return (
                  <button
                    key={r}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setForm((f) => ({ ...f, role: r }))}
                    className={cn(
                      "group relative flex items-start gap-3 rounded-xl border p-3.5 text-left transition",
                      active ? "border-brand-500 bg-brand-50/60 ring-2 ring-brand-500/20" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-lg [&_svg]:size-[18px]",
                        active ? "bg-brand-600 text-white" : "bg-slate-100 text-ink-600",
                      )}
                    >
                      {ROLE_CARDS[r]?.icon}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-semibold text-ink-900">{ROLE_LABELS[r]}</span>
                      <span className="text-caption mt-0.5 block">{ROLE_CARDS[r]?.blurb}</span>
                    </span>
                    {active && <Check className="absolute top-3 right-3 size-4 text-brand-600" aria-hidden />}
                  </button>
                );
              })}
            </div>
          </FormSection>

          <FormSection title="Personal & contact">
            <Field label="Full name" required>
              <Input leftIcon={<User />} value={form.name} onChange={setField("name")} placeholder="e.g. Kahu Mitchell" autoComplete="name" />
            </Field>
            <Field label="Job title">
              <Input leftIcon={<Briefcase />} value={form.title} onChange={setField("title")} placeholder="e.g. Logistics Coordinator" />
            </Field>
            <Field label="Work email" required>
              <Input leftIcon={<Mail />} type="email" value={form.email} onChange={setField("email")} placeholder="name@autohub.test" autoComplete="email" />
            </Field>
            <Field label="Phone" required>
              <Input leftIcon={<Phone />} type="tel" value={form.phone} onChange={setField("phone")} placeholder="+64 21 555 0142" autoComplete="tel" />
            </Field>
          </FormSection>

          <FormSection title="Address" columns={3}>
            <Field label="Street address" required className="sm:col-span-2 lg:col-span-3">
              <Input leftIcon={<MapPin />} value={form.street} onChange={setField("street")} placeholder="e.g. 24 Quay Street, Level 3" autoComplete="street-address" />
            </Field>
            <Field label="Suburb">
              <Input value={form.suburb} onChange={setField("suburb")} placeholder="e.g. Auckland CBD" />
            </Field>
            <Field label="City" required>
              <Input value={form.city} onChange={setField("city")} placeholder="e.g. Auckland" autoComplete="address-level2" />
            </Field>
            <Field label="Region">
              <Input value={form.region} onChange={setField("region")} placeholder="e.g. Auckland" autoComplete="address-level1" />
            </Field>
            <Field label="Postcode" required>
              <Input value={form.postcode} onChange={setField("postcode")} placeholder="e.g. 1010" autoComplete="postal-code" inputMode="numeric" />
            </Field>
            <Field label="Country" required>
              <Input value={form.country} onChange={setField("country")} autoComplete="country-name" />
            </Field>
          </FormSection>
        </div>
      </Modal>

      {/* Invitation created */}
      <Modal
        open={!!invited}
        onClose={() => setInvited(null)}
        title="Invitation ready"
        description={invited ? `${invited.name} · ${ROLE_LABELS[invited.role]}` : undefined}
        icon={<MailCheck />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setInvited(null)}>
              Done
            </Button>
            {invited && (
              <Button leftIcon={<Copy />} onClick={() => copyLink(invited)}>
                Copy activation link
              </Button>
            )}
          </>
        }
      >
        {invited && (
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

      {/* Edit user */}
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title="Edit user"
        description={editing?.email}
        icon={<Pencil />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button onClick={saveEdit} disabled={!edit.name.trim()}>
              Save changes
            </Button>
          </>
        }
      >
        {editing && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Full name" required>
                <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
              </Field>
              <Field label="Job title">
                <Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
              </Field>
              <Field label="Role" hint="Takes effect immediately, including open sessions." className="sm:col-span-2">
                <Select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value as Role })} options={INVITABLE.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} />
              </Field>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5">
              <div>
                <p className="text-[13px] font-semibold text-ink-900">Authenticator</p>
                <p className="text-caption">{editing.mfa ? "Enrolled. Reset if the device is lost or replaced." : "Not enrolled yet."}</p>
              </div>
              <Button size="sm" variant="secondary" leftIcon={<RotateCcw />} onClick={() => resetMfa(editing)} disabled={!editing.mfa}>
                Reset MFA
              </Button>
            </div>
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
function UserDetails({ db, user: u, me, onClose, onEdit }: { db: Database; user: StaffUser | null; me: SessionUser; onClose: () => void; onEdit: (u: StaffUser) => void }) {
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
      <div className="space-y-5">
        {/* Who */}
        <div className="flex items-center gap-4 rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-100 ring-inset">
          <Avatar name={u.name} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="text-[17px] font-semibold tracking-[-0.02em] text-ink-900">
              {u.name} {u.id === me.id && <span className="text-caption font-normal">(you)</span>}
            </p>
            <p className="text-[13px] text-ink-500">{u.title}</p>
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

        {/* Workflow at a glance */}
        <div className="grid grid-cols-3 divide-x divide-slate-100 rounded-2xl border border-slate-200">
          {facts.map((f) => (
            <div key={f.label} className="px-4 py-3.5">
              <p className="text-[22px] leading-none font-semibold tracking-[-0.02em] text-ink-900 tabular-nums">{f.value}</p>
              <p className="text-caption mt-1.5">{f.label}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-x-8 gap-y-2 md:grid-cols-2">
          <div>
            <p className="text-overline mb-1">Contact</p>
            <dl className="divide-y divide-slate-100">
              {row("Employee ID", u.employeeId, true)}
              {row("Email", u.email)}
              {row("Phone", u.phone || <span className="text-ink-300">—</span>)}
              {row("Address", addr || <span className="text-ink-300">—</span>)}
            </dl>
          </div>
          <div>
            <p className="text-overline mb-1">Account</p>
            <dl className="divide-y divide-slate-100">
              {row("Role", ROLE_LABELS[u.role])}
              {row("Status", <UserStatusBadge status={u.status} />)}
              {row("Invited", u.invitedAt ? `${dateTime(u.invitedAt)}${u.invitedBy ? ` · by ${db.users.find((x) => x.id === u.invitedBy)?.name ?? "—"}` : ""}` : <span className="text-ink-300">Set up with the workspace</span>)}
              {row("Last active", last ? `${dateTime(last)} · ${relative(last)}` : <span className="text-ink-300">Not yet</span>)}
            </dl>
          </div>
        </div>

        {/* Latest activity */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-overline">Latest activity</p>
            {events.length > 0 && (
              <Link href="/audit" className="text-[12.5px] font-semibold text-brand-600 hover:text-brand-700">
                Audit trail →
              </Link>
            )}
          </div>
          {events.length === 0 ? (
            <p className="rounded-xl bg-slate-50/80 px-4 py-3.5 text-[13px] text-ink-400 ring-1 ring-slate-100 ring-inset">No activity yet.</p>
          ) : (
            <ol className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
              {events.slice(0, 6).map((e) => (
                <li key={e.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="size-2 shrink-0 rounded-full bg-slate-300" />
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
        </div>
      </div>
    </Modal>
  );
}

/** Some action labels read as audit-trail entries; on the Roles tab they're things the role does. */
const DOING: Record<string, string> = { save_shipping: "Save shipping details", mark_high_risk: "Mark highest risk" };

/** Each role's tone: icon chip and accents. */
const ROLE_TONE: Record<Role, { chip: string; ring: string }> = {
  admin: { chip: "bg-ink-800 text-white", ring: "hover:border-ink-300" },
  employee: { chip: "bg-sky-50 text-sky-700 ring-1 ring-sky-100 ring-inset", ring: "hover:border-sky-200" },
  finance: { chip: "bg-amber-50 text-amber-700 ring-1 ring-amber-100 ring-inset", ring: "hover:border-amber-200" },
  checker: { chip: "bg-violet-50 text-violet-700 ring-1 ring-violet-100 ring-inset", ring: "hover:border-violet-200" },
};

/**
 * Users & roles › Roles: one card per role — who holds it, what they can do in the workflow and
 * which areas they can open (read straight from ACTIONS and domain/permissions) — then the full matrix.
 */
function RolesTab({ db }: { db: Database }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {ROLES.map((r) => {
          const members = db.users.filter((u) => u.role === r);
          const active = members.filter((u) => u.status === "active").length;
          const invited = members.filter((u) => u.status === "invited").length;
          const suspended = members.filter((u) => u.status === "suspended").length;
          const actions = Object.entries(ACTIONS).filter(([, a]) => a.roles.includes(r)).map(([id, a]) => DOING[id] ?? a.label);
          const areas = AREA_ROWS.filter(([, perm]) => can(r, perm)).map(([label]) => label);
          return (
            <section key={r} className={cn("flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-all hover:shadow-[0_12px_32px_-18px_rgb(16_24_40/0.25)] sm:p-6", ROLE_TONE[r].ring)}>
              <div className="flex items-start gap-4">
                <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl [&_svg]:size-5", ROLE_TONE[r].chip)}>{ROLE_CARDS[r]?.icon}</span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-ink-900">{ROLE_LABELS[r]}</h3>
                  <p className="mt-0.5 text-[13px] text-ink-500">{ROLE_CARDS[r]?.blurb}</p>
                </div>
                <div className="text-right">
                  <p className="text-[22px] leading-none font-semibold tracking-[-0.02em] text-ink-900 tabular-nums">{members.length}</p>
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
                    <p className="text-[13px] text-ink-400">None — view only</p>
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

      {/* Permission matrix — workflow actions and area access side by side */}
        <Panel title="Permissions" flush>
          <div className="grid grid-cols-1 divide-y divide-line lg:grid-cols-2 lg:divide-x lg:divide-y-0">
            <PermissionMatrix
              heading="Workflow actions"
              firstColumn="Action"
              roles={["employee", "finance", "checker"]}
              rows={Object.entries(ACTIONS)
                .filter(([id]) => !id.startsWith("reject_") && id !== "hold_payment")
                .map(([id, rule]) => ({ key: id, label: DOING[id] ?? rule.label, allowed: (r: Role) => rule.roles.includes(r) }))}
            />
            <PermissionMatrix
              heading="Area access"
              firstColumn="Area"
              roles={["admin", "employee", "finance", "checker"]}
              rows={AREA_ROWS.map(([label, permission]) => ({ key: permission, label, allowed: (r: Role) => can(r, permission) }))}
            />
          </div>
          <p className="text-caption border-t border-line bg-slate-50/50 px-5 py-3 sm:px-6">Admins configure the workspace but don&apos;t take workflow actions or approvals.</p>
        </Panel>
    </div>
  );
}

const ROLE_DOT: Record<Role, string> = {
  admin: "bg-ink-700",
  employee: "bg-sky-500",
  finance: "bg-amber-500",
  checker: "bg-violet-500",
};

/** One half of the permissions card: a role × capability grid with tick / dash cells. */
function PermissionMatrix({
  heading,
  firstColumn,
  roles,
  rows,
}: {
  heading: string;
  firstColumn: string;
  roles: Role[];
  rows: { key: string; label: string; allowed: (r: Role) => boolean }[];
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between px-5 pt-5 pb-3 sm:px-6">
        <h4 className="text-[13.5px] font-semibold text-ink-900">{heading}</h4>
        <span className="text-caption">{rows.length} rules</span>
      </div>
      <div className="scrollbar-thin overflow-x-auto pb-2">
        <table className="w-full min-w-[440px] text-[13px]">
          <thead>
            <tr className="border-y border-line bg-slate-50/70">
              <th className="text-overline px-5 py-2.5 text-left text-ink-400 sm:px-6">{firstColumn}</th>
              {roles.map((r) => (
                <th key={r} className="px-2 py-2.5 text-center">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.06em] text-ink-500 uppercase">
                    <span className={cn("size-1.5 rounded-full", ROLE_DOT[r])} aria-hidden />
                    {ROLE_LABELS[r]}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.key} className="transition-colors hover:bg-slate-50/60">
                <td className="px-5 py-3 font-medium text-ink-700 sm:px-6">{row.label}</td>
                {roles.map((r) => (
                  <td key={r} className="px-2 py-3 text-center">
                    {row.allowed(r) ? (
                      <span className="mx-auto flex size-6 items-center justify-center rounded-full bg-sage-50 text-sage-600 ring-1 ring-sage-100 ring-inset">
                        <Check className="size-3.5" strokeWidth={2.75} aria-label="Allowed" />
                      </span>
                    ) : (
                      <span className="mx-auto flex size-6 items-center justify-center rounded-full text-slate-300">
                        <Minus className="size-3.5" aria-label="Not allowed" />
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}