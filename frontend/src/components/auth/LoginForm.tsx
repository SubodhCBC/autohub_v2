"use client";

import { portalHome } from "@/lib/portal";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  BadgeCheck,
  CircleAlert,
  ClipboardList,
  Eye,
  EyeOff,
  Landmark,
  Lock,
  Mail,
  ShieldCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { Field, Input } from "@/components/ui/FormControls";
import { CtaButton } from "./CtaButton";
import { Logo } from "@/components/layout/Logo";
import { authService } from "@/services/auth";
import { setPendingUser, useSession } from "@/store/session";
import { DEMO_PASSWORD, DEMO_USERS } from "@/mocks/session";
import { ROLES, ROLE_LABELS, type Role } from "@/types/auth";

const ROLE_META: Record<Role, { icon: LucideIcon; tab: string; blurb: string }> = {
  admin: { icon: ShieldCheck, tab: "Admin", blurb: "Users, roles and order oversight (view only)." },
  employee: { icon: ClipboardList, tab: "Employee", blurb: "Capture orders, vehicles and voyages." },
  finance: { icon: Landmark, tab: "Finance", blurb: "Invoice instructions, payments and reconciliation." },
  checker: { icon: BadgeCheck, tab: "Checker", blurb: "Review and approve vehicle releases." },
  customer: { icon: UserRound, tab: "Customer", blurb: "Track the orders placed for you and where each vehicle is." },
};

/**
 * One option in the role switcher. Every option is a cell of the same grid, so the buyer's
 * row centres on exactly the same axis as the team row above it; `span` only says how many
 * columns it takes.
 */
function RoleTab({ role, active, onSelect, span }: { role: Role; active: boolean; onSelect: (r: Role) => void; span?: string }) {
  const { icon: Icon, tab } = ROLE_META[role];
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={() => onSelect(role)}
      className={cn(
        "relative flex h-10 min-w-0 items-center justify-center gap-2 rounded-xl px-2 text-[13px] font-medium transition-colors",
        active ? "text-ink-900" : "text-ink-500 hover:text-ink-900",
        span,
      )}
    >
      {active && (
        <motion.span
          layoutId="role-tab"
          className="absolute inset-0 rounded-xl bg-white shadow-sm ring-1 shadow-slate-900/5 ring-line"
          transition={{ type: "spring", stiffness: 450, damping: 34 }}
        />
      )}
      <Icon className={cn("relative size-4 shrink-0", active ? "text-brand-600" : "text-ink-400")} />
      <span className="relative truncate">{tab}</span>
    </button>
  );
}

export function LoginForm() {
  const router = useRouter();
  const session = useSession();

  const [role, setRole] = useState<Role>("admin");
  const [email, setEmail] = useState(DEMO_USERS.admin.email);
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetHint, setResetHint] = useState(false);

  // Already signed in → straight to the workspace.
  useEffect(() => {
    if (session) router.replace(portalHome(session.role));
  }, [session, router]);

  function selectRole(next: Role) {
    setRole(next);
    setEmail(DEMO_USERS[next].email);
    setPassword(DEMO_PASSWORD);
    setError(null);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await authService.signIn({ email, password, role });
      setPendingUser(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Please try again.");
      setLoading(false);
    }
  }

  const meta = ROLE_META[role];

  return (
    <motion.div
      className="w-full max-w-[440px]"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
    >
      <Logo className="mb-10 lg:hidden" />

      <h1 className="text-[30px] leading-tight font-bold tracking-tight text-ink-900">Welcome back</h1>
      <p className="mt-1.5 text-[15px] text-ink-500">Sign in to the Autohub Continuity workspace.</p>

      {/*
        Role switcher. The four Autohub teams share a segmented row; the buyer sits on its own
        beneath it, because a customer account is a different kind of login (no staff number, no
        authenticator) — and because five labels in one row of a 440px card leaves no room to read.
      */}
      <div
        role="tablist"
        aria-label="Sign in as"
        className="mt-8 grid grid-cols-2 gap-1 rounded-2xl border border-line bg-slate-50 p-1 shadow-inner shadow-slate-900/[0.02] min-[380px]:grid-cols-4"
      >
        {ROLES.map((r) => (
          <RoleTab key={r} role={r} active={r === role} onSelect={selectRole} />
        ))}
        {/* Hairline across the full width: the buyer is a different kind of account. */}
        <span aria-hidden className="col-span-2 my-0.5 h-px bg-line/70 min-[380px]:col-span-4" />
        <RoleTab role="customer" active={role === "customer"} onSelect={selectRole} span="col-span-2 min-[380px]:col-span-4" />
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.p
          key={role}
          className="mt-3.5 flex items-start gap-2 px-1 text-[13px] leading-relaxed text-ink-500"
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 4 }}
          transition={{ duration: 0.18 }}
        >
          <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-brand-500" />
          <span>
            <span className="font-medium text-ink-700">{ROLE_LABELS[role]}</span>
            <span className="px-1.5 text-slate-300">·</span>
            {meta.blurb}
          </span>
        </motion.p>
      </AnimatePresence>

      <form onSubmit={onSubmit} className="mt-7 space-y-5" noValidate>
        <Field label={role === "customer" ? "Email" : "Work email"} htmlFor="email">
          <Input
            id="email"
            type="email"
            autoComplete="username"
            leftIcon={<Mail />}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@autohub.test"
            className="h-12"
            invalid={!!error}
            required
          />
        </Field>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="password" className="text-label">
              Password
            </label>
            <button
              type="button"
              onClick={() => setResetHint((v) => !v)}
              className="text-xs font-medium text-ink-500 transition-colors hover:text-brand-600"
            >
              Forgot password?
            </button>
          </div>
          <Input
            id="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            leftIcon={<Lock />}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-12"
            invalid={!!error}
            required
            rightSlot={
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="flex size-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-ink-700"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            }
          />
          <AnimatePresence>
            {resetHint && (
              <motion.p
                className="text-caption overflow-hidden pt-2"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
              >
                {role === "customer"
                  ? "Ask the Autohub team that placed your order to send you a new temporary password."
                  : "Password resets are handled by your Autohub administrator."}
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        <AnimatePresence>
          {error && (
            <motion.div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-[13px] text-red-700"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              <CircleAlert className="mt-px size-4 shrink-0" />
              {error}
            </motion.div>
          )}
        </AnimatePresence>

        <CtaButton loading={loading}>{loading ? "Signing in…" : `Sign in as ${ROLE_LABELS[role]}`}</CtaButton>
      </form>

      <p className="mt-8 border-t border-line pt-6 text-center text-[13px] text-ink-500">
        {role === "customer" ? (
          <>
            New to Autohub?{" "}
            <Link href="/register" className="font-semibold text-brand-600 hover:text-brand-700">
              Register as a customer
            </Link>
          </>
        ) : (
          <>
            Need access? <span className="font-medium text-ink-900">Contact your Autohub administrator</span>
          </>
        )}
      </p>
    </motion.div>
  );
}
