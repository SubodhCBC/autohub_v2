/**
 * Prototype roles. The first four are Autohub staff; "customer" is the buyer's own
 * account, opened with the first order captured for them (see domain/customers).
 */
export type Role = "admin" | "employee" | "finance" | "checker" | "customer";

/** Autohub staff — the roles an administrator invites and manages in Users & roles. */
export const ROLES: Role[] = ["admin", "employee", "finance", "checker"];

/** Everyone who can sign in: staff, plus the buyer. */
export const SIGN_IN_ROLES: Role[] = [...ROLES, "customer"];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  employee: "Employee",
  finance: "Finance",
  checker: "Checker",
  customer: "Customer",
};

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** Job title shown in the header. */
  title: string;
};

export type MfaSetup = {
  /** Base32 setup key for manual entry. */
  secret: string;
  /** otpauth:// URI encoded in the QR code. */
  otpauthUrl: string;
};

export type SignInInput = {
  email: string;
  password: string;
  role: Role;
};
