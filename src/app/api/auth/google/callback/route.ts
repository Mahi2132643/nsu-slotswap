import { NextRequest, NextResponse } from "next/server";
import { env } from "@/lib/env";
import { getClientIp } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { createSession } from "@/lib/auth/session";
import {
  OAUTH_STATE_COOKIE,
  isAllowedEmailDomain,
  verifyOAuthState,
} from "@/lib/auth/google";

function redirectWithError(req: NextRequest, message: string) {
  const loginUrl = new URL("/login", req.url);
  loginUrl.searchParams.set("error", message);
  const res = NextResponse.redirect(loginUrl);
  res.cookies.delete(OAUTH_STATE_COOKIE);
  return res;
}

export async function GET(req: NextRequest) {
  const oauthError = req.nextUrl.searchParams.get("error");
  if (oauthError) {
    return redirectWithError(req, "Google sign-in was cancelled or denied.");
  }

  const code = req.nextUrl.searchParams.get("code");
  const stateParam = req.nextUrl.searchParams.get("state");
  const stateCookie = req.cookies.get(OAUTH_STATE_COOKIE)?.value;

  if (!code || !stateParam || !stateCookie) {
    return redirectWithError(req, "Invalid Google sign-in session. Please try again.");
  }

  const verifiedState = await verifyOAuthState(stateCookie);
  if (!verifiedState || verifiedState.nonce !== stateParam) {
    return redirectWithError(req, "Google sign-in state mismatch. Please try again.");
  }

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return redirectWithError(req, "Google Sign-In is not configured on this server.");
  }

  const redirectUri = `${env.APP_URL}/api/auth/google/callback`;

  // Exchange authorization code for tokens
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    return redirectWithError(req, "Failed to verify Google authorization code.");
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    return redirectWithError(req, "Google did not return an access token.");
  }

  // Fetch verified Google profile info
  const userInfoRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });

  if (!userInfoRes.ok) {
    return redirectWithError(req, "Could not retrieve your Google profile.");
  }

  const googleUser = (await userInfoRes.json()) as {
    email?: string;
    email_verified?: boolean;
    name?: string;
  };

  const email = googleUser.email?.trim().toLowerCase();
  if (!email || !googleUser.email_verified) {
    return redirectWithError(req, "Your Google account must have a verified email address.");
  }

  let user = await prisma.user.findUnique({
    where: { email },
    include: { profile: true },
  });

  if (user) {
    if (user.status === "SUSPENDED") {
      return redirectWithError(
        req,
        user.suspendedReason
          ? `Your account has been suspended: ${user.suspendedReason}`
          : "Your account has been suspended."
      );
    }

    user = await prisma.user.update({
      where: { id: user.id },
      data: {
        lastLoginAt: new Date(),
        ...(user.emailVerifiedAt ? {} : { emailVerifiedAt: new Date() }),
      },
      include: { profile: true },
    });
  } else {
    if (!isAllowedEmailDomain(email)) {
      return redirectWithError(
        req,
        `Registration is restricted to university email domains (${env.ALLOWED_EMAIL_DOMAINS}).`
      );
    }

    user = await prisma.user.create({
      data: {
        email,
        emailVerifiedAt: new Date(),
        passwordHash: "oauth:google",
        role: "STUDENT",
        status: "ACTIVE",
        lastLoginAt: new Date(),
      },
      include: { profile: true },
    });
  }

  await createSession({
    userId: user.id,
    role: user.role,
    userAgent: req.headers.get("user-agent"),
    ip: getClientIp(req),
  });

  const needsProfileCompletion =
    !user.profile ||
    !user.profile.studentId ||
    !user.profile.departmentId ||
    !user.profile.batch;

  let targetUrl: URL;
  if (needsProfileCompletion) {
    targetUrl = new URL("/complete-profile", req.url);
    if (googleUser.name) {
      targetUrl.searchParams.set("name", googleUser.name);
    }
    if (verifiedState.next) {
      targetUrl.searchParams.set("next", verifiedState.next);
    }
  } else {
    const fallback = user.role === "ADMIN" ? "/admin" : "/dashboard";
    targetUrl = new URL(verifiedState.next || fallback, req.url);
  }

  const res = NextResponse.redirect(targetUrl);
  res.cookies.delete(OAUTH_STATE_COOKIE);
  return res;
}
