import type { Role, SessionUser } from "@/types/auth";

/**
 * Demo accounts — one per role. Dummy people on a reserved `.test` domain;
 * no real Autohub data. Shared password for the prototype only.
 */
export const DEMO_PASSWORD = "Autohub@2026";

/** Deterministic dummy base32 authenticator key per user (16 chars). */
export function mfaSecretFor(userId: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let h = 2166136261;
  let out = "";
  for (let i = 0; i < 16; i++) {
    h ^= userId.charCodeAt(i % userId.length) + i;
    h = Math.imul(h, 16777619) >>> 0;
    out += alphabet[h % 32];
  }
  return out;
}

export const DEMO_USERS: Record<Role, SessionUser> = {
  admin: {
    id: "usr_admin",
    name: "Aroha Wilson",
    email: "aroha.wilson@autohub.test",
    role: "admin",
    title: "Operations Administrator",
  },
  employee: {
    id: "usr_employee",
    name: "Liam Patel",
    email: "liam.patel@autohub.test",
    role: "employee",
    title: "Logistics Coordinator",
  },
  finance: {
    id: "usr_finance",
    name: "Mere Thompson",
    email: "mere.thompson@autohub.test",
    role: "finance",
    title: "Finance Officer",
  },
  checker: {
    id: "usr_checker",
    name: "James Kerr",
    email: "james.kerr@autohub.test",
    role: "checker",
    title: "Release Approver",
  },
  // The buyer on the sample orders — a real customer account is opened by Create order
  // with a temporary password; this one exists so the portal can be tried straight away.
  customer: {
    id: "usr_cus_01",
    name: "Ben Harris",
    email: "accounts@harbourview.test",
    role: "customer",
    title: "Harbourview Motors",
  },
};
