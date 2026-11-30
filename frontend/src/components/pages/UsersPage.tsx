"use client";

import { can, type Permission } from "@/domain/permissions";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { useMemo, useState } from "react";
import { BadgeCheck, Check, ClipboardList, Copy, Landmark, Link2, MailCheck, Minus, Pencil, RotateCcw, ShieldCheck, UserPlus, Users } from "lucide-react";
import { cn } from "@/lib/cn";
import { useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, Panel, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Input, Select } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { toast } from "@/components/ui/Toast";
import { RoleBadge, UserStatusBadge } from "@/components/domain/badges";
import { NoAccess } from "./NoAccess";
import { ACTIONS } from "@/domain/workflow";
import { update } from "@/store/db";
import { relative } from "@/lib/format";
import { ROLES, ROLE_LABELS, type Role, type SessionUser } from "@/types/auth";
import type { Database, StaffUser } from "@/types/domain";

const ROLE_INFO: Record<Role, { icon: typeof Users; blurb: string; tone: string }> = {
  admin: { icon: ShieldCheck, blurb: "Users, rules, integrations and oversight. Cannot approve.", tone: "bg-brand-50 text-brand-600" },
  employee: { icon: ClipboardList, blurb: "Captures orders, resolves exceptions, requests release.", tone: "bg-sky-50 text-sky-600" },
  finance: { icon: Landmark, blurb: "Invoices, payment status and reconciliation.", tone: "bg-amber-50 text-amber-600" },
  checker: { icon: BadgeCheck, blurb: "Second sign-off on releases and charge overrides.", tone: "bg-violet-50 text-violet-600" },
};

/** Admins invite operational roles; admin accounts are provisioned separately. */
const INVITABLE: Role[] = ["employee", "finance", "checker"];

/** Areas shown in the access table — read straight from domain/permissions. */
const AREA_ROWS: [string, Permission][] = [
  ["Work queue", "queue.view"],
  ["Capture orders", "orders.capture"],
  ["View approvals", "approvals.view"],
  ["Decide approvals", "approvals.decide"],
  ["Invoices & payments", "finance.view"],
  ["Reconciliation", "reconciliation.view"],
  ["Run reconciliation", "reconciliation.run"],
  ["Audit trail", "audit.view"],
  ["Users, rules & integrations", "users.manage"],
];

export function UsersPage() {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "users.manage")) return <NoAccess />;
  return <UsersView db={db} me={user} />;
}

function UsersView({ db, me }: { db: Database; me: SessionUser }) {
  const [filter, setFilter] = useState<Role | "all">("all");
  const [q, setQ] = useState("");
  const [inviting, setInviting] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", role: "employee" as Role, title: "" });
  const [invited, setInvited] = useState<StaffUser | null>(null);
  const [editing, setEditing] = useState<StaffUser | null>(null);
  const [edit, setEdit] = useState({ name: "", title: "", role: "employee" as Role });

  const actor = { id: me.id, role: me.role };
  const lastActive = (id: string) => db.audit.find((e) => e.actorId === id)?.at;

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return db.users
      .filter((u) => filter === "all" || u.role === filter)
      .filter((u) => !term || [u.name, u.email, u.title].some((v) => v.toLowerCase().includes(term)));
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
      name: form.name.trim(),
      email,
      role: form.role,
      title: form.title.trim() || ROLE_LABELS[form.role],
      status: "invited",
      mfa: false,
      inviteToken: crypto.randomUUID().replace(/-/g, ""),
      invitedAt: new Date().toISOString(),
      invitedBy: me.id,
    };
    update(actor, "User invited", `${newUser.name} · ${ROLE_LABELS[newUser.role]}`, (d) => d.users.push(newUser), "users.manage");
    setInviting(false);
    setForm({ name: "", email: "", role: "employee", title: "" });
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

      {/* Role summary */}
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {ROLES.map((r) => {
          const { icon: Icon, blurb, tone } = ROLE_INFO[r];
          const n = db.users.filter((u) => u.role === r && u.status !== "suspended").length;
          return (
            <div key={r} className={cn(cardSurface, cardPadding)}>
              <div className="flex items-center justify-between">
                <span className={cn("flex size-9 items-center justify-center rounded-full", tone)}>
                  <Icon className="size-4" />
                </span>
                <span className="text-[22px] font-semibold text-ink-900 tabular-nums">{n}</span>
              </div>
              <p className="mt-3 text-sm font-semibold text-ink-900">{ROLE_LABELS[r]}</p>
              <p className="text-caption mt-0.5">{blurb}</p>
            </div>
          );
        })}
      </div>

      <div className="grid gap-5 2xl:grid-cols-3">
        <div className="2xl:col-span-2">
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
                    <TR key={u.id}>
                      <TD>
                        <div className="flex items-center gap-3">
                          <Avatar name={u.name} size="md" />
                          <div className="min-w-0">
                            <p className="font-medium text-ink-800">
                              {u.name} {u.id === me.id && <span className="text-caption">(you)</span>}
                            </p>
                            <p className="text-caption truncate">
                              {u.title} · {u.email}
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
                      <TD align="right">
                        {u.id === me.id ? null : u.status === "invited" ? (
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="secondary" leftIcon={<Link2 />} onClick={() => copyLink(u)}>
                              Copy link
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => revoke(u)}>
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
                            <Button size="sm" variant="ghost" onClick={() => setStatus(u, "suspended")}>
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

        {/* Permission matrix */}
        <Panel title="Permissions" subtitle="One workflow, enforced the same way for every role">
          <div className="scrollbar-thin -mx-4 overflow-x-auto sm:-mx-5">
            <table className="w-full min-w-[420px] text-[13px]">
              <thead>
                <tr className="border-y border-line bg-slate-50/70">
                  <th className="text-overline px-4 py-2.5 text-left sm:px-5">Action</th>
                  {(["employee", "finance", "checker"] as Role[]).map((r) => (
                    <th key={r} className="text-overline px-2 py-2.5 text-center">
                      {r === "checker" ? "Checker" : ROLE_LABELS[r]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {Object.entries(ACTIONS)
                  .filter(([id]) => !id.startsWith("reject_") && id !== "hold_payment")
                  .map(([id, rule]) => (
                    <tr key={id}>
                      <td className="px-4 py-2.5 text-ink-700 sm:px-5">{rule.label}</td>
                      {(["employee", "finance", "checker"] as Role[]).map((r) => (
                        <td key={r} className="px-2 py-2.5 text-center">
                          {rule.roles.includes(r) ? (
                            <Check className="mx-auto size-4 text-sage-600" aria-label="Allowed" />
                          ) : (
                            <Minus className="mx-auto size-4 text-slate-300" aria-label="Not allowed" />
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <p className="text-caption mt-4">Admins configure the workspace but don&apos;t take workflow actions or approvals.</p>

          <h4 className="text-overline mt-6 mb-2">Area access</h4>
          <div className="scrollbar-thin -mx-4 overflow-x-auto sm:-mx-5">
            <table className="w-full min-w-[420px] text-[13px]">
              <thead>
                <tr className="border-y border-line bg-slate-50/70">
                  <th className="text-overline px-4 py-2.5 text-left sm:px-5">Area</th>
                  {(["admin", "employee", "finance", "checker"] as Role[]).map((r) => (
                    <th key={r} className="text-overline px-2 py-2.5 text-center">
                      {r === "checker" ? "Checker" : ROLE_LABELS[r]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {AREA_ROWS.map(([label, permission]) => (
                  <tr key={permission}>
                    <td className="px-4 py-2.5 text-ink-700 sm:px-5">{label}</td>
                    {(["admin", "employee", "finance", "checker"] as Role[]).map((r) => (
                      <td key={r} className="px-2 py-2.5 text-center">
                        {can(r, permission) ? (
                          <Check className="mx-auto size-4 text-sage-600" aria-label="Allowed" />
                        ) : (
                          <Minus className="mx-auto size-4 text-slate-300" aria-label="Not allowed" />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      <Modal
        open={inviting}
        onClose={() => setInviting(false)}
        title="Invite a user"
        icon={<UserPlus />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setInviting(false)}>
              Cancel
            </Button>
            <Button onClick={invite} disabled={!form.name.trim() || !/^\S+@\S+\.\S+$/.test(form.email)}>
              Send invitation
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Kahu Mitchell" />
          </Field>
          <Field label="Work email" required>
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@autohub.test" />
          </Field>
          <Field label="Role" required>
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })} options={INVITABLE.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} />
          </Field>
          <Field label="Job title">
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Logistics Coordinator" />
          </Field>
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
            <div className="grid gap-4 sm:grid-cols-2">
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
