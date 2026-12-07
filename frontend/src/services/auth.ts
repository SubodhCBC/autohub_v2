import { DEMO_PASSWORD, DEMO_USERS, mfaSecretFor } from "@/mocks/session";
import { ROLE_LABELS, type MfaSetup, type SessionUser, type SignInInput } from "@/types/auth";
import { readDb } from "@/store/db";
import { sha256 } from "@/lib/crypto";
import { ApiError, http, mockResponse, selectSource } from "./apiClient";

type AuthService = {
  /** Step 1 — check email + password. Returns the user awaiting a second factor. */
  signIn(input: SignInInput): Promise<SessionUser>;
  /** Authenticator enrolment details (QR / setup key). */
  getMfaSetup(user: SessionUser): Promise<MfaSetup>;
  /** Step 2 — check the 6-digit authenticator code. */
  verifyMfa(input: { userId: string; code: string }): Promise<void>;
  signOut(): Promise<void>;
};

const mock: AuthService = {
  /** Checks the shared workspace users (seeded + invited/activated by an admin). */
  async signIn({ email, password, role }) {
    await mockResponse(null, 450);
    const wanted = email.trim().toLowerCase();
    const user = readDb().users.find((u) => u.email.toLowerCase() === wanted);
    const fail = () => new ApiError("Those details don't match an account for this role.", 401);
    if (!user) throw fail();

    // A buyer's first sign-in uses the temporary password emailed with their order; once they
    // have chosen their own, only the hash is checked (see domain/customers).
    const ok = user.passwordHash
      ? (await sha256(password)) === user.passwordHash
      : user.tempPassword
        ? password === user.tempPassword
        : password === DEMO_PASSWORD && !!DEMO_USERS[user.role];
    if (!ok) throw fail();
    if (user.status === "invited") throw new ApiError("This account hasn't been activated yet. Use the invitation link from your administrator.", 403);
    if (user.status === "suspended") throw new ApiError("This account is suspended. Contact your Autohub administrator.", 403);
    if (user.role !== role) throw new ApiError(`This is a ${ROLE_LABELS[user.role]} account — switch to the ${ROLE_LABELS[user.role]} tab to sign in.`, 403);

    return { id: user.id, name: user.name, email: user.email, role: user.role, title: user.title };
  },

  async getMfaSetup(user) {
    const secret = mfaSecretFor(user.id);
    const label = encodeURIComponent(`Autohub:${user.email}`);
    return mockResponse({
      secret,
      otpauthUrl: `otpauth://totp/${label}?secret=${secret}&issuer=Autohub`,
    }, 200);
  },

  // Prototype: any 6-digit code passes except 000000 (used to demo the error state).
  // The MVP verifies a real TOTP on the server.
  async verifyMfa({ code }) {
    await mockResponse(null, 450);
    if (!/^\d{6}$/.test(code) || code === "000000") {
      throw new ApiError("That code didn't work. Check your authenticator app and try again.", 401);
    }
  },

  async signOut() {
    await mockResponse(null, 150);
  },
};

const api: AuthService = {
  signIn: (input) => http<SessionUser>("/auth/sign-in", { method: "POST", body: input }),
  getMfaSetup: () => http<MfaSetup>("/auth/mfa/setup"),
  verifyMfa: (input) => http<void>("/auth/mfa/verify", { method: "POST", body: input }),
  signOut: () => http<void>("/auth/sign-out", { method: "POST" }),
};

export const authService = selectSource({ mock, api });
