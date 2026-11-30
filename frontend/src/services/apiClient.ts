/**
 * Data-source switch.
 *
 * Every feature service (orders, customers, finance…) exposes the same async
 * functions for both sources. Screens only import from `@/services/*`, so moving
 * from mock data to the NestJS API is a config change, not a frontend rewrite:
 *
 *   NEXT_PUBLIC_DATA_SOURCE=mock   → in-memory mock data (default, prototype)
 *   NEXT_PUBLIC_DATA_SOURCE=api    → HTTP calls to NEXT_PUBLIC_API_BASE_URL
 */

export type DataSource = "mock" | "api";

export const DATA_SOURCE: DataSource = process.env.NEXT_PUBLIC_DATA_SOURCE === "api" ? "api" : "mock";
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type RequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
};

/** Thin fetch wrapper for the real backend. */
export async function http<T>(path: string, { body, query, headers, ...init }: RequestOptions = {}): Promise<T> {
  const url = new URL(path, API_BASE_URL || "http://localhost");
  if (query) {
    for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, String(v));
  }

  const res = await fetch(API_BASE_URL ? url.toString() : `${url.pathname}${url.search}`, {
    ...init,
    headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "include",
  });

  const data = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  if (!res.ok) {
    const message = (data as { message?: string } | undefined)?.message ?? res.statusText;
    throw new ApiError(message, res.status, data);
  }
  return data as T;
}

/** Simulate network latency for mock responses so loading states are exercised. */
export function mockResponse<T>(data: T, ms = 250): Promise<T> {
  const copy = structuredClone(data);
  return new Promise((resolve) => setTimeout(() => resolve(copy), ms));
}

/** Pick the implementation for the active data source. */
export function selectSource<T>(impl: { mock: T; api: T }): T {
  return impl[DATA_SOURCE];
}
