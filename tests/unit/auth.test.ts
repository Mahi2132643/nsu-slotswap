import { beforeAll, describe, expect, it } from "vitest";

beforeAll(() => {
  process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/slotswap?schema=public";
  process.env.AUTH_SECRET ||= "test-secret-at-least-32-characters-long-1234";
});

describe("auth validators", () => {
  it("validates registerSchema and normalizes email", async () => {
    const { registerSchema } = await import("@/lib/validators/auth");
    const parsed = registerSchema.parse({
      name: "  Tanvir Hasan ",
      email: "  TANVIR@NorthSouth.edu ",
      password: "Password123",
      studentId: "2024-1-60-123",
      departmentId: "dept-cse",
      batch: "Fall 2024",
    });

    expect(parsed.name).toBe("Tanvir Hasan");
    expect(parsed.email).toBe("tanvir@northsouth.edu");
  });

  it("rejects weak passwords in registerSchema", async () => {
    const { registerSchema } = await import("@/lib/validators/auth");
    expect(() =>
      registerSchema.parse({
        name: "Test User",
        email: "user@northsouth.edu",
        password: "onlyletters",
        studentId: "2024-1-60-999",
        departmentId: "dept-cse",
        batch: "Spring 2026",
      })
    ).toThrow();
  });

  it("validates completeProfileSchema with optional phone", async () => {
    const { completeProfileSchema } = await import("@/lib/validators/auth");
    const parsed = completeProfileSchema.parse({
      name: "OAuth Student",
      studentId: "2025-1-60-101",
      departmentId: "dept-cse",
      batch: "Spring 2026",
      phone: "",
    });
    expect(parsed.studentId).toBe("2025-1-60-101");
    expect(parsed.phone).toBe("");
  });
});

describe("JWT and OAuth state helpers", () => {
  it("signs and verifies a session JWT", async () => {
    const { signSessionJwt, verifySessionJwt } = await import("@/lib/auth/jwt");
    const token = await signSessionJwt(
      { sid: "sess-1", sub: "user-1", role: "STUDENT" },
      7
    );
    const verified = await verifySessionJwt(token);
    expect(verified).toEqual({ sid: "sess-1", sub: "user-1", role: "STUDENT" });
    expect(await verifySessionJwt("invalid.token.value")).toBeNull();
  });

  it("sanitizes OAuth next paths to prevent open redirects", async () => {
    const { sanitizeNextPath } = await import("@/lib/auth/google");
    expect(sanitizeNextPath("/dashboard")).toBe("/dashboard");
    expect(sanitizeNextPath("/swaps/123")).toBe("/swaps/123");
    expect(sanitizeNextPath("//evil.com")).toBe("");
    expect(sanitizeNextPath("https://evil.com")).toBe("");
    expect(sanitizeNextPath(null)).toBe("");
  });

  it("signs and verifies OAuth state tokens", async () => {
    const { signOAuthState, verifyOAuthState } = await import("@/lib/auth/google");
    const token = await signOAuthState({ nonce: "abc123", next: "/routine" });
    const parsed = await verifyOAuthState(token);
    expect(parsed).toEqual({ nonce: "abc123", next: "/routine" });
    expect(await verifyOAuthState("bad-token")).toBeNull();
  });
});
