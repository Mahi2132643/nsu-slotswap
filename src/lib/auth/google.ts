import { SignJWT, jwtVerify } from "jose";
import { env } from "../env";

export const OAUTH_STATE_COOKIE = "slotswap_oauth_state";

function getSecret(): Uint8Array {
  return new TextEncoder().encode(env.AUTH_SECRET);
}

export function sanitizeNextPath(next?: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) {
    return "";
  }
  return next;
}

export function isAllowedEmailDomain(email: string): boolean {
  if (!env.ALLOWED_EMAIL_DOMAINS) return true;
  const allowed = env.ALLOWED_EMAIL_DOMAINS.split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length === 0) return true;
  const emailDomain = email.split("@")[1]?.toLowerCase();
  return allowed.some(
    (domain) => emailDomain === domain || emailDomain?.endsWith(`.${domain}`)
  );
}

export async function signOAuthState(payload: { nonce: string; next: string }): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(getSecret());
}

export async function verifyOAuthState(
  token: string
): Promise<{ nonce: string; next: string } | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    if (typeof payload.nonce !== "string") return null;
    return {
      nonce: payload.nonce,
      next: typeof payload.next === "string" ? sanitizeNextPath(payload.next) : "",
    };
  } catch {
    return null;
  }
}
