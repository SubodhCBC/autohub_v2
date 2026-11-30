/** Prototype roles. */
export type Role = "admin" | "employee" | "finance" | "checker";

export const ROLES: Role[] = ["admin", "employee", "finance", "checker"];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  employee: "Employee",
  finance: "Finance",
  checker: "Maker-Checker",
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
