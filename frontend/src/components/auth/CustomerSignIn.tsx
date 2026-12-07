"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Check, CircleAlert, Eye, EyeOff, Lock, Mail } from "lucide-react";
import { cn } from "@/lib/cn";
import { Field, Input } from "@/components/ui/FormControls";
import { Logo } from "@/components/layout/Logo";
import { RoleBadge } from "@/components/domain/badges";
import { CtaButton } from "./CtaButton";
import { update, useDb } from "@/store/db";
import { setPendingUser, setSession, usePendingUser } from "@/store/session";
import { PASSWORD_RULES, passwordOk, sha256 } from "@/lib/crypto";
import { passwordSet } from "@/domain/customers";
import { portalHome } from "@/lib/portal";

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * The buyer's second step of signing in.
 *
 * Staff go on to an authenticator code; a buyer does not. They signed in with the temporary
 * password emailed to them with their first order, so the only thing left is to replace it
 * with one of their own — and once they have, this step is skipped and the portal opens
 * straight away.
 */
export function CustomerSignIn() {
  const pending = usePendingUser();
  const db = useDb();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  const record = pending && db ? db.users.find((u) => u.id === pending.id) : undefined;
  const mustChange = !!record?.mustChangePassword;

  // Already has a password of their own: nothing to ask, so the session opens here.
  useEffect(() => {
    if (!pending || !record || mustChange) return;
    setSession(pending);
    setPendingUser(null);
    router.replace(portalHome("customer"));
  }, [pending, record, mustChange, router]);

  if (!pending || !db) return <div className="h-[520px] w-full max-w-[440px]" aria-busy="true" />;
  if (!mustChange) return <div className="h-[520px] w-full max-w-[440px]" aria-busy="true" />;

  const matches = password.length > 0 && password === confirm;
  const valid = passwordOk(password) && matches;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!pending || !valid) return;
    setSaving(true);
    const passwordHash = await sha256(password);
    // The buyer acts on their own account, so no permission is required (as with activation).
    update({ id: pending.id, role: pending.role }, "Password set", `${pending.name} replaced their temporary password`, (d) => {
      const u = d.users.find((x) => x.id === pending.id);
      if (u) Object.assign(u, passwordSet(passwordHash));
    });
    setSession(pending);
    setPendingUser(null);
    router.replace(portalHome("customer"));
  }

  return (
    <motion.div className="w-full max-w-[440px]" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }}>
      <Logo className="mb-10 lg:hidden" />
      <p className="text-overline mb-2 text-brand-600">Choose your password</p>
      <h1 className="text-[30px] leading-tight font-bold tracking-tight text-ink-900">Welcome, {pending.name.split(" ")[0]}</h1>
      <p className="mt-1.5 text-[15px] text-ink-500">You signed in with the temporary password we emailed you. Set your own to finish — you&apos;ll use it from now on.</p>

      <div className="mt-6 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate text-[13px] font-medium text-ink-900">
            <Mail className="size-3.5 text-ink-500" />
            {pending.email}
          </p>
          <p className="text-caption mt-0.5 truncate">{pending.title}</p>
        </div>
        <RoleBadge role={pending.role} />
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
            <motion.p role="alert" className="flex items-start gap-2 text-[13px] font-medium text-red-600" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <CircleAlert className="mt-px size-4 shrink-0" />
              Choose a password that meets every rule, and confirm it.
            </motion.p>
          )}
        </AnimatePresence>

        <CtaButton loading={saving}>{saving ? "Saving…" : "Save and continue"}</CtaButton>
      </form>

      <p className="mt-6 text-center text-[13px] text-ink-500">Your temporary password stops working once you save this one.</p>
    </motion.div>
  );
}
