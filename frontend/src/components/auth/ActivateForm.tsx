"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Check, CircleAlert, Eye, EyeOff, Link2Off, Lock, Mail } from "lucide-react";
import { cn } from "@/lib/cn";
import { Field, Input } from "@/components/ui/FormControls";
import { Logo } from "@/components/layout/Logo";
import { RoleBadge } from "@/components/domain/badges";
import { CtaButton } from "./CtaButton";
import { update, useDb } from "@/store/db";
import { setPendingUser } from "@/store/session";
import { PASSWORD_RULES, passwordOk, sha256 } from "@/lib/crypto";
import { userName } from "@/domain/selectors";

const EASE = [0.22, 1, 0.36, 1] as const;

/** Invited user sets a password, then continues to authenticator enrolment. */
export function ActivateForm() {
  const token = useSearchParams().get("token") ?? "";
  const db = useDb();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  if (!db) return <div className="h-[520px] w-full max-w-[440px]" aria-busy="true" />;
  const invitee = token ? db.users.find((u) => u.inviteToken === token && u.status === "invited") : undefined;

  if (!invitee) {
    return (
      <motion.div className="w-full max-w-[440px] text-center" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE }}>
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-slate-100 text-ink-500">
          <Link2Off className="size-6" />
        </span>
        <h1 className="mt-5 text-[26px] font-bold tracking-tight text-ink-900">Invitation not valid</h1>
        <p className="mt-2 text-[15px] text-ink-500">This link has expired, was already used, or was revoked. Ask your Autohub administrator for a new invitation.</p>
        <Link href="/login" className="mt-6 inline-block text-sm font-semibold text-brand-600 hover:text-brand-700">
          Back to sign in
        </Link>
      </motion.div>
    );
  }

  const matches = password.length > 0 && password === confirm;
  const valid = passwordOk(password) && matches;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!invitee || !valid) return;
    setSaving(true);
    const passwordHash = await sha256(password);
    update({ id: invitee.id, role: invitee.role }, "Account activated", `${invitee.name} set a password`, (d) => {
      const u = d.users.find((x) => x.id === invitee.id);
      if (u) Object.assign(u, { status: "active", passwordHash, inviteToken: undefined, mfa: false });
    });
    // Continue to authenticator enrolment on the sign-in screen.
    setPendingUser({ id: invitee.id, name: invitee.name, email: invitee.email, role: invitee.role, title: invitee.title });
    router.replace("/login");
  }

  return (
    <motion.div className="w-full max-w-[440px]" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }}>
      <Logo className="mb-10 lg:hidden" />
      <p className="text-overline mb-2 text-brand-600">Account activation</p>
      <h1 className="text-[30px] leading-tight font-bold tracking-tight text-ink-900">Welcome, {invitee.name.split(" ")[0]}</h1>
      <p className="mt-1.5 text-[15px] text-ink-500">
        {userName(db, invitee.invitedBy ?? "")} invited you to Autohub Continuity. Set a password to activate your account.
      </p>

      <div className="mt-6 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate text-[13px] font-medium text-ink-900">
            <Mail className="size-3.5 text-ink-500" />
            {invitee.email}
          </p>
          <p className="text-caption mt-0.5 truncate">{invitee.title}</p>
        </div>
        <RoleBadge role={invitee.role} />
      </div>

      <form onSubmit={onSubmit} className="mt-6 space-y-5" noValidate>
        <Field label="New password" htmlFor="pw">
          <Input
            id="pw"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            leftIcon={<Lock />}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-12"
            invalid={touched && !passwordOk(password)}
            rightSlot={
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? "Hide password" : "Show password"}
                className="flex size-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-ink-700"
              >
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            }
          />
        </Field>

        <ul className="grid grid-cols-2 gap-x-4 gap-y-2">
          {PASSWORD_RULES.map((r) => {
            const ok = r.test(password);
            return (
              <li key={r.id} className={cn("flex items-center gap-2 text-[12.5px] transition-colors", ok ? "text-sage-700" : "text-ink-500")}>
                <span className={cn("flex size-4 items-center justify-center rounded-full transition-colors", ok ? "bg-sage-500 text-white" : "bg-slate-200")}>
                  {ok && <Check className="size-2.5" strokeWidth={3.5} />}
                </span>
                {r.label}
              </li>
            );
          })}
        </ul>

        <Field label="Confirm password" htmlFor="pw2" error={touched && confirm && !matches ? "Passwords don't match" : undefined}>
          <Input
            id="pw2"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            leftIcon={<Lock />}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className="h-12"
            invalid={touched && !!confirm && !matches}
          />
        </Field>

        <AnimatePresence>
          {touched && !valid && (
            <motion.p
              role="alert"
              className="flex items-start gap-2 text-[13px] font-medium text-red-600"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              <CircleAlert className="mt-px size-4 shrink-0" />
              Choose a password that meets every rule, and confirm it.
            </motion.p>
          )}
        </AnimatePresence>

        <CtaButton loading={saving}>{saving ? "Activating…" : "Activate account"}</CtaButton>
      </form>

      <p className="mt-6 text-center text-[13px] text-ink-500">Next, you&apos;ll protect your account with an authenticator app.</p>
    </motion.div>
  );
}
