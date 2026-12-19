import { describe, expect, it } from "vitest";
import { isStrongSecret, signSession, verifySession } from "../src/lib/auth/session";
import { isPublicPath } from "../src/lib/auth/paths";
import { validateLogin, validateSignup } from "../src/lib/auth/validation";

const SECRET = "x".repeat(40);
const NOW = 1_800_000_000_000;

describe("session tokens", () => {
  it("round-trips the user id", async () => {
    const token = await signSession(42, SECRET, NOW);
    expect(await verifySession(token, SECRET, NOW)).toEqual({ userId: 42 });
  });

  it("rejects a token signed with another secret", async () => {
    const token = await signSession(42, SECRET, NOW);
    expect(await verifySession(token, "y".repeat(40), NOW)).toBeNull();
  });

  it("rejects a tampered payload", async () => {
    const token = await signSession(42, SECRET, NOW);
    const [, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ uid: 1, exp: 9_999_999_999 })).toString("base64url");
    expect(await verifySession(`${forged}.${sig}`, SECRET, NOW)).toBeNull();
  });

  it("rejects expired tokens", async () => {
    const token = await signSession(42, SECRET, NOW, 60);
    expect(await verifySession(token, SECRET, NOW + 61_000)).toBeNull();
  });

  it("rejects missing or weak secrets", async () => {
    const token = await signSession(42, SECRET, NOW);
    expect(await verifySession(undefined, SECRET, NOW)).toBeNull();
    expect(await verifySession(token, "short", NOW)).toBeNull();
    expect(isStrongSecret("short")).toBe(false);
  });
});

describe("public paths", () => {
  it("opens login, signup and health only", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/signup")).toBe(true);
    expect(isPublicPath("/api/health")).toBe(true);
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/upload")).toBe(false);
    expect(isPublicPath("/api/runs")).toBe(false);
  });
});

describe("signup validation", () => {
  const good = { email: " Ada@Example.com ", password: "longenough", name: " Ada " };

  it("normalises email and name", () => {
    const r = validateSignup(good);
    expect(r).toEqual({ ok: true, value: { email: "ada@example.com", name: "Ada", password: "longenough" } });
  });

  it("rejects a bad email", () => {
    expect(validateSignup({ ...good, email: "not-an-email" })).toMatchObject({ ok: false });
  });

  it("requires at least 8 password characters", () => {
    const r = validateSignup({ ...good, password: "short" });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("8 characters") });
  });

  it("rejects an empty name", () => {
    expect(validateSignup({ ...good, name: "   " })).toMatchObject({ ok: false });
  });
});

describe("login validation", () => {
  it("requires both fields", () => {
    expect(validateLogin({ email: "", password: "x" })).toMatchObject({ ok: false });
    expect(validateLogin({ email: "a@b.co", password: "" })).toMatchObject({ ok: false });
    expect(validateLogin({ email: " A@B.co ", password: "x" })).toEqual({
      ok: true,
      value: { email: "a@b.co", password: "x" },
    });
  });
});
