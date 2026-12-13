"use client";

export type ApiError = { code: string; message: string; fields?: Record<string, string> };

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    credentials: "same-origin",
    cache: "no-store",
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let fields: Record<string, string> | undefined;
    try {
      const body = JSON.parse(await res.text());
      message = body?.error?.message || message;
      fields = body?.error?.fields;
    } catch {
      /* ignore non-JSON error bodies */
    }
    const err = new Error(message) as Error & { status?: number; fields?: Record<string, string> };
    err.status = res.status;
    err.fields = fields;
    throw err;
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Unexpected response from server (${res.status}).`);
  }
}

export const api = {
  get: <T>(url: string) => apiFetch<T>(url),
  post: <T>(url: string, body?: unknown) =>
    apiFetch<T>(url, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(url: string, body?: unknown) =>
    apiFetch<T>(url, { method: "PATCH", body: body ? JSON.stringify(body) : undefined }),
  del: <T>(url: string, body?: unknown) =>
    apiFetch<T>(url, { method: "DELETE", body: body ? JSON.stringify(body) : undefined }),
};
