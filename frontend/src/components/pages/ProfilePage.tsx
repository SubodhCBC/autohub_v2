"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Bell, Building2, Check, KeyRound, LogOut, MapPin, MonitorSmartphone, Phone, ReceiptText, RotateCcw, ShieldCheck, Truck, UserRound, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { useWorkspace } from "@/hooks/useWorkspace";
import { PageIntro, Panel } from "@/components/layout/PageSection";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Input } from "@/components/ui/FormControls";
import { Switch } from "@/components/ui/Switch";
import { toast } from "@/components/ui/Toast";
import { update } from "@/store/db";
import { setSession } from "@/store/session";
import { authService } from "@/services/auth";
import { DEMO_PASSWORD } from "@/mocks/session";
import { PASSWORD_RULES, passwordOk, sha256 } from "@/lib/crypto";
import { ROLE_LABELS, type Role, type SessionUser } from "@/types/auth";
import type { CustomerRegistration, Database, StaffAddress, StaffUser } from "@/types/domain";

/* --------------------------------------------------------------------------
   Sections — also the targets of the profile menu (/profile#security …)
   -------------------------------------------------------------------------- */

const SECTIONS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "security", label: "Password & two-step", icon: ShieldCheck },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "session", label: "Session", icon: MonitorSmartphone },
];

/**
 * The buyer also has what they told Autohub when they registered — their company and the three
 * addresses — so their menu carries a section for it, right after Profile.
 */
const sectionsFor = (role: Role) =>
  role === "customer" ? [SECTIONS[0], { id: "registration", label: "Company & addresses", icon: Building2 }, ...SECTIONS.slice(1)] : SECTIONS;

/** Email alerts each portal can opt in to. In-app notifications are always on. */
const ALERTS: Record<Role, { id: string; label: string; hint: string }[]> = {
  customer: [
    { id: "stage", label: "Order progress", hint: "One of your vehicles reaches a new stage." },
    { id: "release", label: "Vehicle released", hint: "A vehicle you ordered has been released." },
  ],
  admin: [
    { id: "blocking", label: "Blocking exceptions", hint: "An exception stops a vehicle from being released." },
    { id: "approvals", label: "Approvals waiting", hint: "A checker request is still open after a day." },
    { id: "users", label: "User activity", hint: "An invited user activates their account." },
  ],
  employee: [
    { id: "queue", label: "New work in my queue", hint: "An order lands in one of your queue groups." },
    { id: "exceptions", label: "Exceptions assigned to me", hint: "An exception is raised with Employee as the owner." },
    { id: "cleared", label: "Payment cleared", hint: "Finance clears a payment — the order is ready for release." },
    { id: "release", label: "Clearance decisions", hint: "The checker approves a release or puts it on hold." },
  ],
  finance: [
    { id: "po", label: "POs received", hint: "An employee generates a PO for payment." },
    { id: "payments", label: "Payments on hold", hint: "A payment is put on hold or fails to clear." },
  ],
  checker: [
    { id: "release", label: "Release clearance", hint: "An order is waiting for your clearance." },
    { id: "changes", label: "Order changes", hint: "A high-risk order change needs your sign-off." },
  ],
};
const WEEKLY = { id: "weekly", label: "Weekly summary", hint: "A Monday-morning digest of your portal’s activity." };

const prefsKey = (id: string) => `autohub.notify.${id}`;

function readPrefs(user: SessionUser): Record<string, boolean> {
  const defaults = Object.fromEntries([...ALERTS[user.role].map((a) => [a.id, true]), [WEEKLY.id, false]]);
  try {
    const raw = localStorage.getItem(prefsKey(user.id));
    return raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
  } catch {
    return defaults;
  }
}

/* --------------------------------------------------------------------------
   Page
   -------------------------------------------------------------------------- */

export function ProfilePage() {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  const record = db.users.find((u) => u.id === user.id);
  return <ProfileView db={db} me={user} record={record} />;
}

function ProfileView({ db, me, record }: { db: Database; me: SessionUser; record?: StaffUser }) {
  const actor = { id: me.id, role: me.role };
  const notificationsMode = db.settings.integrations.notifications ?? "disabled";

  return (
    <>
      <PageIntro title="Profile settings" />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start">
        {/* Identity + section index */}
        <aside className={cn(cardSurface, "lg:sticky lg:top-24")}>
          <div className="relative overflow-hidden bg-[#16274a] px-5 pt-5 pb-4">
            <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-brand-600" />
            <div className="relative flex items-center gap-3">
              <Avatar name={me.name} size="xl" status="online" className="[&>span]:ring-[#16274a]" />
              <div className="min-w-0">
                <p className="truncate text-[16px] font-semibold text-white">{me.name}</p>
                <p className="truncate text-[12px] text-[#8494b2]">{me.email}</p>
              </div>
            </div>
            <div className="relative mt-3.5 flex flex-wrap gap-1.5">
              <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white ring-1 ring-white/10 ring-inset">{me.title}</span>
              <span className="rounded-md bg-brand-600/90 px-2 py-0.5 text-[11px] font-semibold text-white">{ROLE_LABELS[me.role]} portal</span>
            </div>
          </div>
          <nav className="p-2" aria-label="Profile sections">
            {sectionsFor(me.role).map(({ id, label, icon: Icon }) => (
              <a
                key={id}
                href={`#${id}`}
                className="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium text-ink-700 transition-colors hover:bg-slate-50 hover:text-ink-900"
              >
                <span className="flex size-8 items-center justify-center rounded-lg bg-slate-50 text-ink-500 ring-1 ring-slate-200/70 transition-colors ring-inset group-hover:bg-brand-50 group-hover:text-brand-600 group-hover:ring-brand-100">
                  <Icon className="size-4" />
                </span>
                {label}
              </a>
            ))}
          </nav>
        </aside>

        <div className="min-w-0 space-y-5">
          <Section id="profile">
            <ProfileDetails me={me} record={record} actor={actor} />
          </Section>
          {me.role === "customer" && (
            <Section id="registration">
              <RegistrationCard record={record} />
            </Section>
          )}
          <Section id="security">
            <PasswordCard me={me} record={record} actor={actor} />
          </Section>
          <Section>
            <TwoStepCard me={me} record={record} actor={actor} />
          </Section>
          <Section id="notifications">
            <NotificationsCard me={me} mode={notificationsMode} />
          </Section>
          <Section id="session">
            <SessionCard />
          </Section>
        </div>
      </div>
    </>
  );
}

/** Scroll target that clears the sticky header. */
function Section({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      {children}
    </section>
  );
}

type Actor = { id: string; role: Role };

/* --------------------------------------------------------------------------
   Profile details
   -------------------------------------------------------------------------- */

function ProfileDetails({ me, record, actor }: { me: SessionUser; record?: StaffUser; actor: Actor }) {
  const [name, setName] = useState(me.name);
  const [title, setTitle] = useState(me.title);
  // A buyer isn't staff: their "title" is the company they buy as, and they have no Autohub role.
  const buyer = me.role === "customer";
  const reg = record?.registration;
  const dirty = name.trim() !== me.name || title.trim() !== me.title;
  const valid = name.trim().length >= 2 && title.trim().length >= 2;

  function save(e: FormEvent) {
    e.preventDefault();
    if (!dirty || !valid) return;
    const next = { ...me, name: name.trim(), title: title.trim() };
    update(actor, "Profile updated", `${next.name} · ${next.title}`, (d) => {
      const u = d.users.find((x) => x.id === me.id);
      if (u) {
        u.name = next.name;
        u.title = next.title;
      }
    });
    setSession(next);
    toast.success("Profile saved", "Your name and job title are updated across the workspace.");
  }

  return (
    <Panel title="Profile">
      <form onSubmit={save} className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={buyer ? "Contact name" : "Full name"} htmlFor="pf-name" required>
            <Input id="pf-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </Field>
          <Field label={buyer ? "Company" : "Job title"} htmlFor="pf-title" required>
            <Input id="pf-title" value={title} onChange={(e) => setTitle(e.target.value)} autoComplete={buyer ? "organization" : "organization-title"} />
          </Field>
          <Field label={buyer ? "Email" : "Work email"} htmlFor="pf-email" hint={buyer ? "Your sign-in, and where your order updates go." : "Your sign-in email is managed by your administrator."}>
            <Input id="pf-email" value={me.email} disabled />
          </Field>
          {buyer ? (
            <Field label="Job title" htmlFor="pf-jobtitle" hint={reg ? undefined : "Added when you register."}>
              <Input id="pf-jobtitle" value={reg?.jobTitle ?? "\u2014"} disabled />
            </Field>
          ) : (
            <Field label="Role" htmlFor="pf-role" hint="Roles are assigned in Users & roles.">
              <Input id="pf-role" value={ROLE_LABELS[me.role]} disabled />
            </Field>
          )}
          {buyer && (
            <>
              <Field label="Mobile" htmlFor="pf-mobile">
                <Input id="pf-mobile" value={reg?.mobile ?? record?.phone ?? "\u2014"} disabled />
              </Field>
              <Field label="Phone" htmlFor="pf-phone">
                <Input id="pf-phone" value={reg?.phone ?? "\u2014"} disabled />
              </Field>
              {reg?.fax && (
                <Field label="Fax" htmlFor="pf-fax">
                  <Input id="pf-fax" value={reg.fax} disabled />
                </Field>
              )}
            </>
          )}
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-end">
          <Button
            variant="ghost"
            disabled={!dirty}
            onClick={() => {
              setName(me.name);
              setTitle(me.title);
            }}
          >
            Discard
          </Button>
          <Button type="submit" disabled={!dirty || !valid} leftIcon={<Check />}>
            Save changes
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/* --------------------------------------------------------------------------
   Company & addresses (customer)
   -------------------------------------------------------------------------- */

const line = (a?: StaffAddress) => (a ? [a.street, a.suburb, a.city, a.postcode, a.country].filter(Boolean).join(", ") : "");

/**
 * What the buyer told Autohub when they registered: their company, and the three addresses the
 * business runs on — where they are, where vehicles and the export certificate go, and where
 * invoices go. Read-only on purpose: changing a delivery address is a phone call to Customer
 * Services, exactly as the registration form says.
 */
function RegistrationCard({ record }: { record?: StaffUser }) {
  const reg: CustomerRegistration | undefined = record?.registration;

  if (!reg) {
    return (
      <Panel title="Company & addresses">
        <p className="text-[13.5px] leading-relaxed text-ink-600">
          Autohub opened this account with your order, so we only hold your name and email so far — your company and delivery addresses are on the orders themselves.
        </p>
        <p className="mt-3 text-[12.5px] text-ink-500">
          To have them added to your account, contact <span className="font-medium text-brand-600">customerservices@autohub.co.nz</span>.
        </p>
      </Panel>
    );
  }

  return (
    <Panel title="Company & addresses">
      <div className="space-y-5">
        <Block icon={<Building2 />} title="Company">
          <Row label="Company / account name" value={reg.company} />
          <Row label="Type of importer" value={reg.importerType} />
          {reg.motorTraderRef && <Row label="Motor trader registration" value={reg.motorTraderRef} mono />}
          {reg.website && <Row label="Website" value={reg.website} />}
          {reg.co2Number && <Row label="CO2 number" value={reg.co2Number} mono />}
          {record?.employeeId && <Row label="Autohub account" value={record.employeeId} mono />}
        </Block>

        <Block icon={<MapPin />} title="Physical address" caption="Where your business is.">
          <Row label="Address" value={line(reg.physical)} />
        </Block>

        <Block icon={<Truck />} title="Car delivery address" caption="Where your vehicles and the export certificate are sent.">
          {reg.delivery.company && <Row label="Delivery company" value={reg.delivery.company} />}
          <Row label="Address" value={reg.delivery.sameAsPhysical ? `${line(reg.physical)} (same as physical)` : line(reg.delivery.address)} />
        </Block>

        <Block icon={<ReceiptText />} title="Billing address" caption="Where invoices go.">
          <Row label="Address" value={reg.billing.sameAsPhysical ? `${line(reg.physical)} (same as physical)` : line(reg.billing.address)} />
        </Block>

        <p className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-600">
          <Phone className="mt-px size-4 shrink-0 text-ink-400" />
          <span>
            To change any of these, contact Customer Services on <span className="font-medium text-brand-600">09 411 7425</span> or{" "}
            <span className="font-medium text-brand-600">customerservices@autohub.co.nz</span>.
          </span>
        </p>
      </div>
    </Panel>
  );
}

function Block({ icon, title, caption, children }: { icon: ReactNode; title: string; caption?: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <header className="flex items-center gap-3 border-b border-slate-100 bg-slate-50/60 px-4 py-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-ink-600 ring-1 ring-slate-200/80 ring-inset [&_svg]:size-4">{icon}</span>
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-semibold text-ink-900">{title}</p>
          {caption && <p className="truncate text-[12px] text-ink-500">{caption}</p>}
        </div>
      </header>
      <dl className="px-4 py-1">{children}</dl>
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value?: string; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-slate-100 py-2.5 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
      <dt className="shrink-0 text-[12.5px] text-ink-500">{label}</dt>
      <dd className={cn("min-w-0 text-[13px] font-medium text-ink-900 sm:text-right", mono && "font-mono tracking-tight")}>{value || <span className="font-sans font-normal text-ink-300">\u2014</span>}</dd>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Password
   -------------------------------------------------------------------------- */

function PasswordCard({ me, record, actor }: { me: SessionUser; record?: StaffUser; actor: Actor }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const matches = next.length > 0 && next === confirm;

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!passwordOk(next) || !matches) return;
    setSaving(true);
    try {
      const ok = record?.passwordHash ? (await sha256(current)) === record.passwordHash : current === DEMO_PASSWORD;
      if (!ok) {
        setError("Your current password isn’t right.");
        return;
      }
      if (current === next) {
        setError("Choose a password you haven’t used here before.");
        return;
      }
      const hash = await sha256(next);
      update(actor, "Password changed", me.name, (d) => {
        const u = d.users.find((x) => x.id === me.id);
        if (u) u.passwordHash = hash;
      });
      setCurrent("");
      setNext("");
      setConfirm("");
      toast.success("Password changed", "Use your new password the next time you sign in.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel title="Password" action={<KeyRound className="size-4 text-ink-400" />}>
      <form onSubmit={save} className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Current password" htmlFor="pw-current" error={error ?? undefined}>
            <Input id="pw-current" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" invalid={!!error} />
          </Field>
          <Field label="New password" htmlFor="pw-new">
            <Input id="pw-new" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
          </Field>
          <Field label="Confirm new password" htmlFor="pw-confirm" error={confirm && !matches ? "Passwords don’t match." : undefined}>
            <Input id="pw-confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" invalid={!!confirm && !matches} />
          </Field>
        </div>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {PASSWORD_RULES.map((r) => {
            const met = r.test(next);
            return (
              <li key={r.id} className={cn("flex items-center gap-2 text-[12.5px] transition-colors", met ? "text-sage-700" : "text-ink-500")}>
                <span className={cn("flex size-4 items-center justify-center rounded-full ring-1 ring-inset", met ? "bg-sage-500 text-white ring-sage-500" : "ring-slate-300")}>
                  {met && <Check className="size-3" strokeWidth={3} />}
                </span>
                {r.label}
              </li>
            );
          })}
        </ul>
        <div className="flex justify-end border-t border-line pt-4">
          <Button type="submit" loading={saving} disabled={!current || !passwordOk(next) || !matches}>
            Update password
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/* --------------------------------------------------------------------------
   Two-step verification
   -------------------------------------------------------------------------- */

function TwoStepCard({ me, record, actor }: { me: SessionUser; record?: StaffUser; actor: Actor }) {
  const enrolled = record?.mfa !== false;

  function reset() {
    update(actor, "Authenticator reset", `${me.name} will set up a new authenticator at next sign-in`, (d) => {
      const u = d.users.find((x) => x.id === me.id);
      if (u) u.mfa = false;
    });
    toast.success("Authenticator reset", "You’ll scan a new QR code the next time you sign in.");
  }

  return (
    <Panel title="Two-step verification">
      <div className="flex flex-col gap-4 rounded-xl bg-slate-50/70 p-4 ring-1 ring-slate-200/70 ring-inset sm:flex-row sm:items-center">
        <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset", enrolled ? "bg-sage-50 text-sage-600 ring-sage-200" : "bg-amber-50 text-amber-600 ring-amber-200")}>
          <ShieldCheck className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[14px] font-semibold text-ink-900">
            Authenticator app
            {enrolled ? (
              <Badge variant="success" dot>
                On
              </Badge>
            ) : (
              <Badge variant="warning" dot>
                Set up at next sign-in
              </Badge>
            )}
          </p>
          <p className="mt-0.5 text-[12.5px] text-ink-500">
            {enrolled
              ? "Changing phones or lost your authenticator? Reset it and you’ll scan a new QR code next time you sign in."
              : "Your authenticator was reset. You’ll scan a new QR code the next time you sign in."}
          </p>
        </div>
        <Button variant="secondary" leftIcon={<RotateCcw />} onClick={reset} disabled={!enrolled}>
          Set up a new authenticator
        </Button>
      </div>
    </Panel>
  );
}

/* --------------------------------------------------------------------------
   Notifications
   -------------------------------------------------------------------------- */

function NotificationsCard({ me, mode }: { me: SessionUser; mode: string }) {
  const [prefs, setPrefs] = useState<Record<string, boolean> | null>(null);

  // Preferences live in this browser for the prototype (read after mount to keep SSR stable).
  useEffect(() => {
    const t = setTimeout(() => setPrefs(readPrefs(me)), 0);
    return () => clearTimeout(t);
  }, [me]);

  function toggle(id: string, on: boolean) {
    setPrefs((p) => {
      const next = { ...(p ?? readPrefs(me)), [id]: on };
      try {
        localStorage.setItem(prefsKey(me.id), JSON.stringify(next));
      } catch {}
      return next;
    });
  }

  const rows = [...ALERTS[me.role], WEEKLY];
  const deliveryNote =
    mode === "live" ? "Emails are delivered live." : mode === "mock" ? "Emails are sent in test mode — in-app alerts are delivered as normal." : "Email delivery is switched off, so only in-app alerts are sent.";

  return (
    <Panel title="Email notifications">
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center gap-4 py-3.5 first:pt-0">
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-medium text-ink-900">{r.label}</p>
              <p className="text-[12.5px] text-ink-500">{r.hint}</p>
            </div>
            <Switch label={r.label} checked={!!prefs?.[r.id]} disabled={!prefs} onChange={(on) => toggle(r.id, on)} />
          </li>
        ))}
      </ul>
      <p className="mt-4 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-ink-500 ring-1 ring-slate-200/70 ring-inset">
        <Bell className="size-3.5 shrink-0" />
        {deliveryNote}
      </p>
    </Panel>
  );
}

/* --------------------------------------------------------------------------
   Session
   -------------------------------------------------------------------------- */

function SessionCard() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    await authService.signOut();
    setSession(null);
    router.replace("/login");
  }

  return (
    <Panel title="Session">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-ink-600 ring-1 ring-slate-200/70 ring-inset">
          <MonitorSmartphone className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[14px] font-semibold text-ink-900">
            This tab
            <Badge variant="success" dot>
              Active
            </Badge>
          </p>
          <p className="mt-0.5 text-[12.5px] text-ink-500">Signing out ends the session here; other tabs stay signed in.</p>
        </div>
        <Button variant="secondary" leftIcon={<LogOut />} onClick={signOut} loading={busy}>
          Sign out
        </Button>
      </div>
    </Panel>
  );
}
