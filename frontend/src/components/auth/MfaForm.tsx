"use client";

import { portalHome } from "@/lib/portal";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import { ArrowLeft, Check, ChevronRight, CircleAlert, Copy, UserRound } from "lucide-react";
import { cn } from "@/lib/cn";
import { Logo } from "@/components/layout/Logo";
import { OtpInput } from "@/components/ui/OtpInput";
import { authService } from "@/services/auth";
import { isEnrolled, markEnrolled, setPendingUser, setSession, usePendingUser } from "@/store/session";
import { update, useDb } from "@/store/db";
import type { MfaSetup } from "@/types/auth";
import { CtaButton } from "./CtaButton";

const EASE = [0.22, 1, 0.36, 1] as const;
const CODE_LENGTH = 6;

// Autohub mark for the centre of the QR code.
const QR_LOGO =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#be2a2e"/><g transform="translate(8 8)" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18.5 12 5.5l8 13"/><path d="M7.4 13.2h9.2" opacity=".55"/></g><circle cx="20" cy="21.2" r="2.1" fill="#fff"/></svg>`,
  );

function QrCard({ value }: { value?: string }) {
  const reduce = useReducedMotion();
  return (
    <div className="relative mx-auto w-fit">
      {/* Corner brackets */}
      {["top-0 left-0 border-t-2 border-l-2 rounded-tl-xl", "top-0 right-0 border-t-2 border-r-2 rounded-tr-xl", "bottom-0 left-0 border-b-2 border-l-2 rounded-bl-xl", "bottom-0 right-0 border-b-2 border-r-2 rounded-br-xl"].map(
        (pos) => (
          <span key={pos} className={cn("absolute size-6 border-brand-500", pos)} aria-hidden />
        ),
      )}
      <div className="m-2 overflow-hidden rounded-xl border border-line bg-white p-3.5 shadow-card">
        <div className="relative size-[168px]">
          {value ? (
            <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5, ease: EASE }}>
              <QRCodeSVG
                value={value}
                size={168}
                level="Q"
                fgColor="#0f172a"
                bgColor="#ffffff"
                marginSize={0}
                imageSettings={{ src: QR_LOGO, height: 34, width: 34, excavate: true }}
                title="Authenticator setup QR code"
              />
            </motion.div>
          ) : (
            <div className="size-full animate-pulse rounded-lg bg-slate-100" />
          )}
          {value && !reduce && (
            <motion.span
              aria-hidden
              className="pointer-events-none absolute inset-x-0 h-10 bg-gradient-to-b from-transparent via-brand-500/15 to-transparent"
              initial={{ top: "-20%" }}
              animate={{ top: ["-20%", "100%"] }}
              transition={{ duration: 2.6, ease: "easeInOut", repeat: Infinity, repeatDelay: 0.6 }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function SetupKey({ secret }: { secret?: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const grouped = secret?.match(/.{1,4}/g)?.join(" ") ?? "";

  async function copy() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-1 text-[13px] font-semibold text-brand-600 transition-colors hover:text-brand-700"
      >
        <ChevronRight className={cn("size-4 transition-transform duration-300 ease-spring", open && "rotate-90")} />
        Can&apos;t scan the code?
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="overflow-hidden"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
          >
            <div className="mt-3 rounded-xl border border-line bg-slate-50/70 p-3.5">
              <p className="text-caption">
                In your authenticator app, choose <span className="font-medium text-ink-700">Enter a setup key</span>{" "}
                and use this key (time-based):
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg border border-line bg-white px-3 py-2 font-mono text-[13px] font-semibold tracking-wider text-ink-900">
                  {grouped}
                </code>
                <button
                  type="button"
                  onClick={copy}
                  aria-label="Copy setup key"
                  className={cn(
                    "flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors",
                    copied
                      ? "border-sage-200 bg-sage-50 text-sage-700"
                      : "border-line-strong bg-white text-ink-700 hover:bg-slate-50",
                  )}
                >
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function MfaForm() {
  const router = useRouter();
  const pending = usePendingUser();

  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);

  // First sign-in on this device shows enrolment (QR); afterwards just the code.
  const pendingId = pending?.id;
  const db = useDb();
  const dbMfa = db?.users.find((u) => u.id === pendingId)?.mfa;
  // New, invited or MFA-reset users enrol with a QR code; others just enter a code.
  const firstTime = useMemo(() => (pendingId ? !isEnrolled(pendingId) || dbMfa === false : false), [pendingId, dbMfa]);
  /** New phone or lost access: the user chooses to set the authenticator up again (shows the QR). */
  const [reenrol, setReenrol] = useState(false);
  const enrolling = firstTime || reenrol;

  useEffect(() => {
    if (!pending || !enrolling) return;
    let cancelled = false;
    authService.getMfaSetup(pending).then((s) => !cancelled && setSetup(s));
    return () => {
      cancelled = true;
    };
  }, [pending, enrolling]);

  async function verify(value: string) {
    if (!pending || loading || value.length !== CODE_LENGTH) return;
    setError(null);
    setLoading(true);
    try {
      await authService.verifyMfa({ userId: pending.id, code: value });
      markEnrolled(pending.id);
      if (reenrol && dbMfa !== false) {
        update({ id: pending.id, role: pending.role }, "Authenticator re-enrolled", `${pending.name} set up a new authenticator at sign-in`, () => {});
      }
      if (dbMfa === false) {
        update({ id: pending.id, role: pending.role }, "Authenticator enrolled", pending.name, (d) => {
          const u = d.users.find((x) => x.id === pending.id);
          if (u) u.mfa = true;
        });
      }
      setSession(pending);
      router.replace(portalHome(pending.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed. Please try again.");
      setShake((n) => n + 1);
      setCode("");
      setLoading(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    verify(code);
  }

  function backToSignIn() {
    setPendingUser(null);
  }

  if (!pending) return null;

  return (
    <motion.div
      className="w-full max-w-[440px]"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: EASE }}
    >
      <Logo className="mb-10 lg:hidden" />

      <p className="text-overline mb-2 text-brand-600">Two-step verification</p>
      <h1 className="text-[30px] leading-tight font-bold tracking-tight text-ink-900">
        {enrolling ? "Protect your account" : "Verify it’s you"}
      </h1>

      {/* Account chip */}
      <div className="mt-4 inline-flex max-w-full items-center gap-2 rounded-full border border-line bg-slate-50 py-1 pr-1.5 pl-1">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white text-ink-500 ring-1 ring-line">
          <UserRound className="size-3.5" />
        </span>
        <span className="truncate text-[13px] font-medium text-ink-900">{pending.email}</span>
        <button
          type="button"
          onClick={backToSignIn}
          className="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold text-brand-600 transition-colors hover:bg-brand-50"
        >
          Change
        </button>
      </div>

      <p className="mt-4 text-[15px] leading-relaxed text-ink-500">
        {enrolling
          ? "Scan this QR code with an authenticator app such as Microsoft Authenticator, then enter its 6-digit code."
          : "Enter the 6-digit code from your authenticator app to continue."}
      </p>

      <form onSubmit={onSubmit} className="mt-6 space-y-6" noValidate>
        {enrolling && (
          <div className="space-y-5">
            <QrCard value={setup?.otpauthUrl} />
            <SetupKey secret={setup?.secret} />
          </div>
        )}

        <div>
          <p className="text-label mb-2" id="otp-label">
            Authenticator code
          </p>
          <OtpInput
            value={code}
            onChange={(v) => {
              setCode(v);
              if (error) setError(null);
            }}
            onComplete={verify}
            length={CODE_LENGTH}
            invalid={!!error}
            disabled={loading}
            autoFocus={!enrolling}
            shakeKey={shake}
            aria-label="Authenticator code"
          />
          <AnimatePresence>
            {error && (
              <motion.p
                role="alert"
                className="mt-3 flex items-start gap-2 text-[13px] font-medium text-red-600"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <CircleAlert className="mt-px size-4 shrink-0" />
                {error}
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        <CtaButton loading={loading} disabled={code.length !== CODE_LENGTH}>
          {loading ? "Verifying…" : enrolling ? "Verify and finish" : "Verify"}
        </CtaButton>
      </form>

      {!firstTime && (
        <p className="mt-5 text-center text-[13px] text-ink-500">
          {reenrol ? (
            <>
              Already have the app set up?{" "}
              <button
                type="button"
                onClick={() => {
                  setReenrol(false);
                  setCode("");
                  setError(null);
                }}
                className="font-semibold text-brand-600 transition-colors hover:text-brand-700"
              >
                Just enter a code
              </button>
            </>
          ) : (
            <>
              New phone or no authenticator?{" "}
              <button
                type="button"
                onClick={() => {
                  setReenrol(true);
                  setCode("");
                  setError(null);
                }}
                className="font-semibold text-brand-600 transition-colors hover:text-brand-700"
              >
                Set up your authenticator again
              </button>
            </>
          )}
        </p>
      )}

      <div className="mt-6 flex justify-center">
        <button
          type="button"
          onClick={backToSignIn}
          className="group flex items-center gap-1.5 text-[13px] font-medium text-ink-500 transition-colors hover:text-ink-900"
        >
          <ArrowLeft className="size-4 transition-transform duration-300 ease-spring group-hover:-translate-x-0.5" />
          Back to sign in
        </button>
      </div>
    </motion.div>
  );
}
